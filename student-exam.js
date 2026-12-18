// =====================================================
// ONLINE EXAMS — student player (student-exam.js?v=1)
// Loaded by the 4 cohort dashboards. Owns:
//   - Home Exam card state (Coming Soon badge / live)
//   - Exam view: Coming Soon animation while the admin
//     toggle is ON; quiz list + timed exam player when OFF
// Toggle: appSettings/examComingSoon, default ON (safe
// first state — see exam-shared.js isExamComingSoon).
// =====================================================

import {
    isExamComingSoon,
    examCohortLabel,
    submissionDocId,
    gradeQuiz,
    correctAnswerText,
    examRemainingMs,
    examSessionDecision,
    formatExamClock,
    EXAM_HEARTBEAT_MS
} from "./exam-shared.js?v=1";
import { resolveStudentCohort } from "./student-cohort.js?v=al-routing-20261214";

function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"]/g, (m) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
    }[m]));
}

const CLIPBOARD_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/></svg>';

export function initStudentExam(options) {
    const fallbackCohort = (options && options.cohortKey) || "";
    let studentId = "";
    let studentName = "";
    try {
        studentId = String(sessionStorage.getItem("studentId") || "").trim();
        studentName = String(sessionStorage.getItem("studentName") || "").trim();
    } catch (e) { /* session unavailable */ }

    const resolved = resolveStudentCohort(studentId, {});
    const cohortKey = resolved.key && resolved.key !== "unknown" ? resolved.key : fallbackCohort;

    const soonEl = document.getElementById("examSoon");
    const appEl = document.getElementById("examApp");
    if (!appEl) return null;

    const state = {
        comingSoon: true,
        fb: null,
        quizzes: [],
        submissions: {},      // quizId -> submission data
        listLoaded: false,
        listLoadedAt: 0,
        listLoading: false,
        listError: "",
        screen: "list",       // list | exam | review
        activeQuiz: null,
        answers: {},
        startedAt: 0,
        tabSwitches: 0,
        timerId: null,
        heartbeatId: null,
        submitting: false
    };

    function deviceId() {
        try {
            let id = localStorage.getItem("lmsExamDeviceId");
            if (!id) {
                id = "dev-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
                localStorage.setItem("lmsExamDeviceId", id);
            }
            return id;
        } catch (e) {
            return "dev-session";
        }
    }

    async function firebase() {
        if (!state.fb) state.fb = await import("./firebase.js");
        return state.fb;
    }

    /* ---------- Home Exam card ---------- */
    function renderHomeCard() {
        const card = document.getElementById("examCard");
        const sub = document.getElementById("examCardSub");
        const pill = document.getElementById("examCardPill");
        if (!card) return;
        if (state.comingSoon) {
            card.classList.remove("is-live");
            if (sub) sub.textContent = "Timed online quizzes are coming soon.";
            if (pill) { pill.textContent = "Coming soon"; pill.className = "fee-pill soon"; }
        } else {
            card.classList.add("is-live");
            if (sub) sub.textContent = "Timed quizzes for " + examCohortLabel(cohortKey) + " — tap to view your exams.";
            if (pill) { pill.textContent = "Open exams"; pill.className = "fee-pill paid"; }
        }
    }

    /* ---------- View switching ---------- */
    function renderGate() {
        if (soonEl) soonEl.hidden = !state.comingSoon;
        appEl.hidden = state.comingSoon;
        if (!state.comingSoon && state.screen === "list") {
            loadList();
            renderList();
        }
    }

    function open() {
        // Refresh the list when the student returns to the Exam view
        // (throttled), so a quiz published mid-session appears without
        // a full dashboard reload.
        if (!state.comingSoon && state.screen === "list" && state.listLoaded &&
            Date.now() - state.listLoadedAt > 30000) {
            loadList(true);
        }
        renderGate();
    }

    /* ---------- Quiz list ---------- */
    async function loadList(force) {
        if (state.listLoading || (state.listLoaded && !force)) return;
        state.listLoading = true;
        state.listError = "";
        try {
            const fb = await firebase();
            const quizSnap = await fb.getDocs(fb.query(
                fb.collection(fb.db, "quizzes"),
                fb.where("cohort", "==", cohortKey),
                fb.where("status", "==", "published")
            ));
            const quizzes = [];
            quizSnap.forEach((d) => quizzes.push(Object.assign({ id: d.id }, d.data())));
            quizzes.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
            state.quizzes = quizzes;

            const subSnap = await fb.getDocs(fb.query(
                fb.collection(fb.db, "quizSubmissions"),
                fb.where("studentId", "==", studentId.toUpperCase())
            ));
            const submissions = {};
            subSnap.forEach((d) => {
                const data = d.data();
                if (data && data.quizId) submissions[data.quizId] = data;
            });
            state.submissions = submissions;
            state.listLoaded = true;
            state.listLoadedAt = Date.now();
        } catch (err) {
            console.error("Exam list load failed", err);
            state.listError = "Exams could not be loaded. Please check your connection and try again.";
        } finally {
            state.listLoading = false;
            if (state.screen === "list") renderList();
        }
    }

    function renderList() {
        if (state.comingSoon) return;
        let html = "";
        if (state.listError) {
            html += '<p class="exam-note error">' + esc(state.listError) + "</p>" +
                '<div class="exam-list"><div class="exam-quiz-actions">' +
                '<button class="exam-btn ghost" type="button" id="examRetryBtn">Retry</button></div></div>';
        } else if (!state.listLoaded) {
            html = '<p class="exam-note">Loading your exams…</p>';
        } else if (!state.quizzes.length) {
            html = '<div class="exam-list"><div class="empty-card">' +
                '<span class="e-ic">' + CLIPBOARD_ICON + "</span>" +
                "<h3>No exams yet</h3>" +
                "<p>When your teacher publishes an online exam for " + esc(examCohortLabel(cohortKey)) +
                ", it will appear here.</p></div></div>";
        } else {
            html = '<div class="exam-list">' + state.quizzes.map((quiz) => {
                const sub = state.submissions[quiz.id];
                const count = Array.isArray(quiz.questions) ? quiz.questions.length : 0;
                const meta = count + " question" + (count === 1 ? "" : "s") + " · " +
                    (Number(quiz.timeLimitMinutes) || 0) + " minutes · " + examCohortLabel(quiz.cohort);
                if (sub) {
                    return '<article class="exam-quiz-card"><div class="exam-quiz-top">' +
                        '<span class="exam-quiz-ic">' + CLIPBOARD_ICON + "</span>" +
                        '<span class="exam-quiz-main"><span class="exam-quiz-title">' + esc(quiz.title) + "</span>" +
                        '<span class="exam-quiz-meta">' + esc(meta) + "</span></span>" +
                        '<span class="exam-pill done">Score ' + esc(sub.score) + "/" + esc(sub.total) + "</span></div>" +
                        '<div class="exam-quiz-actions"><button class="exam-btn ghost" type="button" data-exam-review="' +
                        esc(quiz.id) + '">View answers</button></div></article>';
                }
                return '<article class="exam-quiz-card"><div class="exam-quiz-top">' +
                    '<span class="exam-quiz-ic">' + CLIPBOARD_ICON + "</span>" +
                    '<span class="exam-quiz-main"><span class="exam-quiz-title">' + esc(quiz.title) + "</span>" +
                    '<span class="exam-quiz-meta">' + esc(meta) + "</span></span>" +
                    '<span class="exam-pill live">Not started</span></div>' +
                    '<div class="exam-quiz-actions"><button class="exam-btn" type="button" data-exam-start="' +
                    esc(quiz.id) + '">Start exam</button></div></article>';
            }).join("") + "</div>" +
            '<p class="exam-note">One attempt per exam. The countdown starts when you tap Start and keeps running if you refresh. ' +
            "Use one device only — a second device cannot open the same exam while you are writing it.</p>";
        }
        appEl.innerHTML = html;
        const retry = document.getElementById("examRetryBtn");
        if (retry) retry.addEventListener("click", () => loadList(true));
        appEl.querySelectorAll("[data-exam-start]").forEach((btn) => {
            btn.addEventListener("click", () => startExam(btn.getAttribute("data-exam-start"), btn));
        });
        appEl.querySelectorAll("[data-exam-review]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const quiz = state.quizzes.find((q) => q.id === btn.getAttribute("data-exam-review"));
                if (quiz) renderReview(quiz, state.submissions[quiz.id]);
            });
        });
    }

    /* ---------- Exam session ---------- */
    function answersStorageKey(quizId) {
        return "lmsExamAnswers:" + quizId + ":" + studentId.toUpperCase();
    }

    function saveLocalAnswers() {
        try {
            localStorage.setItem(answersStorageKey(state.activeQuiz.id), JSON.stringify(state.answers));
        } catch (e) { /* storage unavailable */ }
    }

    function loadLocalAnswers(quizId) {
        try {
            return JSON.parse(localStorage.getItem(answersStorageKey(quizId)) || "{}") || {};
        } catch (e) {
            return {};
        }
    }

    async function startExam(quizId, btn) {
        const quiz = state.quizzes.find((q) => q.id === quizId);
        if (!quiz || state.submitting) return;
        if (state.submissions[quizId]) { renderReview(quiz, state.submissions[quizId]); return; }
        if (btn) { btn.disabled = true; btn.textContent = "Starting…"; }
        try {
            const fb = await firebase();
            const docId = submissionDocId(quizId, studentId);
            const sessionRef = fb.doc(fb.db, "quizSessions", docId);
            const snap = await fb.getDoc(sessionRef);
            const existing = snap.exists() ? snap.data() : null;
            const now = Date.now();
            const decision = examSessionDecision(existing, deviceId(), now);

            if (decision === "blocked-other-device") {
                window.alert("This exam is already open on another device. " +
                    "Please continue on that device, or wait a minute after closing it and try again.");
                if (btn) { btn.disabled = false; btn.textContent = "Start exam"; }
                return;
            }

            const resuming = decision === "resume" || decision === "takeover";
            const startedAt = resuming && existing && existing.startedAt ? Number(existing.startedAt) : now;
            const savedAnswers = Object.assign(
                {}, loadLocalAnswers(quizId),
                resuming && existing && existing.answers ? existing.answers : {}
            );

            await fb.setDoc(sessionRef, {
                quizId,
                studentId: studentId.toUpperCase(),
                deviceId: deviceId(),
                startedAt,
                heartbeatAt: now,
                answers: savedAnswers,
                tabSwitches: resuming && existing ? Number(existing.tabSwitches || 0) : 0,
                status: "active"
            }, { merge: true });

            state.activeQuiz = quiz;
            state.answers = savedAnswers;
            state.startedAt = startedAt;
            state.tabSwitches = resuming && existing ? Number(existing.tabSwitches || 0) : 0;
            state.screen = "exam";
            renderExam();
            startTimerAndHeartbeat();
        } catch (err) {
            console.error("Exam start failed", err);
            window.alert("The exam could not be started. Please check your connection and try again.");
            if (btn) { btn.disabled = false; btn.textContent = "Start exam"; }
        }
    }

    function answeredCount() {
        if (!state.activeQuiz) return 0;
        return state.activeQuiz.questions.filter((q) => {
            const v = state.answers[q.id];
            return v !== undefined && v !== null && String(v).trim() !== "";
        }).length;
    }

    function renderExam() {
        const quiz = state.activeQuiz;
        const letters = ["A", "B", "C", "D", "E", "F"];
        const watermark = Array.from({ length: 12 }, () =>
            "<span>" + esc(studentId.toUpperCase()) + "</span>").join("");
        const questionsHtml = quiz.questions.map((q, i) => {
            let body = "";
            if (q.imageUrl) {
                body += '<img class="exam-q-img" src="' + esc(q.imageUrl) + '" alt="Question ' + (i + 1) + ' picture">';
            }
            if (q.type === "mcq") {
                body += '<div class="exam-options">' + (q.options || []).map((option, oi) => {
                    const picked = Number(state.answers[q.id]) === oi && state.answers[q.id] !== undefined;
                    return '<button type="button" class="exam-option' + (picked ? " picked" : "") +
                        '" data-exam-option="' + esc(q.id) + '" data-option-index="' + oi + '">' +
                        '<span class="exam-opt-letter">' + letters[oi] + "</span><span>" + esc(option) + "</span></button>";
                }).join("") + "</div>";
            } else {
                body += '<input class="exam-direct-input" type="text" autocomplete="off" ' +
                    'placeholder="Type your answer" data-exam-direct="' + esc(q.id) + '" value="' +
                    esc(state.answers[q.id] || "") + '">';
            }
            return '<article class="exam-q"><div class="exam-q-head">' +
                '<span class="exam-q-num">' + (i + 1) + "</span>" +
                '<span class="exam-q-type">' + (q.type === "mcq" ? "Multiple choice" : "Direct answer") + "</span></div>" +
                (q.text ? '<p class="exam-q-text">' + esc(q.text) + "</p>" : "") + body + "</article>";
        }).join("");

        appEl.innerHTML =
            '<div class="exam-screen"><div class="exam-sticky">' +
            '<div class="exam-sticky-row"><span class="exam-sticky-title">' + esc(quiz.title) + "</span>" +
            '<span class="exam-timer" id="examTimer" role="timer">--:--</span></div>' +
            '<div class="exam-progress-track"><div class="exam-progress-fill" id="examProgressFill"></div></div>' +
            '<p class="exam-progress-text" id="examProgressText"></p>' +
            '<div class="exam-warning" id="examWarning" hidden></div>' +
            "</div>" +
            '<div class="exam-paper" id="examPaper"><div class="exam-watermark" aria-hidden="true">' + watermark + "</div>" +
            questionsHtml + "</div>" +
            '<div class="exam-submit-row"><button class="exam-btn" type="button" id="examSubmitBtn">Submit exam</button></div>' +
            '<p class="exam-note">Copying is disabled during the exam and your student ID is watermarked on the paper. ' +
            "Leaving this tab is recorded. When the countdown reaches zero, your paper is submitted automatically.</p></div>";

        const paper = document.getElementById("examPaper");
        ["copy", "cut", "contextmenu", "selectstart", "dragstart"].forEach((eventName) => {
            paper.addEventListener(eventName, (event) => {
                if (event.target && event.target.classList &&
                    event.target.classList.contains("exam-direct-input") &&
                    (eventName === "selectstart")) return;
                event.preventDefault();
            });
        });

        appEl.querySelectorAll("[data-exam-option]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const qid = btn.getAttribute("data-exam-option");
                state.answers[qid] = Number(btn.getAttribute("data-option-index"));
                saveLocalAnswers();
                appEl.querySelectorAll('[data-exam-option="' + qid + '"]').forEach((b) => {
                    b.classList.toggle("picked", b === btn);
                });
                renderProgress();
            });
        });
        appEl.querySelectorAll("[data-exam-direct]").forEach((input) => {
            input.addEventListener("input", () => {
                state.answers[input.getAttribute("data-exam-direct")] = input.value;
                saveLocalAnswers();
                renderProgress();
            });
            input.addEventListener("paste", (event) => event.preventDefault());
        });
        document.getElementById("examSubmitBtn").addEventListener("click", () => {
            const total = quiz.questions.length;
            const answered = answeredCount();
            const message = answered < total
                ? "You have answered " + answered + " of " + total + " questions. Submit now? You cannot change answers after submitting."
                : "Submit your exam now? You cannot change answers after submitting.";
            if (window.confirm(message)) submitExam(false);
        });
        renderProgress();
        tickTimer();
        window.scrollTo({ top: 0, behavior: "auto" });
    }

    function renderProgress() {
        const fill = document.getElementById("examProgressFill");
        const text = document.getElementById("examProgressText");
        if (!fill || !state.activeQuiz) return;
        const total = state.activeQuiz.questions.length;
        const answered = answeredCount();
        fill.style.width = (total ? Math.round((answered / total) * 100) : 0) + "%";
        if (text) text.textContent = answered + " of " + total + " answered";
    }

    function tickTimer() {
        const timerEl = document.getElementById("examTimer");
        if (!timerEl || !state.activeQuiz) return;
        const remaining = examRemainingMs(state.startedAt, state.activeQuiz.timeLimitMinutes, Date.now());
        timerEl.textContent = formatExamClock(remaining);
        timerEl.classList.toggle("low", remaining <= 60000);
        if (remaining <= 0 && state.screen === "exam" && !state.submitting) {
            submitExam(true);
        }
    }

    async function heartbeat() {
        if (state.screen !== "exam" || !state.activeQuiz) return;
        try {
            const fb = await firebase();
            await fb.setDoc(fb.doc(fb.db, "quizSessions", submissionDocId(state.activeQuiz.id, studentId)), {
                heartbeatAt: Date.now(),
                answers: state.answers,
                tabSwitches: state.tabSwitches,
                deviceId: deviceId(),
                status: "active"
            }, { merge: true });
        } catch (err) {
            console.error("Exam heartbeat failed", err);
        }
    }

    function startTimerAndHeartbeat() {
        stopTimerAndHeartbeat();
        state.timerId = setInterval(tickTimer, 250);
        state.heartbeatId = setInterval(heartbeat, EXAM_HEARTBEAT_MS);
    }

    function stopTimerAndHeartbeat() {
        if (state.timerId) clearInterval(state.timerId);
        if (state.heartbeatId) clearInterval(state.heartbeatId);
        state.timerId = null;
        state.heartbeatId = null;
    }

    document.addEventListener("visibilitychange", () => {
        if (document.hidden && state.screen === "exam" && !state.submitting) {
            state.tabSwitches += 1;
            heartbeat();
        } else if (!document.hidden && state.screen === "exam" && state.tabSwitches > 0) {
            const warning = document.getElementById("examWarning");
            if (warning) {
                warning.hidden = false;
                warning.textContent = "You left the exam tab " + state.tabSwitches +
                    (state.tabSwitches === 1 ? " time" : " times") +
                    ". This is recorded with your submission. Please stay on this tab until you submit.";
            }
        }
    });

    async function submitExam(autoSubmitted) {
        if (state.submitting || !state.activeQuiz) return;
        state.submitting = true;
        const quiz = state.activeQuiz;
        const submitBtn = document.getElementById("examSubmitBtn");
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Submitting…"; }
        try {
            const fb = await firebase();
            const result = gradeQuiz(quiz, state.answers);
            const now = Date.now();
            const submission = {
                quizId: quiz.id,
                quizTitle: quiz.title || "",
                cohort: quiz.cohort || cohortKey,
                studentId: studentId.toUpperCase(),
                studentName: studentName || "",
                answers: state.answers,
                score: result.score,
                total: result.total,
                percent: result.percent,
                startedAt: state.startedAt,
                submittedAt: now,
                timeTakenSeconds: Math.max(0, Math.round((now - state.startedAt) / 1000)),
                tabSwitches: state.tabSwitches,
                autoSubmitted: !!autoSubmitted
            };
            const docId = submissionDocId(quiz.id, studentId);
            await fb.setDoc(fb.doc(fb.db, "quizSubmissions", docId), submission);
            await fb.setDoc(fb.doc(fb.db, "quizSessions", docId), {
                status: "submitted",
                heartbeatAt: now,
                answers: state.answers,
                tabSwitches: state.tabSwitches
            }, { merge: true });
            try { localStorage.removeItem(answersStorageKey(quiz.id)); } catch (e) { /* ignore */ }
            state.submissions[quiz.id] = submission;
            stopTimerAndHeartbeat();
            renderReview(quiz, submission);
        } catch (err) {
            console.error("Exam submit failed", err);
            window.alert("Your exam could not be submitted. Please check your connection and tap Submit again — your answers are saved on this device.");
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "Submit exam"; }
        } finally {
            state.submitting = false;
        }
    }

    /* ---------- Review (answers shown only after submit) ---------- */
    function renderReview(quiz, submission) {
        if (!quiz || !submission) return;
        state.screen = "review";
        state.activeQuiz = quiz;
        const letters = ["A", "B", "C", "D", "E", "F"];
        const answers = submission.answers || {};
        const questionsHtml = quiz.questions.map((q, i) => {
            const given = answers[q.id];
            const correct = gradeQuiz({ questions: [q] }, answers).score === 1;
            let body = "";
            if (q.imageUrl) {
                body += '<img class="exam-q-img" src="' + esc(q.imageUrl) + '" alt="Question ' + (i + 1) + ' picture">';
            }
            if (q.type === "mcq") {
                body += '<div class="exam-options">' + (q.options || []).map((option, oi) => {
                    let cls = "exam-option";
                    if (oi === Number(q.correctIndex)) cls += " review-correct";
                    else if (given !== undefined && Number(given) === oi) cls += " review-wrong";
                    return '<button type="button" class="' + cls + '" disabled>' +
                        '<span class="exam-opt-letter">' + letters[oi] + "</span><span>" + esc(option) + "</span></button>";
                }).join("") + "</div>";
                body += '<p class="exam-answer-line"><span class="lbl">Your answer:</span> ' +
                    esc(given === undefined || given === "" ? "No answer" : (q.options[Number(given)] || "No answer")) +
                    '<br><span class="lbl">Correct answer:</span> <span class="good">' + esc(correctAnswerText(q)) + "</span></p>";
            } else {
                body += '<p class="exam-answer-line"><span class="lbl">Your answer:</span> ' +
                    esc(given && String(given).trim() ? given : "No answer") +
                    '<br><span class="lbl">Correct answer:</span> <span class="good">' + esc(correctAnswerText(q)) + "</span></p>";
            }
            return '<article class="exam-q ' + (correct ? "is-correct" : "is-wrong") + '">' +
                '<div class="exam-q-head"><span class="exam-q-num">' + (i + 1) + "</span>" +
                '<span class="exam-verdict ' + (correct ? "ok" : "no") + '">' + (correct ? "Correct" : "Wrong") + "</span></div>" +
                (q.text ? '<p class="exam-q-text">' + esc(q.text) + "</p>" : "") + body + "</article>";
        }).join("");

        appEl.innerHTML =
            '<div class="exam-score-card"><div class="exam-score-big">' +
            esc(submission.score) + " / " + esc(submission.total) + "</div>" +
            '<p class="exam-score-sub">' + esc(quiz.title) + " · " + esc(submission.percent) + "%" +
            (submission.autoSubmitted ? " · submitted automatically when time ended" : "") + "</p></div>" +
            '<div class="exam-review">' + questionsHtml + "</div>" +
            '<div class="exam-list"><div class="exam-quiz-actions">' +
            '<button class="exam-btn ghost" type="button" id="examBackBtn">&larr; Back to exams</button></div></div>';
        document.getElementById("examBackBtn").addEventListener("click", () => {
            state.screen = "list";
            state.activeQuiz = null;
            renderList();
            window.scrollTo({ top: 0, behavior: "auto" });
        });
        window.scrollTo({ top: 0, behavior: "auto" });
    }

    /* ---------- Coming Soon toggle (realtime) ---------- */
    renderHomeCard();
    renderGate();
    firebase().then((fb) => {
        fb.onSnapshot(
            fb.doc(fb.db, "appSettings", "examComingSoon"),
            (snap) => {
                state.comingSoon = isExamComingSoon(snap.exists() ? snap.data() : null);
                renderHomeCard();
                if (state.screen === "list") renderGate();
                else if (soonEl) soonEl.hidden = true;
            },
            (err) => {
                console.error("Exam coming-soon setting load failed", err);
                state.comingSoon = true;
                renderHomeCard();
                if (state.screen === "list") renderGate();
            }
        );
    }).catch((err) => console.error("Exam module Firebase load failed", err));

    return { open };
}
