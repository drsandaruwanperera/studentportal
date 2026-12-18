// =====================================================
// ONLINE EXAMS — shared logic (admin manager + student player)
// Pure helpers only: no DOM, no Firebase. Unit-tested by harness.
//
// Data model (Firestore, project answersheet2026):
//   appSettings/examComingSoon   { comingSoon, updatedAt, updatedBy }
//   quizzes/{quizId}             { title, cohort, timeLimitMinutes,
//                                  status: "draft" | "published",
//                                  questions: [question, ...],
//                                  createdAt, updatedAt, createdBy }
//   quizSubmissions/{quizId}__{studentId}
//                                { quizId, quizTitle, cohort, studentId,
//                                  studentName, answers, score, total,
//                                  percent, startedAt, submittedAt,
//                                  timeTakenSeconds, tabSwitches,
//                                  autoSubmitted }
//   quizSessions/{quizId}__{studentId}
//                                { quizId, studentId, deviceId, startedAt,
//                                  heartbeatAt, answers, tabSwitches,
//                                  status: "active" | "submitted" }
//
// question = { id, type: "mcq" | "direct", text, imageUrl,
//              options: [..], correctIndex, acceptedAnswers: [..] }
// =====================================================

export const EXAM_COHORTS = [
    { key: "grade10", label: "Grade 10" },
    { key: "grade11", label: "Grade 11" },
    { key: "al2027", label: "A/L 2027" },
    { key: "al2028", label: "A/L 2028" },
    { key: "al2029", label: "A/L 2029" }
];

export function examCohortLabel(key) {
    const found = EXAM_COHORTS.find((c) => c.key === key);
    return found ? found.label : String(key || "");
}

/* Coming Soon gate (appSettings/examComingSoon). Default ON: students
   keep seeing the Coming Soon animation until the admin turns it off.
   Only an explicit comingSoon === false turns it off; an absent
   setting or a failed read keeps Coming Soon on, so merging this
   feature changes nothing for students. Same pattern as Fees. */
export function isExamComingSoon(data) {
    return !(data && data.comingSoon === false);
}

export function submissionDocId(quizId, studentId) {
    return String(quizId) + "__" + String(studentId).trim().toUpperCase();
}

/* ---------- Direct-answer matching ----------
   Case/space-insensitive text match against the accepted list, plus
   numeric tolerance for Accounting amounts: "Rs. 1,000", "1000" and
   "1000.00" all match an accepted "1000" (tolerance 0.01). */
export function normalizeDirectAnswer(value) {
    return String(value == null ? "" : value)
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/[.\s]+$/, "");
}

export function parseAnswerNumber(value) {
    const cleaned = String(value == null ? "" : value)
        .trim()
        .toLowerCase()
        .replace(/^rs\.?\s*/, "")
        .replace(/,/g, "")
        .replace(/\s+/g, "");
    if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
}

export function directAnswerMatches(given, acceptedAnswers) {
    const list = Array.isArray(acceptedAnswers) ? acceptedAnswers : [];
    const givenText = normalizeDirectAnswer(given);
    if (!givenText) return false;
    const givenNumber = parseAnswerNumber(given);
    return list.some((accepted) => {
        if (normalizeDirectAnswer(accepted) === givenText) return true;
        const acceptedNumber = parseAnswerNumber(accepted);
        return givenNumber !== null && acceptedNumber !== null &&
            Math.abs(givenNumber - acceptedNumber) <= 0.01;
    });
}

/* ---------- Grading ---------- */
export function gradeQuestion(question, given) {
    if (!question) return false;
    if (question.type === "mcq") {
        return given !== null && given !== undefined && given !== "" &&
            Number(given) === Number(question.correctIndex);
    }
    return directAnswerMatches(given, question.acceptedAnswers);
}

