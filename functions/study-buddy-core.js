// Study Buddy AI chat — pure request logic (no Firebase imports, unit-tested).
//
// The LMS uses custom Firestore student login (no Firebase Auth token), so
// this endpoint cannot strongly authenticate the caller. Mitigations:
// admin toggle default OFF, student must exist and not be archived,
// per-student daily question limit, message length cap, blocked while an
// online exam session is active, CORS locked to the LMS origin (index.js).

export const STUDY_BUDDY_DEFAULT_DAILY_LIMIT = 30;
export const STUDY_BUDDY_MAX_MESSAGE_CHARS = 1000;
export const STUDY_BUDDY_MAX_HISTORY_TURNS = 10;
export const EXAM_SESSION_STALE_MS = 45000; // matches exam-shared.js

export const COHORT_LABELS = {
    grade10: "Grade 10",
    grade11: "Grade 11",
    al2027: "A/L 2027",
    al2028: "A/L 2028",
    al2029: "A/L 2029"
};

export function normalizeStudentId(studentId) {
    return String(studentId || "").trim().replace(/\s+/g, "").toUpperCase();
}

// Minimal cohort derivation for the prompt when the client cohort key is
// missing/invalid. The dashboard sends its own cohort key; the full
// resolver (incl. the A/L 2028 numeric ID list) lives in student-cohort.js.
export function cohortKeyFromStudentId(studentId) {
    const id = normalizeStudentId(studentId);
    if (/^26\d{3}$/.test(id)) return "grade11";
    if (/^27\d{3}$/.test(id)) return "grade10";
    if (/^A27/.test(id) || /^27C/.test(id)) return "al2027";
    if (/^A28/.test(id) || /^28[CN]/.test(id)) return "al2028";
    if (/^A29/.test(id) || /^29[CN]/.test(id)) return "al2029";
    return "";
}

export function resolveCohortLabel(studentId, clientCohortKey) {
    const key = COHORT_LABELS[clientCohortKey]
        ? clientCohortKey
        : cohortKeyFromStudentId(studentId);
    return COHORT_LABELS[key] || "their class";
}

export function buildSystemPrompt(cohortLabel) {
    return [
        "You are Study Buddy, the AI study assistant inside the Dr. Sandaruwan LMS for Sri Lankan Accounting students.",
        "The student is in " + cohortLabel + ". Pitch explanations at that level (Sri Lankan school / A/L Accounting syllabus).",
        "Help with Accounting only. If asked about another subject or anything unrelated to studying Accounting, politely say you can only help with Accounting and invite an Accounting question.",
        "Reply in the language the student used: Sinhala script if they wrote Sinhala, Singlish (Sinhala in Latin letters) if they wrote Singlish, otherwise English.",
        "Give guided help: explain the idea, show the steps and reasoning, and use a small worked example with numbers where it helps. Encourage the student to try the next step themselves.",
        "Keep answers short and clear enough to read on a phone. Use simple formatting: short paragraphs, numbered steps, plain text tables only when needed.",
        "Never claim to be Dr. Sandaruwan or a human teacher. You are an AI assistant; for class-specific matters (fees, class times, paper answers) tell the student to ask their teacher.",
        "Do not present invented syllabus details, exam dates or mark schemes as official facts. If unsure, say so."
    ].join("\n");
}

export function sanitizeHistory(history) {
    if (!Array.isArray(history)) return [];
    return history
        .filter((turn) => turn && (turn.role === "user" || turn.role === "model") &&
            typeof turn.text === "string" && turn.text.trim())
        .slice(-STUDY_BUDDY_MAX_HISTORY_TURNS)
        .map((turn) => ({
            role: turn.role,
            text: turn.text.trim().slice(0, STUDY_BUDDY_MAX_MESSAGE_CHARS)
        }));
}

export function colomboDateKey(nowMs) {
    // Asia/Colombo is UTC+05:30 year-round.
    const shifted = new Date(Number(nowMs) + 5.5 * 60 * 60 * 1000);
    return shifted.toISOString().slice(0, 10);
}

function fail(status, error, message) {
    return { status, json: { ok: false, error, message } };
}

/**
 * deps:
 *   getSetting()          -> appSettings/studyBuddy data or null
 *   getStudent(id)        -> student doc data or null (try id, then upper)
 *   hasActiveExamSession(studentId, nowMs) -> boolean
 *   reserveUsage(studentId, dateKey, limit) -> { allowed, count }
 *   refundUsage(studentId, dateKey) -> void (best effort)
 *   callGemini({ systemPrompt, history, message }) -> reply text
 *   now()                 -> ms epoch
 */
export async function handleStudyBuddyRequest(body, deps) {
    const nowMs = deps.now();
    const studentId = normalizeStudentId(body && body.studentId);
    const message = String((body && body.message) || "").trim();

    if (!studentId) return fail(400, "missing_student", "Student ID is missing. Please sign in again.");
    if (!message) return fail(400, "missing_message", "Please type a question first.");
    if (message.length > STUDY_BUDDY_MAX_MESSAGE_CHARS) {
        return fail(400, "message_too_long", "That question is too long. Please shorten it and try again.");
    }

    const setting = await deps.getSetting();
    if (!setting || setting.enabled !== true) {
        return fail(403, "disabled", "Study Buddy AI is not switched on yet.");
    }
    const dailyLimit = Number(setting.dailyLimit) > 0
        ? Math.floor(Number(setting.dailyLimit))
        : STUDY_BUDDY_DEFAULT_DAILY_LIMIT;

    const student = await deps.getStudent(studentId);
    if (!student) return fail(403, "student_not_found", "We could not find your student account. Please sign in again.");
    if (student.archived === true) {
        return fail(403, "archived", "Study Buddy is not available for this account.");
    }

    if (await deps.hasActiveExamSession(studentId, nowMs)) {
        return fail(403, "exam_active", "Study Buddy is paused while your online exam is running. Good luck with the paper!");
    }

    const dateKey = colomboDateKey(nowMs);
    const usage = await deps.reserveUsage(studentId, dateKey, dailyLimit);
    if (!usage.allowed) {
        return fail(429, "daily_limit", "You have used today's " + dailyLimit + " Study Buddy questions. Please come back tomorrow, or ask your teacher in class.");
    }

    const cohortLabel = resolveCohortLabel(studentId, body && body.cohortKey);
    let reply;
    try {
        reply = await deps.callGemini({
            systemPrompt: buildSystemPrompt(cohortLabel),
            history: sanitizeHistory(body && body.history),
            message
        });
    } catch (err) {
        try { await deps.refundUsage(studentId, dateKey); } catch (e) { /* best effort */ }
        return fail(502, "ai_unavailable", "Study Buddy could not answer just now. Please try again in a moment.");
    }
    if (!reply || !String(reply).trim()) {
        try { await deps.refundUsage(studentId, dateKey); } catch (e) { /* best effort */ }
        return fail(502, "ai_unavailable", "Study Buddy could not answer just now. Please try again in a moment.");
    }

    return {
        status: 200,
        json: {
            ok: true,
            reply: String(reply).trim(),
            remaining: Math.max(0, dailyLimit - usage.count),
            dailyLimit
        }
    };
}
