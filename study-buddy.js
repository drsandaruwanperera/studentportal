/* Study Buddy AI chat.
   Ships dark: appSettings/studyBuddy { enabled, dailyLimit }.
   While the toggle is OFF (default), nothing here changes the page —
   the sidebar pill keeps scrolling to the Home Study Buddy card and
   the prompt chips keep their current behaviour.
   While ON: the pill, the prompt chips and a mobile floating button
   open this chat. The Gemini key never reaches the browser; questions
   go to the studyBuddyChat Cloud Function (functions/index.js). */

import { db, doc, onSnapshot } from "./firebase.js";

export const STUDY_BUDDY_ENDPOINT =
    "https://asia-south1-answersheet2026.cloudfunctions.net/studyBuddyChat";
export const STUDY_BUDDY_MAX_MESSAGE_CHARS = 1000;

const ERROR_MESSAGES = {
    disabled: "Study Buddy AI is not switched on yet.",
    daily_limit: "You have used today's Study Buddy questions. Please come back tomorrow, or ask your teacher in class.",
    exam_active: "Study Buddy is paused while your online exam is running. Good luck with the paper!",
    student_not_found: "We could not find your student account. Please sign in again.",
    archived: "Study Buddy is not available for this account.",
    message_too_long: "That question is too long. Please shorten it and try again.",
    missing_message: "Please type a question first.",
    missing_student: "Student ID is missing. Please sign in again.",
    ai_unavailable: "Study Buddy could not answer just now. Please try again in a moment.",
    server_error: "Study Buddy could not answer just now. Please try again in a moment."
};

export function studyBuddyErrorMessage(code, serverMessage) {
    return serverMessage || ERROR_MESSAGES[code] || ERROR_MESSAGES.ai_unavailable;
}

export function isExamScreenPresent(root) {
    return Boolean((root || document).querySelector(".exam-screen"));
}