export function gradeQuiz(quiz, answers) {
    const questions = (quiz && Array.isArray(quiz.questions)) ? quiz.questions : [];
    const given = answers || {};
    let score = 0;
    const perQuestion = questions.map((q) => {
        const correct = gradeQuestion(q, given[q.id]);
        if (correct) score += 1;
        return { questionId: q.id, correct };
    });
    const total = questions.length;
    return {
        score,
        total,
        percent: total ? Math.round((score / total) * 100) : 0,
        perQuestion
    };
}

export function correctAnswerText(question) {
    if (!question) return "";
    if (question.type === "mcq") {
        const options = Array.isArray(question.options) ? question.options : [];
        return String(options[Number(question.correctIndex)] || "");
    }
    const list = Array.isArray(question.acceptedAnswers) ? question.acceptedAnswers : [];
    return String(list[0] || "");
}

/* ---------- Exam session / timer ----------
   The session doc anchors the start time server-side (stored
   startedAt), so refreshing or reconnecting never resets the clock.
   One device only: a second device is blocked while the first
   device's heartbeat is fresh; a stale session can be taken over. */
export const EXAM_HEARTBEAT_MS = 10000;
export const EXAM_SESSION_STALE_MS = 45000;

export function examDeadline(startedAt, timeLimitMinutes) {
    return Number(startedAt) + Math.max(1, Number(timeLimitMinutes) || 1) * 60000;
}

export function examRemainingMs(startedAt, timeLimitMinutes, now) {
    return examDeadline(startedAt, timeLimitMinutes) - Number(now);
}

/* Decide what happens when a student taps Start.
   session: existing quizSessions doc data or null.
   Returns "new" | "resume" | "blocked-other-device" | "takeover". */
export function examSessionDecision(session, deviceId, now) {
    if (!session || session.status === "submitted") return "new";
    if (session.deviceId === deviceId) return "resume";
    const heartbeatAge = Number(now) - Number(session.heartbeatAt || 0);
    return heartbeatAge <= EXAM_SESSION_STALE_MS ? "blocked-other-device" : "takeover";
}

export function formatExamClock(ms) {
    const totalSeconds = Math.max(0, Math.ceil(Number(ms) / 1000));
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
    const ss = String(s).padStart(2, "0");
    return (h > 0 ? h + ":" : "") + mm + ":" + ss;
}

/* ---------- Validation (admin editor) ---------- */
export function validateQuiz(quiz) {
    const errors = [];
    if (!quiz || !String(quiz.title || "").trim()) errors.push("Quiz title is required.");
    if (!EXAM_COHORTS.some((c) => c.key === (quiz && quiz.cohort))) {
        errors.push("Choose a cohort for the quiz.");
    }
    const minutes = Number(quiz && quiz.timeLimitMinutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) {
        errors.push("Time limit must be between 1 and 600 minutes.");
    }
    const questions = (quiz && Array.isArray(quiz.questions)) ? quiz.questions : [];
    if (!questions.length) errors.push("Add at least one question.");
    questions.forEach((q, i) => {
        const n = "Question " + (i + 1) + ": ";
        if (!String(q.text || "").trim() && !String(q.imageUrl || "").trim()) {
            errors.push(n + "add question text or a picture.");
        }
        if (q.type === "mcq") {
            const options = (Array.isArray(q.options) ? q.options : [])
                .map((o) => String(o || "").trim());
            if (options.length < 2 || options.length > 6 || options.some((o) => !o)) {
                errors.push(n + "MCQ needs 2–6 filled options.");
            }
            if (!(Number(q.correctIndex) >= 0 && Number(q.correctIndex) < options.length)) {
                errors.push(n + "mark the correct option.");
            }
        } else if (q.type === "direct") {
            const accepted = (Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [])
                .map((a) => String(a || "").trim()).filter(Boolean);
            if (!accepted.length) errors.push(n + "add at least one accepted answer.");
        } else {
            errors.push(n + "unknown question type.");
        }
    });
    return errors;
}

export function newQuestionId() {
    return "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
