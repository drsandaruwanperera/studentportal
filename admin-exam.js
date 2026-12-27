// =====================================================
// ADMIN EXAM MANAGER (admin-exam.js?v=2)
// Superadmin-only. Coming Soon toggle (appSettings/
// examComingSoon, default ON), quiz CRUD with MCQ /
// direct-answer question editor + picture upload,
// optional start/close schedule (results release at
// close), and per-quiz submissions with reset-for-retake.
// Admin sees submissions/scores immediately, even before
// a scheduled exam closes.
// =====================================================

import {
    EXAM_COHORTS,
    examCohortLabel,
    isExamComingSoon,
    validateQuiz,
    newQuestionId,
    quizSchedule,
    examScheduleState,
    quizScheduleWarnings,
    formatExamDateTime,
    colomboInputToEpoch,
    epochToColomboInput,
    gradeQuiz,
    correctAnswerText
} from "./exam-shared.js?v=2";

function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"]/g, (m) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
    }[m]));
}

function formatDateTime(ms) {
    if (!ms) return "—";
    const d = new Date(Number(ms));
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
        " " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const m = Math.floor(s / 60);
    return m + "m " + String(s % 60).padStart(2, "0") + "s";
}

async function initAdminExam() {
    const role = String(sessionStorage.getItem("adminRole") || "")
        .trim().toLowerCase().replace(/[\s_-]+/g, "");
    const loggedIn = sessionStorage.getItem("adminLoggedIn") === "true";
    const superAdmin = role === "full" || role === "superadmin";
    const adminUsername = sessionStorage.getItem("adminUsername") || "Admin";

    if (!loggedIn) { window.location.replace("admin-login.html"); return; }
    if (!superAdmin) { window.location.replace("admin.html"); return; }

    const els = {
        banner: document.getElementById("examRulesBanner"),
        toggle: document.getElementById("examComingSoonToggle"),
        toggleStatus: document.getElementById("examComingSoonStatus"),
        listMessage: document.getElementById("examListMessage"),
        quizList: document.getElementById("examQuizList"),
        newQuizBtn: document.getElementById("newQuizBtn"),
        editorCard: document.getElementById("examEditorCard"),
        editorTitle: document.getElementById("examEditorTitle"),
        editorCloseBtn: document.getElementById("examEditorCloseBtn"),
        quizTitle: document.getElementById("quizTitle"),
        quizCohort: document.getElementById("quizCohort"),
        quizMinutes: document.getElementById("quizMinutes"),
        quizStatus: document.getElementById("quizStatus"),
        quizStartAt: document.getElementById("quizStartAt"),
        quizCloseAt: document.getElementById("quizCloseAt"),
        quizScheduleClearBtn: document.getElementById("quizScheduleClearBtn"),
        scheduleWarning: document.getElementById("examScheduleWarning"),
        questionCount: document.getElementById("examQuestionCount"),
        questions: document.getElementById("examQuestions"),
        addMcqBtn: document.getElementById("addMcqBtn"),
        addDirectBtn: document.getElementById("addDirectBtn"),
        editorMessage: document.getElementById("examEditorMessage"),
        saveBtn: document.getElementById("examSaveBtn"),
        deleteBtn: document.getElementById("examDeleteBtn"),
        resultsQuiz: document.getElementById("examResultsQuiz"),
        resultsMessage: document.getElementById("examResultsMessage"),
        resultsList: document.getElementById("examResultsList"),
        report: document.getElementById("examReport")
    };

    let fb = null;
    let quizzes = [];
    let editingId = null;      // null = new quiz
    let draftQuestions = [];   // working copy in the editor
    let saving = false;

    function showRulesBanner() {
        if (els.banner) els.banner.hidden = false;
    }

    function isPermissionError(err) {
        return err && (err.code === "permission-denied" ||
            /permission/i.test(String(err.message || "")));
    }

    try {
        fb = await import("./firebase.js");
    } catch (err) {
        console.error("Admin exam Firebase load failed", err);
        els.listMessage.textContent = "Firebase could not be loaded. Please reload the page.";
        els.listMessage.classList.add("error");
        return;
    }

    /* ---------- Coming Soon toggle (realtime, saving states) ---------- */
    const settingRef = fb.doc(fb.db, "appSettings", "examComingSoon");
    fb.onSnapshot(settingRef, (snap) => {
        const comingSoon = isExamComingSoon(snap.exists() ? snap.data() : null);
        els.toggle.checked = comingSoon;
        els.toggle.disabled = false;
        els.toggleStatus.classList.remove("error");
        els.toggleStatus.textContent = comingSoon
            ? "ON — students see “Coming Soon” in the Exam section."
            : "OFF — students can see published exams for their cohort.";
    }, (err) => {
        console.error("Exam coming-soon setting load failed", err);
        els.toggle.checked = true;
        els.toggle.disabled = true;
        els.toggleStatus.textContent = "Could not load the live setting. Students keep seeing “Coming Soon”.";
        els.toggleStatus.classList.add("error");
    });

    els.toggle.addEventListener("change", async () => {
        const comingSoon = els.toggle.checked;
        els.toggle.disabled = true;
        els.toggleStatus.classList.remove("error");
        els.toggleStatus.textContent = "Saving…";
        try {
            await fb.setDoc(settingRef, {
                comingSoon,
                updatedAt: Date.now(),
                updatedBy: adminUsername
            }, { merge: true });
            els.toggleStatus.textContent = comingSoon
                ? "✓ Saved — students now see “Coming Soon”."
                : "✓ Saved — published exams are now visible to students.";
        } catch (err) {
            console.error("Exam coming-soon save failed", err);
            els.toggle.checked = !comingSoon;
            els.toggleStatus.textContent = "⚠ Could not save. Please try again.";
            els.toggleStatus.classList.add("error");
        } finally {
            els.toggle.disabled = false;
        }
    });

    /* ---------- Quiz list (realtime) ---------- */
    fb.onSnapshot(fb.collection(fb.db, "quizzes"), (snap) => {
        quizzes = [];
        snap.forEach((d) => quizzes.push(Object.assign({ id: d.id }, d.data())));
        quizzes.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        renderQuizList();
        renderResultsPicker();
    }, (err) => {
        console.error("Quiz list load failed", err);
        if (isPermissionError(err)) showRulesBanner();
        els.listMessage.textContent = isPermissionError(err)
            ? "Quizzes are blocked by Firestore rules — see the note above."
            : "Quizzes could not be loaded. Please reload the page.";
        els.listMessage.classList.add("error");
        els.quizList.innerHTML = "";
    });

    /* Keep Scheduled / Live now / Closed tags current while the
       admin page stays open across a start or close time. */
    setInterval(() => { if (quizzes.length) renderQuizList(); }, 30000);

    function renderQuizList() {
        els.listMessage.classList.remove("error");
        els.listMessage.textContent = quizzes.length
            ? quizzes.length + " quiz" + (quizzes.length === 1 ? "" : "zes") + " · live updates on."
            : "";
        if (!quizzes.length) {
            els.quizList.innerHTML = '<div class="exam-empty">No quizzes yet. Tap “+ New quiz” to create the first one.</div>';
            return;
        }
        els.quizList.innerHTML = quizzes.map((quiz) => {
            const count = Array.isArray(quiz.questions) ? quiz.questions.length : 0;
            const published = quiz.status === "published";
            const schedule = quizSchedule(quiz);
            const schedState = examScheduleState(quiz, Date.now());
            const schedTag = !schedule ? ""
                : schedState === "before-start" ? '<span class="exam-tag scheduled">SCHEDULED</span>'
                : schedState === "open" ? '<span class="exam-tag live">LIVE NOW</span>'
                : '<span class="exam-tag closed">CLOSED</span>';
            const schedText = schedule
                ? "<br>Starts " + esc(formatExamDateTime(schedule.startAt)) +
                  " · closes " + esc(formatExamDateTime(schedule.closeAt)) +
                  " · results release at close"
                : "";
            return '<div class="exam-quiz-row"><div class="exam-quiz-main">' +
                "<strong>" + esc(quiz.title || "Untitled quiz") +
                '<span class="exam-tag ' + (published ? "published" : "draft") + '">' +
                (published ? "PUBLISHED" : "DRAFT") + "</span>" + schedTag + "</strong>" +
                "<small>" + esc(examCohortLabel(quiz.cohort)) + " · " + count + " question" + (count === 1 ? "" : "s") +
                " · " + (Number(quiz.timeLimitMinutes) || 0) + " minutes · updated " + esc(formatDateTime(quiz.updatedAt)) +
                schedText + "</small></div>" +
                '<button type="button" class="exam-small-btn" data-edit-quiz="' + esc(quiz.id) + '">Edit</button>' +
                '<button type="button" class="exam-small-btn" data-results-quiz="' + esc(quiz.id) + '">Results</button>' +
                "</div>";
        }).join("");
        els.quizList.querySelectorAll("[data-edit-quiz]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const quiz = quizzes.find((q) => q.id === btn.getAttribute("data-edit-quiz"));
                if (quiz) openEditor(quiz);
            });
        });
        els.quizList.querySelectorAll("[data-results-quiz]").forEach((btn) => {
            btn.addEventListener("click", () => {
                els.resultsQuiz.value = btn.getAttribute("data-results-quiz");
                loadResults();
                els.resultsQuiz.scrollIntoView({ behavior: "smooth", block: "center" });
            });
        });
    }

    function renderResultsPicker() {
        const current = els.resultsQuiz.value;
        els.resultsQuiz.innerHTML = '<option value="">Select a quiz…</option>' + quizzes.map((quiz) =>
            '<option value="' + esc(quiz.id) + '">' + esc(quiz.title || "Untitled quiz") +
            " (" + esc(examCohortLabel(quiz.cohort)) + ")</option>").join("");
        if (current && quizzes.some((q) => q.id === current)) els.resultsQuiz.value = current;
    }

    /* ---------- Editor ---------- */
    function blankQuestion(type) {
        return type === "mcq"
            ? { id: newQuestionId(), type: "mcq", text: "", imageUrl: "", options: ["", "", "", ""], correctIndex: 0, acceptedAnswers: [] }
            : { id: newQuestionId(), type: "direct", text: "", imageUrl: "", options: [], correctIndex: 0, acceptedAnswers: [""] };
    }

    function openEditor(quiz) {
        editingId = quiz ? quiz.id : null;
        els.editorTitle.textContent = quiz ? "Edit quiz" : "New quiz";
        els.quizTitle.value = quiz ? (quiz.title || "") : "";
        els.quizCohort.value = quiz && EXAM_COHORTS.some((c) => c.key === quiz.cohort) ? quiz.cohort : "al2028";
        els.quizMinutes.value = quiz ? (Number(quiz.timeLimitMinutes) || 30) : 30;
        els.quizStatus.value = quiz && quiz.status === "published" ? "published" : "draft";
        const schedule = quiz ? quizSchedule(quiz) : null;
        els.quizStartAt.value = schedule ? epochToColomboInput(schedule.startAt) : "";
        els.quizCloseAt.value = schedule ? epochToColomboInput(schedule.closeAt) : "";
        updateScheduleWarning();
        draftQuestions = quiz && Array.isArray(quiz.questions)
            ? JSON.parse(JSON.stringify(quiz.questions))
            : [blankQuestion("mcq")];
        els.deleteBtn.hidden = !quiz;
        els.editorMessage.textContent = "";
        els.editorMessage.classList.remove("error");
        els.editorCard.hidden = false;
        renderQuestions();
        els.editorCard.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function closeEditor() {
        els.editorCard.hidden = true;
        editingId = null;
        draftQuestions = [];
    }

    els.newQuizBtn.addEventListener("click", () => openEditor(null));
    els.editorCloseBtn.addEventListener("click", closeEditor);

    /* Optional start/close schedule (Asia/Colombo wall time in the
       inputs, epoch ms on the quiz doc; both empty = no schedule). */
    function readScheduleInputs() {
        return {
            startAt: colomboInputToEpoch(els.quizStartAt.value),
            closeAt: colomboInputToEpoch(els.quizCloseAt.value)
        };
    }

    function updateScheduleWarning() {
        if (!els.scheduleWarning) return;
        const warnings = quizScheduleWarnings(Object.assign(
            { timeLimitMinutes: Number(els.quizMinutes.value) }, readScheduleInputs()));
        els.scheduleWarning.textContent = warnings.length ? "⚠ " + warnings.join(" ") : "";
    }

    [els.quizStartAt, els.quizCloseAt, els.quizMinutes].forEach((input) => {
        if (input) input.addEventListener("input", updateScheduleWarning);
    });
    if (els.quizScheduleClearBtn) {
        els.quizScheduleClearBtn.addEventListener("click", () => {
            els.quizStartAt.value = "";
            els.quizCloseAt.value = "";
            updateScheduleWarning();
        });
    }
    els.addMcqBtn.addEventListener("click", () => { draftQuestions.push(blankQuestion("mcq")); renderQuestions(); });
    els.addDirectBtn.addEventListener("click", () => { draftQuestions.push(blankQuestion("direct")); renderQuestions(); });

    function renderQuestions() {
        els.questionCount.textContent = String(draftQuestions.length);
        const letters = ["A", "B", "C", "D", "E", "F"];
        els.questions.innerHTML = draftQuestions.map((q, i) => {
            let body = "";
            if (q.type === "mcq") {
                body = '<div class="exam-options-editor">' + q.options.map((option, oi) =>
                    '<div class="exam-option-row"><span class="exam-option-letter">' + letters[oi] + "</span>" +
                    '<input type="text" data-q-option="' + i + ":" + oi + '" value="' + esc(option) +
                    '" placeholder="Option ' + letters[oi] + '">' +
                    '<label class="exam-correct-label"><input type="radio" name="correct-' + esc(q.id) +
                    '" data-q-correct="' + i + ":" + oi + '"' + (Number(q.correctIndex) === oi ? " checked" : "") +
                    "> Correct</label>" +
                    (q.options.length > 2
                        ? '<button type="button" class="exam-small-btn danger" data-q-remove-option="' + i + ":" + oi + '">Remove</button>'
                        : "") +
                    "</div>").join("") + "</div>" +
                    (q.options.length < 6
                        ? '<p class="exam-hint"><button type="button" class="exam-small-btn" data-q-add-option="' + i + '">+ Add option</button></p>'
                        : "");
            } else {
                body = '<label class="exam-field" style="margin-top:13px"><span>Accepted answers (one per line)</span>' +
                    '<textarea data-q-accepted="' + i + '" placeholder="e.g. 1000&#10;Rs. 1,000">' +
                    esc((q.acceptedAnswers || []).join("\n")) + "</textarea></label>" +
                    '<p class="exam-hint">Matching ignores capital letters and extra spaces. Numbers also match with commas or decimals — “1,000”, “1000” and “1000.00” are treated as the same answer.</p>';
            }
            return '<article class="exam-question"><div class="exam-question-head">' +
                '<span class="exam-question-num">' + (i + 1) + "</span>" +
                '<span class="exam-question-type">' + (q.type === "mcq" ? "Multiple choice" : "Direct answer") + "</span>" +
                '<span class="exam-question-tools">' +
                '<button type="button" class="exam-small-btn" data-q-up="' + i + '"' + (i === 0 ? " disabled" : "") + ">↑ Up</button>" +
                '<button type="button" class="exam-small-btn" data-q-down="' + i + '"' + (i === draftQuestions.length - 1 ? " disabled" : "") + ">↓ Down</button>" +
                '<button type="button" class="exam-small-btn danger" data-q-delete="' + i + '">Delete</button>' +
                "</span></div>" +
                '<label class="exam-field"><span>Question text</span>' +
                '<textarea data-q-text="' + i + '" placeholder="Type the question…">' + esc(q.text || "") + "</textarea></label>" +
                '<div class="exam-picture-row"><label class="exam-field"><span>Picture URL (optional)</span>' +
                '<input type="url" data-q-image="' + i + '" value="' + esc(q.imageUrl || "") + '" placeholder="https://…"></label>' +
                '<label class="exam-secondary-btn" style="display:grid;place-items:center;cursor:pointer">Upload picture' +
                '<input type="file" accept="image/*" data-q-upload="' + i + '" hidden></label></div>' +
                (q.imageUrl ? '<img class="exam-picture-preview" src="' + esc(q.imageUrl) + '" alt="Question ' + (i + 1) + ' picture preview">' : "") +
                '<p class="exam-message" data-q-upload-status="' + i + '" role="status" aria-live="polite"></p>' +
                body + "</article>";
        }).join("");
        wireQuestionInputs();
    }

    function wireQuestionInputs() {
        const root = els.questions;
        root.querySelectorAll("[data-q-text]").forEach((input) => {
            input.addEventListener("input", () => {
                draftQuestions[Number(input.getAttribute("data-q-text"))].text = input.value;
            });
        });
        root.querySelectorAll("[data-q-image]").forEach((input) => {
            input.addEventListener("change", () => {
                draftQuestions[Number(input.getAttribute("data-q-image"))].imageUrl = input.value.trim();
                renderQuestions();
            });
        });
        root.querySelectorAll("[data-q-option]").forEach((input) => {
            input.addEventListener("input", () => {
                const [qi, oi] = input.getAttribute("data-q-option").split(":").map(Number);
                draftQuestions[qi].options[oi] = input.value;
            });
        });
        root.querySelectorAll("[data-q-correct]").forEach((input) => {
            input.addEventListener("change", () => {
                const [qi, oi] = input.getAttribute("data-q-correct").split(":").map(Number);
                draftQuestions[qi].correctIndex = oi;
            });
        });
        root.querySelectorAll("[data-q-accepted]").forEach((input) => {
            input.addEventListener("input", () => {
                draftQuestions[Number(input.getAttribute("data-q-accepted"))].acceptedAnswers =
                    input.value.split("\n").map((s) => s.trim()).filter(Boolean);
            });
        });
        root.querySelectorAll("[data-q-add-option]").forEach((btn) => {
            btn.addEventListener("click", () => {
                draftQuestions[Number(btn.getAttribute("data-q-add-option"))].options.push("");
                renderQuestions();
            });
        });
        root.querySelectorAll("[data-q-remove-option]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const [qi, oi] = btn.getAttribute("data-q-remove-option").split(":").map(Number);
                const q = draftQuestions[qi];
                q.options.splice(oi, 1);
                if (Number(q.correctIndex) >= q.options.length) q.correctIndex = 0;
                else if (Number(q.correctIndex) > oi) q.correctIndex -= 1;
                renderQuestions();
            });
        });
        root.querySelectorAll("[data-q-up]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const i = Number(btn.getAttribute("data-q-up"));
                [draftQuestions[i - 1], draftQuestions[i]] = [draftQuestions[i], draftQuestions[i - 1]];
                renderQuestions();
            });
        });
        root.querySelectorAll("[data-q-down]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const i = Number(btn.getAttribute("data-q-down"));
                [draftQuestions[i + 1], draftQuestions[i]] = [draftQuestions[i], draftQuestions[i + 1]];
                renderQuestions();
            });
        });
        root.querySelectorAll("[data-q-delete]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const i = Number(btn.getAttribute("data-q-delete"));
                if (window.confirm("Delete question " + (i + 1) + "?")) {
                    draftQuestions.splice(i, 1);
                    renderQuestions();
                }
            });
        });
        root.querySelectorAll("[data-q-upload]").forEach((input) => {
            input.addEventListener("change", () => uploadPicture(input));
        });
    }

    async function uploadPicture(input) {
        const i = Number(input.getAttribute("data-q-upload"));
        const file = input.files && input.files[0];
        const status = els.questions.querySelector('[data-q-upload-status="' + i + '"]');
        if (!file) return;
        if (status) { status.classList.remove("error"); status.textContent = "Uploading picture…"; }
        try {
            const storageModule = await import("https://www.gstatic.com/firebasejs/12.1.0/firebase-storage.js");
            const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-");
            const path = "exam-questions/" + (editingId || "new") + "/" +
                draftQuestions[i].id + "-" + Date.now() + "-" + safeName;
            const ref = storageModule.ref(fb.storage, path);
            await storageModule.uploadBytes(ref, file);
            const url = await storageModule.getDownloadURL(ref);
            draftQuestions[i].imageUrl = url;
            renderQuestions();
            const nextStatus = els.questions.querySelector('[data-q-upload-status="' + i + '"]');
            if (nextStatus) nextStatus.textContent = "✓ Picture uploaded.";
        } catch (err) {
            console.error("Question picture upload failed", err);
            if (status) {
                status.classList.add("error");
                status.textContent = "⚠ Picture upload failed (" + (err.code || "storage error") +
                    "). Storage may need the Blaze upgrade / rules check — paste a picture URL instead.";
            }
        } finally {
            input.value = "";
        }
    }

    function collectQuiz() {
        const schedule = readScheduleInputs();
        return {
            title: els.quizTitle.value.trim(),
            cohort: els.quizCohort.value,
            timeLimitMinutes: Number(els.quizMinutes.value),
            status: els.quizStatus.value === "published" ? "published" : "draft",
            startAt: schedule.startAt,
            closeAt: schedule.closeAt,
            questions: draftQuestions.map((q) => ({
                id: q.id,
                type: q.type,
                text: String(q.text || "").trim(),
                imageUrl: String(q.imageUrl || "").trim(),
                options: q.type === "mcq" ? q.options.map((o) => String(o || "").trim()) : [],
                correctIndex: q.type === "mcq" ? Number(q.correctIndex) : 0,
                acceptedAnswers: q.type === "direct"
                    ? (q.acceptedAnswers || []).map((a) => String(a || "").trim()).filter(Boolean)
                    : []
            }))
        };
    }

    els.saveBtn.addEventListener("click", async () => {
        if (saving) return;
        const quiz = collectQuiz();
        const errors = validateQuiz(quiz);
        if (errors.length) {
            els.editorMessage.classList.add("error");
            els.editorMessage.textContent = "⚠ " + errors.join(" ");
            return;
        }
        saving = true;
        els.saveBtn.disabled = true;
        els.saveBtn.textContent = "Saving…";
        els.editorMessage.classList.remove("error");
        els.editorMessage.textContent = "Saving quiz…";
        try {
            const now = Date.now();
            if (editingId) {
                await fb.setDoc(fb.doc(fb.db, "quizzes", editingId), Object.assign({}, quiz, {
                    updatedAt: now,
                    updatedBy: adminUsername
                }), { merge: true });
                const warnings = quizScheduleWarnings(quiz);
                els.editorMessage.textContent = "✓ Quiz saved." +
                    (warnings.length ? " ⚠ " + warnings.join(" ") : "");
            } else {
                const ref = fb.doc(fb.collection(fb.db, "quizzes"));
                await fb.setDoc(ref, Object.assign({}, quiz, {
                    createdAt: now,
                    updatedAt: now,
                    createdBy: adminUsername
                }));
                editingId = ref.id;
                els.editorTitle.textContent = "Edit quiz";
                els.deleteBtn.hidden = false;
                const warnings = quizScheduleWarnings(quiz);
                els.editorMessage.textContent = "✓ Quiz created and saved." +
                    (warnings.length ? " ⚠ " + warnings.join(" ") : "");
            }
        } catch (err) {
            console.error("Quiz save failed", err);
            if (isPermissionError(err)) showRulesBanner();
            els.editorMessage.classList.add("error");
            els.editorMessage.textContent = isPermissionError(err)
                ? "⚠ Save blocked by Firestore rules — publish the updated rules, then save again. Your questions stay in the editor."
                : "⚠ Could not save the quiz. Please try again.";
        } finally {
            saving = false;
            els.saveBtn.disabled = false;
            els.saveBtn.textContent = "Save quiz";
        }
    });

    els.deleteBtn.addEventListener("click", async () => {
        if (!editingId || saving) return;
        if (!window.confirm("Delete this quiz permanently? Student submissions for it will stay in Results until reset.")) return;
        saving = true;
        els.deleteBtn.disabled = true;
        els.deleteBtn.textContent = "Deleting…";
        try {
            await fb.deleteDoc(fb.doc(fb.db, "quizzes", editingId));
            closeEditor();
        } catch (err) {
            console.error("Quiz delete failed", err);
            if (isPermissionError(err)) showRulesBanner();
            els.editorMessage.classList.add("error");
            els.editorMessage.textContent = "⚠ Could not delete the quiz. Please try again.";
        } finally {
            saving = false;
            els.deleteBtn.disabled = false;
            els.deleteBtn.textContent = "Delete quiz";
        }
    });

    /* ---------- Results ---------- */
    els.resultsQuiz.addEventListener("change", loadResults);


    /* ---------- Exam report: summary, hardest questions,
       time management, individual student monitoring ---------- */
    function renderExamReport(quiz, rows) {
        if (!els.report) return;
        if (!quiz || !rows.length) { els.report.innerHTML = ""; return; }
        const questions = Array.isArray(quiz.questions) ? quiz.questions : [];
        const percents = rows.map((r) => Number(r.percent) || 0).sort((a, b) => a - b);
        const avg = Math.round(percents.reduce((a, b) => a + b, 0) / percents.length);
        const median = percents[Math.floor(percents.length / 2)];
        const times = rows.map((r) => Number(r.timeTakenSeconds) || 0).filter((t) => t > 0);
        const avgTime = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;
        const fastest = rows.slice().sort((a, b) => (Number(a.timeTakenSeconds) || 1e9) - (Number(b.timeTakenSeconds) || 1e9))[0];
        const slowest = rows.slice().sort((a, b) => (Number(b.timeTakenSeconds) || 0) - (Number(a.timeTakenSeconds) || 0))[0];
        const autoCount = rows.filter((r) => r.autoSubmitted).length;
        const tabCount = rows.filter((r) => Number(r.tabSwitches) > 0).length;
        const belowHalf = rows.filter((r) => (Number(r.percent) || 0) < 50).length;

        const qStats = questions.map((q, qi) => {
            let wrong = 0, blank = 0;
            const wrongPicks = {};
            rows.forEach((r) => {
                const graded = gradeQuiz(quiz, r.answers || {});
                const pq = graded.perQuestion[qi];
                const given = (r.answers || {})[q.id];
                if (given === undefined || given === "") blank += 1;
                if (pq && !pq.correct) {
                    wrong += 1;
                    if (q.type === "mcq" && given !== undefined) {
                        const label = String((q.options || [])[Number(given)] || given);
                        wrongPicks[label] = (wrongPicks[label] || 0) + 1;
                    }
                }
            });
            const topWrong = Object.entries(wrongPicks).sort((a, b) => b[1] - a[1])[0];
            return { q, qi, wrong, blank, wrongPct: Math.round((wrong / rows.length) * 100), topWrong };
        }).sort((a, b) => b.wrongPct - a.wrongPct);

        const card = (label, value) =>
            '<div class="exam-result-row"><div class="exam-result-main"><strong>' + esc(label) +
            '</strong><small>' + esc(value) + '</small></div></div>';

        const ranked = rows.slice().sort((a, b) =>
            (Number(b.percent) || 0) - (Number(a.percent) || 0) ||
            (Number(a.timeTakenSeconds) || 0) - (Number(b.timeTakenSeconds) || 0));

        const bar = (label, pct, value, color) =>
            '<div style="display:grid;grid-template-columns:110px 1fr 90px;gap:10px;align-items:center;margin:6px 0;font-size:12px;color:#cbd5e1">' +
            '<span>' + esc(label) + '</span>' +
            '<span style="height:16px;border-radius:8px;background:rgba(255,255,255,.08);overflow:hidden;display:block">' +
            '<span style="display:block;height:100%;width:' + Math.max(0, Math.min(100, pct)) + '%;background:' + (color || "#A6FF2E") + ';border-radius:8px"></span></span>' +
            '<span>' + esc(value) + '</span></div>';
        const bands = [[0,24],[25,49],[50,74],[75,89],[90,100]].map(([lo,hi]) => {
            const n = rows.filter((r) => (Number(r.percent)||0) >= lo && (Number(r.percent)||0) <= hi).length;
            return { label: lo + "–" + hi + "%", n, pct: Math.round((n / rows.length) * 100) };
        });
        const scoreChart = '<h3 style="margin:16px 0 8px">Score distribution</h3>' +
            bands.map((b) => bar(b.label, b.pct, b.n + " students (" + b.pct + "%)")).join("");
        const wrongChart = '<h3 style="margin:16px 0 8px">Wrong answers by question</h3>' +
            qStats.slice(0, 10).map((s) => bar("Q" + (s.qi + 1), s.wrongPct,
                s.wrongPct + "% wrong", s.wrongPct >= 60 ? "#ff6b7a" : s.wrongPct >= 35 ? "#ffb020" : "#A6FF2E")).join("");
        const limitSec = (Number(quiz.timeLimitMinutes) || 0) * 60;
        const timeChart = limitSec ? '<h3 style="margin:16px 0 8px">Time used (top 10 slowest)</h3>' +
            rows.slice().sort((a,b)=>(Number(b.timeTakenSeconds)||0)-(Number(a.timeTakenSeconds)||0)).slice(0,10)
                .map((r) => bar(r.studentId || "", Math.round(((Number(r.timeTakenSeconds)||0)/limitSec)*100),
                    formatDuration(r.timeTakenSeconds), "#5b8cff")).join("") : "";

        els.report.innerHTML =
            '<h3 style="margin:16px 0 8px">Exam Report — ' + esc(quiz.title || "") + '</h3>' +
            card("Class summary", rows.length + " students · average " + avg + "% · median " + median +
                "% · highest " + percents[percents.length - 1] + "% · lowest " + percents[0] +
                "% · below 50%: " + belowHalf + " students") +
            card("Time management", "Average time " + formatDuration(avgTime) +
                " of " + (quiz.timeLimitMinutes || "—") + " min · fastest " +
                (fastest ? (fastest.studentName || fastest.studentId) + " (" + formatDuration(fastest.timeTakenSeconds) + ")" : "—") +
                " · slowest " + (slowest ? (slowest.studentName || slowest.studentId) + " (" + formatDuration(slowest.timeTakenSeconds) + ")" : "—") +
                " · auto-submitted (time up): " + autoCount) +
            card("Integrity", tabCount + " student(s) left the exam tab" +
                (tabCount ? " — see individual list below" : "")) +
            scoreChart + timeChart + wrongChart +
            '<h3 style="margin:16px 0 8px">Most wrong answers</h3>' +
            qStats.slice(0, 10).map((s) => card(
                "Q" + (s.qi + 1) + " — " + s.wrongPct + "% wrong (" + s.wrong + "/" + rows.length + ")",
                String(s.q.text || "").slice(0, 140) + " · Correct: " + correctAnswerText(s.q) +
                (s.topWrong ? " · Most picked wrong: " + s.topWrong[0] + " (" + s.topWrong[1] + ")" : "") +
                (s.blank ? " · blank: " + s.blank : "")
            )).join("") +
            '<h3 style="margin:16px 0 8px">Individual student monitoring</h3>' +
            ranked.map((r, i) => {
                const graded = gradeQuiz(quiz, r.answers || {});
                const wrongQs = graded.perQuestion
                    .map((pq, qi) => pq.correct ? null : "Q" + (qi + 1)).filter(Boolean).join(", ");
                return card(
                    "#" + (i + 1) + " " + (r.studentName || "Student") + " · " + (r.studentId || "") +
                    " — " + r.score + "/" + r.total + " (" + r.percent + "%)",
                    "Time " + formatDuration(r.timeTakenSeconds) +
                    (r.autoSubmitted ? " · auto-submitted" : "") +
                    (Number(r.tabSwitches) > 0 ? " · left tab " + Number(r.tabSwitches) + "×" : "") +
                    " · wrong: " + (wrongQs || "none")
                );
            }).join("");
    }

    async function loadResults() {
        const quizId = els.resultsQuiz.value;
        els.resultsMessage.classList.remove("error");
        if (!quizId) {
            els.resultsMessage.textContent = "";
            els.resultsList.innerHTML = "";
            if (els.report) els.report.innerHTML = "";
            return;
        }
        els.resultsMessage.textContent = "Loading submissions…";
        try {
            const snap = await fb.getDocs(fb.query(
                fb.collection(fb.db, "quizSubmissions"),
                fb.where("quizId", "==", quizId)
            ));
            const rows = [];
            snap.forEach((d) => rows.push(Object.assign({ docId: d.id }, d.data())));
            rows.sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0));
            els.resultsMessage.textContent = rows.length
                ? rows.length + " submission" + (rows.length === 1 ? "" : "s") + "."
                : "";
            renderExamReport(quizzes.find((q) => q.id === quizId), rows);
            if (!rows.length) {
                els.resultsList.innerHTML = '<div class="exam-empty">No submissions yet for this quiz.</div>';
                return;
            }
            els.resultsList.innerHTML = rows.map((row) =>
                '<div class="exam-result-row"><div class="exam-result-main">' +
                "<strong>" + esc(row.studentName || "Student") + " · " + esc(row.studentId || "") + "</strong>" +
                "<small>" + esc(examCohortLabel(row.cohort)) + " · submitted " + esc(formatDateTime(row.submittedAt)) +
                " · time taken " + esc(formatDuration(row.timeTakenSeconds)) +
                (Number(row.tabSwitches) > 0 ? " · left tab " + Number(row.tabSwitches) + "×" : "") +
                (row.autoSubmitted ? " · auto-submitted" : "") + "</small></div>" +
                '<span class="exam-score-pill">' + esc(row.score) + " / " + esc(row.total) +
                " (" + esc(row.percent) + "%)</span>" +
                '<button type="button" class="exam-small-btn danger" data-reset-submission="' + esc(row.docId) +
                '">Reset (allow retake)</button></div>').join("");
            els.resultsList.querySelectorAll("[data-reset-submission]").forEach((btn) => {
                btn.addEventListener("click", () => resetSubmission(btn));
            });
        } catch (err) {
            console.error("Exam results load failed", err);
            if (isPermissionError(err)) showRulesBanner();
            els.resultsMessage.classList.add("error");
            els.resultsMessage.textContent = isPermissionError(err)
                ? "Results are blocked by Firestore rules — see the note above."
                : "Submissions could not be loaded. Please try again.";
            els.resultsList.innerHTML = "";
        }
    }

    async function resetSubmission(btn) {
        const docId = btn.getAttribute("data-reset-submission");
        if (!window.confirm("Reset this submission? The student will be able to take the exam again and this score will be removed.")) return;
        btn.disabled = true;
        btn.textContent = "Resetting…";
        try {
            await fb.deleteDoc(fb.doc(fb.db, "quizSubmissions", docId));
            await fb.deleteDoc(fb.doc(fb.db, "quizSessions", docId)).catch(() => {});
            els.resultsMessage.textContent = "✓ Submission reset — the student can retake the exam.";
            loadResults();
        } catch (err) {
            console.error("Submission reset failed", err);
            if (isPermissionError(err)) showRulesBanner();
            btn.disabled = false;
            btn.textContent = "⚠ Retry reset";
            els.resultsMessage.classList.add("error");
            els.resultsMessage.textContent = "Could not reset the submission. Please try again.";
        }
    }
}

if (typeof document !== "undefined") {
    initAdminExam();
}