function loadStylesheet() {
    if (document.querySelector('link[data-study-buddy-css]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./study-buddy.css?v=1", import.meta.url).href;
    link.setAttribute("data-study-buddy-css", "1");
    document.head.appendChild(link);
}

export function initStudyBuddy(options) {
    const opts = options || {};
    const cohortKey = opts.cohortKey || "";
    const endpoint = opts.endpoint || STUDY_BUDDY_ENDPOINT;
    const fetchImpl = opts.fetchImpl || ((...args) => fetch(...args));

    let enabled = false;
    let panel = null;
    let fab = null;
    let messagesEl = null;
    let inputEl = null;
    let sendBtn = null;
    let statusEl = null;
    let history = [];
    let sending = false;

    function studentId() {
        return String(sessionStorage.getItem("studentId") || "").trim();
    }

    function buildUi() {
        if (panel) return;
        loadStylesheet();

        fab = document.createElement("button");
        fab.type = "button";
        fab.className = "sb-fab";
        fab.setAttribute("aria-label", "Open Study Buddy AI chat");
        fab.innerHTML =
            '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1" fill="currentColor"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/><path d="M9.5 16.5h5"/><path d="M4 13H2.5M21.5 13H20"/></svg>';
        // Draggable anywhere; tap opens chat. Position remembered.
        (function () {
            var dragged = false;
            try {
                var saved = JSON.parse(localStorage.getItem("sbFabPos") || "null");
                if (saved && isFinite(saved.x) && isFinite(saved.y)) {
                    fab.style.left = Math.min(Math.max(4, saved.x), innerWidth - 60) + "px";
                    fab.style.top = Math.min(Math.max(4, saved.y), innerHeight - 60) + "px";
                    fab.style.right = "auto"; fab.style.bottom = "auto";
                }
            } catch (e) {}
            fab.addEventListener("pointerdown", function (ev) {
                var r = fab.getBoundingClientRect();
                var dx = ev.clientX - r.left, dy = ev.clientY - r.top;
                dragged = false;
                function move(e) {
                    if (Math.abs(e.clientX - (r.left + dx)) + Math.abs(e.clientY - (r.top + dy)) > 6) dragged = true;
                    if (!dragged) return;
                    fab.style.left = Math.min(Math.max(4, e.clientX - dx), innerWidth - r.width - 4) + "px";
                    fab.style.top = Math.min(Math.max(4, e.clientY - dy), innerHeight - r.height - 4) + "px";
                    fab.style.right = "auto"; fab.style.bottom = "auto";
                }
                function up() {
                    removeEventListener("pointermove", move);
                    removeEventListener("pointerup", up);
                    if (dragged) {
                        try { localStorage.setItem("sbFabPos", JSON.stringify({ x: parseFloat(fab.style.left), y: parseFloat(fab.style.top) })); } catch (e) {}
                    }
                }
                addEventListener("pointermove", move);
                addEventListener("pointerup", up);
            });
            fab.addEventListener("click", function (ev) {
                if (dragged) { ev.preventDefault(); ev.stopPropagation(); dragged = false; return; }
                openChat();
            });
        })();
        document.body.appendChild(fab);

        panel = document.createElement("section");
        panel.className = "sb-panel";
        panel.setAttribute("aria-label", "Study Buddy AI chat");
        panel.hidden = true;
        panel.innerHTML =
            '<div class="sb-head">' +
            '  <span class="sb-head-ic"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 4.6L18.5 9l-4.6 1.4L12 15l-1.9-4.6L5.5 9l4.6-1.4z"/><path d="M19 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg></span>' +
            '  <span class="sb-head-txt"><strong>Study Buddy</strong><small>AI Accounting help for your cohort</small></span>' +
            '  <button type="button" class="sb-icon-btn" data-sb-clear aria-label="Clear chat" title="Clear chat">' +
            '    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>' +
            "  </button>" +
            '  <button type="button" class="sb-icon-btn" data-sb-close aria-label="Close Study Buddy" title="Close">' +
            '    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
            "  </button>" +
            "</div>" +
            '<div class="sb-messages" data-sb-messages aria-live="polite"></div>' +
            '<p class="sb-status" data-sb-status role="status"></p>' +
            '<div class="sb-compose">' +
            '  <textarea data-sb-input rows="1" maxlength="' + STUDY_BUDDY_MAX_MESSAGE_CHARS + '" placeholder="Ask an Accounting question..." aria-label="Your question"></textarea>' +
            '  <button type="button" class="sb-send" data-sb-send aria-label="Send question">' +
            '    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/></svg>' +
            "  </button>" +
            "</div>" +
            '<p class="sb-foot">Study Buddy is AI and can make mistakes. Check important answers with your teacher.</p>';
        document.body.appendChild(panel);

        messagesEl = panel.querySelector("[data-sb-messages]");
        inputEl = panel.querySelector("[data-sb-input]");
        sendBtn = panel.querySelector("[data-sb-send]");
        statusEl = panel.querySelector("[data-sb-status]");

        panel.querySelector("[data-sb-close]").addEventListener("click", closeChat);
        panel.querySelector("[data-sb-clear]").addEventListener("click", () => {
            history = [];
            messagesEl.innerHTML = "";
            setStatus("");
            addWelcome();
        });
        sendBtn.addEventListener("click", () => send(inputEl.value));
        inputEl.addEventListener("keydown", (event) => {
            if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send(inputEl.value);
            }
        });
        inputEl.addEventListener("input", () => {
            inputEl.style.height = "auto";
            inputEl.style.height = Math.min(inputEl.scrollHeight, 110) + "px";
        });
        addWelcome();
    }

    function addWelcome() {
        addMessage("model",
            "Hi! I am Study Buddy. Ask me an Accounting question — in English, Sinhala or Singlish — and I will explain it step by step.");
    }

    function addMessage(role, text) {
        const row = document.createElement("div");
        row.className = "sb-msg " + (role === "user" ? "sb-msg-user" : "sb-msg-buddy");
        const bubble = document.createElement("div");
        bubble.className = "sb-bubble";
        bubble.textContent = text;
        row.appendChild(bubble);
        messagesEl.appendChild(row);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        return row;
    }

    function setStatus(text) {
        if (statusEl) statusEl.textContent = text || "";
    }

    function openChat(prefill) {
        if (!enabled) return;
        if (isExamScreenPresent(document)) return;
        buildUi();
        panel.hidden = false;
        document.body.classList.add("sb-open");
        if (prefill) inputEl.value = prefill;
        setTimeout(() => inputEl.focus(), 60);
    }

    function closeChat() {
        if (!panel) return;
        panel.hidden = true;
        document.body.classList.remove("sb-open");
    }

    async function send(rawText) {
        const text = String(rawText || "").trim();
        if (!text || sending) return;
        if (isExamScreenPresent(document)) {
            addMessage("model", ERROR_MESSAGES.exam_active);
            return;
        }
        if (!navigator.onLine) {
            addMessage("model", "You seem to be offline. Please check your connection and try again.");
            return;
        }
        sending = true;
        sendBtn.disabled = true;
        inputEl.value = "";
        inputEl.style.height = "auto";
        addMessage("user", text);
        const typing = addMessage("model", "Study Buddy is thinking...");
        typing.classList.add("sb-typing");
        setStatus("");
        try {
            const response = await fetchImpl(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    studentId: studentId(),
                    cohortKey,
                    message: text,
                    history: history.slice(-10)
                })
            });
            const data = await response.json().catch(() => null);
            typing.remove();
            if (data && data.ok && data.reply) {
                addMessage("model", data.reply);
                history.push({ role: "user", text });
                history.push({ role: "model", text: data.reply });
                history = history.slice(-20);
                if (typeof data.remaining === "number") {
                    setStatus(data.remaining + " of " + data.dailyLimit + " questions left today");
                }
            } else {
                addMessage("model", studyBuddyErrorMessage(data && data.error, data && data.message));
            }
        } catch (err) {
            typing.remove();
            addMessage("model", ERROR_MESSAGES.ai_unavailable);
        } finally {
            sending = false;
            sendBtn.disabled = false;
            inputEl.focus();
        }
    }

    function applyEnabled(next) {
        enabled = next === true;
        if (enabled) {
            buildUi();
            fab.hidden = isExamScreenPresent(document);
        } else {
            closeChat();
            if (fab) fab.hidden = true;
        }
    }

    // Sidebar pill + prompt chips open the chat only while enabled;
    // capture phase so the existing scroll/highlight handlers are
    // untouched while OFF and pre-empted while ON.
    document.addEventListener("click", (event) => {
        if (!enabled) return;
        const pill = event.target.closest && event.target.closest("#studyBuddyLauncher");
        const chip = event.target.closest && event.target.closest(".prompt-chip");
        if (pill) {
            event.preventDefault();
            event.stopPropagation();
            openChat();
        } else if (chip) {
            event.preventDefault();
            event.stopPropagation();
            openChat();
            send(chip.textContent);
        }
    }, true);

    // Hide during an online exam: the exam player renders .exam-screen.
    const observer = new MutationObserver(() => {
        const examActive = isExamScreenPresent(document);
        if (fab) fab.hidden = !enabled || examActive;
        if (examActive) closeChat();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    if (opts.skipFirestore) {
        applyEnabled(opts.initialEnabled === true);
    } else {
        try {
            onSnapshot(doc(db, "appSettings", "studyBuddy"), (snap) => {
                const data = snap.exists() ? snap.data() : null;
                applyEnabled(Boolean(data && data.enabled === true));
            }, () => applyEnabled(false));
        } catch (err) {
            applyEnabled(false);
        }
    }

    return {
        openChat,
        closeChat,
        isEnabled: () => enabled,
        _applyEnabled: applyEnabled,
        _send: send
    };
}
