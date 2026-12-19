// =====================================================
// MANDATORY MOBILE NUMBER PROMPT (student-phone-prompt.js?v=1)
// Shown on the 4 cohort dashboards after login when the
// signed-in student has no valid mobile number and the
// admin toggle appSettings/sms.phonePrompt is ON (default).
//
// There is deliberately NO dismiss path — no Later button,
// no close X, no backdrop/Escape dismissal. The student
// continues only after saving a valid Sri Lanka mobile
// number (07x, +947x, 94x, spaces/dashes all accepted),
// or by using the discreet Sign out link (wrong account).
//
// Dialog order: password change / recovery-code setup and
// the install prompt happen on the login page before the
// dashboard loads, so this prompt naturally comes after
// them. It is deferred while the Exam view / an active
// exam screen is open so it never blocks exam entry, and
// appears as soon as the student leaves the exam.
// =====================================================

import { normalizePhoneNumber, normalizeSmsSettings, studentPhone } from "./sms-shared.js?v=2";

/** Pure decision helper (harness-tested). */
export function shouldShowPhonePrompt(settingsData, studentData) {
    const settings = normalizeSmsSettings(settingsData);
    if (settings.phonePrompt !== true) return false;
    if (!studentData || studentData.archived === true) return false;
    return studentPhone(studentData) === "";
}

/** Exam entry must never be blocked by this prompt. */
export function isExamDeferActive(root) {
    const doc = root || document;
    if (doc.querySelector(".exam-screen")) return true;
    const examView = doc.getElementById ? doc.getElementById("view-exam") : null;
    return Boolean(examView && examView.classList && examView.classList.contains("active"));
}

const CSS = `
.lms-phone-backdrop{position:fixed;inset:0;z-index:100000;display:grid;place-items:center;padding:18px;background:radial-gradient(640px 420px at 50% 28%,rgba(166,255,46,.10),transparent 70%),rgba(2,6,18,.78);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);font-family:"Archivo",Arial,sans-serif;box-sizing:border-box}
.lms-phone-card{width:min(430px,100%);max-height:94svh;overflow:auto;padding:30px 26px 22px;border:1px solid rgba(166,255,46,.28);border-radius:26px;background:linear-gradient(160deg,rgba(13,24,48,.96),rgba(3,8,20,.97));color:#f2f7ec;box-shadow:0 50px 110px rgba(0,0,0,.7),0 0 90px rgba(166,255,46,.10);box-sizing:border-box;animation:lmsPhoneIn .45s cubic-bezier(.2,.8,.2,1) both}
@keyframes lmsPhoneIn{from{opacity:0;transform:translateY(26px) scale(.98)}to{opacity:1;transform:none}}
.lms-phone-eyebrow{font-size:11px;font-weight:800;letter-spacing:.18em;color:#a6ff2e;text-transform:uppercase}
.lms-phone-card h2{margin:10px 0 8px;font-size:26px;line-height:1.15;font-weight:850}
.lms-phone-card p{margin:0 0 14px;font-size:14.5px;line-height:1.55;color:#c9d4e4;font-weight:600}
.lms-phone-label{display:block;font-size:12.5px;font-weight:800;letter-spacing:.04em;color:#e8f2ff;margin-bottom:8px}
.lms-phone-input{width:100%;box-sizing:border-box;padding:15px 16px;border-radius:14px;border:1.5px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font-size:18px;font-weight:700;letter-spacing:.04em;outline:none}
.lms-phone-input:focus{border-color:#a6ff2e;box-shadow:0 0 0 4px rgba(166,255,46,.16)}
.lms-phone-input[aria-invalid="true"]{border-color:#ff7a7a;box-shadow:0 0 0 4px rgba(255,90,90,.14)}
.lms-phone-hint{margin-top:8px;font-size:12.5px;color:#93a5bf;font-weight:600;line-height:1.5}
.lms-phone-status{min-height:20px;margin-top:10px;font-size:13.5px;font-weight:700;color:#ffb3b3;line-height:1.45}
.lms-phone-status.ok{color:#a6ff2e}
.lms-phone-save{width:100%;margin-top:8px;padding:16px;border:0;border-radius:15px;background:#a6ff2e;color:#07130a;font-size:16px;font-weight:850;cursor:pointer}
.lms-phone-save:disabled{opacity:.55;cursor:wait}
.lms-phone-signout{display:block;margin:16px auto 0;padding:6px 10px;border:0;background:none;color:#8fa2bd;font-size:13px;font-weight:700;text-decoration:underline;cursor:pointer}
@media (prefers-reduced-motion:reduce){.lms-phone-card{animation:none}}
`;

