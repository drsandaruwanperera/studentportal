// =====================================================
// ONLINE EXAMS — shared logic (admin manager + student player)
// Pure helpers only: no DOM, no Firebase. Unit-tested by harness.
//
// Data model (Firestore, project answersheet2026):
//   appSettings/examComingSoon   { comingSoon, updatedAt, updatedBy }
//   quizzes/{quizId}             { title, cohort, timeLimitMinutes,
//                                  status: "draft" | "published",
//                                  startAt, closeAt (epoch ms, optional
//                                  schedule; both null = no schedule),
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

export function examDeadline(startedAt, timeLimitMinutes, closeAt) {
    const durationDeadline = Number(startedAt) + Math.max(1, Number(timeLimitMinutes) || 1) * 60000;
    const close = Number(closeAt);
    /* Scheduled exam: the close time is a hard stop for everyone,
       so a late starter gets only the time left in the window. */
    return Number.isFinite(close) && close > 0
        ? Math.min(durationDeadline, close)
        : durationDeadline;
}

export function examRemainingMs(startedAt, timeLimitMinutes, now, closeAt) {
    return examDeadline(startedAt, timeLimitMinutes, closeAt) - Number(now);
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

/* Always hh:mm:ss — used for the start / results-release countdowns. */
export function formatExamClockHMS(ms) {
    const totalSeconds = Math.max(0, Math.ceil(Number(ms) / 1000));
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return h + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

/* ---------- Scheduled exam window (optional) ----------
   A quiz may carry startAt + closeAt (epoch ms): everyone starts
   together, nobody can enter before the start, the close time is
   a hard stop, and scores/answers release only at the close time
   so early finishers cannot share answers with students still
   writing. No schedule (both null/absent) = current behaviour:
   start any time, results immediately after submit.
   Times are compared against the device clock — a student who
   changes their device time could see results early. That is the
   same known-limitation family as answers being readable under
   the current open Firestore rules; full protection needs
   server-side time/grading (Blaze). No fake protection here. */
export function quizSchedule(quiz) {
    const startAt = Number(quiz && quiz.startAt);
    const closeAt = Number(quiz && quiz.closeAt);
    if (!Number.isFinite(startAt) || !Number.isFinite(closeAt) ||
        startAt <= 0 || closeAt <= startAt) return null;
    return { startAt, closeAt };
}

/* "unscheduled" | "before-start" | "open" | "closed" */
export function examScheduleState(quiz, now) {
    const schedule = quizSchedule(quiz);
    if (!schedule) return "unscheduled";
    const t = Number(now);
    if (t < schedule.startAt) return "before-start";
    if (t >= schedule.closeAt) return "closed";
    return "open";
}

/* Scores/answers may be shown to the student only once released:
   immediately for unscheduled quizzes, at closeAt for scheduled. */
export function examResultsReleased(quiz, now) {
    const schedule = quizSchedule(quiz);
    return !schedule || Number(now) >= schedule.closeAt;
}

/* Minutes a student starting at `now` actually gets: the quiz
   duration, capped by the time left until the close. */
export function examAvailableMinutes(quiz, now) {
    const duration = Math.max(1, Number(quiz && quiz.timeLimitMinutes) || 1);
    const schedule = quizSchedule(quiz);
    if (!schedule) return duration;
    const windowLeft = Math.floor((schedule.closeAt - Number(now)) / 60000);
    return Math.max(0, Math.min(duration, windowLeft));
}

/* Schedule dates/times are entered and shown in Asia/Colombo
   (UTC+05:30, no daylight saving), whatever the device timezone. */
const COLOMBO_OFFSET_MS = (5 * 60 + 30) * 60000;

export function formatExamDateTime(ms) {
    const t = Number(ms);
    if (!Number.isFinite(t) || t <= 0) return "";
    try {
        return new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Colombo",
            day: "numeric", month: "short", year: "numeric",
            hour: "numeric", minute: "2-digit", hour12: true
        }).format(new Date(t)).replace(",", " ·");
    } catch (e) {
        return new Date(t).toLocaleString("en-GB");
    }
}

/* datetime-local input value ("2026-12-20T09:00") read as Colombo
   wall time -> epoch ms. Returns null for empty/invalid input. */
export function colomboInputToEpoch(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(value || "").trim());
    if (!match) return null;
    const epoch = Date.UTC(
        Number(match[1]), Number(match[2]) - 1, Number(match[3]),
        Number(match[4]), Number(match[5])
    ) - COLOMBO_OFFSET_MS;
    return Number.isFinite(epoch) ? epoch : null;
}

/* Epoch ms -> datetime-local input value in Colombo wall time. */
export function epochToColomboInput(ms) {
    const t = Number(ms);
    if (!Number.isFinite(t) || t <= 0) return "";
    const d = new Date(t + COLOMBO_OFFSET_MS);
    const pad = (n) => String(n).padStart(2, "0");
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()) +
        "T" + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
}

/* Non-blocking schedule warnings for the admin editor. */
export function quizScheduleWarnings(quiz) {
    const warnings = [];
    const schedule = quizSchedule(quiz);
    if (schedule) {
        const windowMinutes = Math.round((schedule.closeAt - schedule.startAt) / 60000);
        const duration = Number(quiz && quiz.timeLimitMinutes) || 0;
        if (duration > windowMinutes) {
            warnings.push("Time limit (" + duration + " minutes) is longer than the exam window (" +
                windowMinutes + " minutes) — students get only the time left until the close.");
        }
    }
    return warnings;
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
    const hasStart = quiz && quiz.startAt !== null && quiz.startAt !== undefined && quiz.startAt !== "";
    const hasClose = quiz && quiz.closeAt !== null && quiz.closeAt !== undefined && quiz.closeAt !== "";
    if (hasStart || hasClose) {
        const startAt = Number(quiz.startAt);
        const closeAt = Number(quiz.closeAt);
        if (!hasStart || !hasClose || !Number.isFinite(startAt) || !Number.isFinite(closeAt) ||
            startAt <= 0 || closeAt <= 0) {
            errors.push("Exam schedule needs both a start date/time and a close date/time — or clear both for no schedule.");
        } else if (closeAt <= startAt) {
            errors.push("Exam close time must be after the start time.");
        }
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