export function initPhonePrompt(options) {
    const opts = options || {};
    let studentId = "";
    try {
        if (sessionStorage.getItem("loggedIn") !== "true") return null;
        studentId = String(sessionStorage.getItem("studentId") || "").trim();
    } catch (e) { return null; }
    if (!studentId) return null;

    let backdrop = null;
    let settingsData = null;
    let studentData = null;
    let settingsReady = false;
    let studentReady = false;
    let saving = false;
    let finished = false;

    function removePrompt() {
        if (backdrop) { backdrop.remove(); backdrop = null; }
        document.body.style.overflow = "";
    }

    function signOut() {
        try {
            sessionStorage.clear();
            localStorage.removeItem("drsandaruwanLmsInstalledSessionV1");
        } catch (e) {}
        window.location.href = new URL("./index.html", import.meta.url).href;
    }

    function buildPrompt(fb, studentRef) {
        if (!document.querySelector("style[data-lms-phone-css]")) {
            const style = document.createElement("style");
            style.setAttribute("data-lms-phone-css", "1");
            style.textContent = CSS;
            document.head.appendChild(style);
        }
        backdrop = document.createElement("div");
        backdrop.className = "lms-phone-backdrop";
        backdrop.innerHTML =
            '<div class="lms-phone-card" role="dialog" aria-modal="true" ' +
            'aria-labelledby="lmsPhoneTitle" aria-describedby="lmsPhoneDesc">' +
            '<div class="lms-phone-eyebrow">One quick step</div>' +
            '<h2 id="lmsPhoneTitle">Add your mobile number</h2>' +
            '<p id="lmsPhoneDesc">LMS updates — new papers, quizzes, notices and results — ' +
            'are sent to students by SMS. Please add your mobile number to continue.</p>' +
            '<label class="lms-phone-label" for="lmsPhoneInput">Mobile number</label>' +
            '<input class="lms-phone-input" id="lmsPhoneInput" type="tel" inputmode="tel" ' +
            'autocomplete="tel" placeholder="07X XXX XXXX" aria-describedby="lmsPhoneHint lmsPhoneStatus">' +
            '<div class="lms-phone-hint" id="lmsPhoneHint">Sri Lanka mobile numbers only — ' +
            'for example 077 123 4567 or +94 77 123 4567.</div>' +
            '<div class="lms-phone-status" id="lmsPhoneStatus" role="alert" aria-live="assertive"></div>' +
            '<button type="button" class="lms-phone-save" id="lmsPhoneSave">Save number &amp; continue</button>' +
            '<button type="button" class="lms-phone-signout" id="lmsPhoneSignOut">Sign out</button>' +
            "</div>";
        document.body.appendChild(backdrop);
        document.body.style.overflow = "hidden";

        const input = backdrop.querySelector("#lmsPhoneInput");
        const saveBtn = backdrop.querySelector("#lmsPhoneSave");
        const signOutBtn = backdrop.querySelector("#lmsPhoneSignOut");
        const status = backdrop.querySelector("#lmsPhoneStatus");

        // No dismissal: backdrop click and Escape do nothing.
        backdrop.addEventListener("click", (event) => {
            if (event.target === backdrop) input.focus();
        });
        backdrop.addEventListener("keydown", (event) => {
            if (event.key === "Escape") { event.preventDefault(); return; }
            if (event.key === "Enter" && event.target === input) {
                event.preventDefault();
                saveBtn.click();
                return;
            }
            if (event.key === "Tab") {
                const focusables = [input, saveBtn, signOutBtn].filter((el) => !el.disabled);
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault(); last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault(); first.focus();
                }
            }
        });
        input.addEventListener("input", () => {
            input.removeAttribute("aria-invalid");
            status.textContent = "";
            status.classList.remove("ok");
        });
        signOutBtn.addEventListener("click", signOut);

        saveBtn.addEventListener("click", async () => {
            if (saving) return;
            const normalized = normalizePhoneNumber(input.value);
            if (!normalized) {
                input.setAttribute("aria-invalid", "true");
                status.classList.remove("ok");
                status.textContent =
                    "That does not look like a Sri Lanka mobile number. " +
                    "Enter 10 digits starting with 07 — for example 077 123 4567.";
                input.focus();
                return;
            }
            saving = true;
            saveBtn.disabled = true;
            input.disabled = true;
            status.classList.remove("ok");
            status.textContent = "Saving…";
            try {
                // Only the phoneNumber field is touched.
                await fb.updateDoc(studentRef, { phoneNumber: normalized });
                status.classList.add("ok");
                status.textContent = "✓ Number saved. Thank you!";
                finished = true;
                setTimeout(removePrompt, 650);
            } catch (err) {
                console.error("Phone number save failed", err);
                saving = false;
                saveBtn.disabled = false;
                input.disabled = false;
                status.classList.remove("ok");
                status.textContent =
                    "Could not save your number. Check your connection and tap Save again.";
                input.focus();
            }
        });

        setTimeout(() => input.focus(), 60);
    }

    async function start() {
        let fb;
        try {
            fb = await import("./firebase.js");
        } catch (err) {
            // Fail open: never trap a student on a load error.
            console.error("Phone prompt Firebase load failed", err);
            return;
        }
        const studentRef = fb.doc(fb.db, "students", studentId);
        const settingsRef = fb.doc(fb.db, "appSettings", "sms");

        function evaluate() {
            if (finished || !settingsReady || !studentReady) return;
            if (!shouldShowPhonePrompt(settingsData, studentData)) {
                removePrompt();
                return;
            }
            if (isExamDeferActive(document)) {
                removePrompt();
                return;
            }
            if (!backdrop) buildPrompt(fb, studentRef);
        }

        fb.onSnapshot(settingsRef, (snap) => {
            settingsData = snap.exists() ? snap.data() : null;
            settingsReady = true;
            evaluate();
        }, (err) => {
            console.error("Phone prompt settings load failed", err);
            settingsData = null; // defaults: prompt ON
            settingsReady = true;
            evaluate();
        });

        fb.onSnapshot(studentRef, (snap) => {
            studentData = snap.exists() ? snap.data() : null;
            studentReady = true;
            if (studentData && studentPhone(studentData) !== "") finished = true;
            evaluate();
        }, (err) => {
            // Fail open on read error rather than trapping the student.
            console.error("Phone prompt student load failed", err);
            studentReady = true;
            studentData = { phoneNumber: "+94700000000" };
            evaluate();
        });

        // Re-evaluate when the student enters/leaves the Exam view
        // or an exam screen opens/closes.
        const observer = new MutationObserver(() => evaluate());
        observer.observe(document.body, {
            childList: true, subtree: true,
            attributes: true, attributeFilter: ["class"]
        });
    }

    void start();
    return { studentId };
}
