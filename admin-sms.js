// =====================================================
// ADMIN SMS (admin-sms.js?v=3)
// Superadmin-only. Compose + templates + audience/cost
// estimate, phone coverage, auto-alert toggles and
// provider settings (appSettings/sms). Provider: Dialog
// eSMS, connected server-side only. Send stays disabled
// until apiConnected is true, and also during Dialog's
// 20:00-08:00 Asia/Colombo blackout (see smsSendGate in
// sms-shared.js). Auto-alert toggles are stored only —
// automatic sending is not wired yet.
// =====================================================

import {
    SMS_AUDIENCES,
    SMS_AUTO_ALERTS,
    SMS_COHORT_LABELS,
    SMS_TEMPLATES,
    defaultSmsSettings,
    estimateSmsCost,
    fillSmsTemplate,
    formatSmsSendResult,
    isDialogBlackout,
    normalizeSmsSettings,
    smsAudienceStats,
    smsLogProviderSummary,
    smsRecipientCount,
    smsSegmentInfo,
    smsSendGate,
    studentPhone
} from "./sms-shared.js?v=3";
import { resolveStudentCohort } from "./student-cohort.js?v=al-routing-20261214";

const SMS_SEND_ENDPOINT = "https://asia-south1-answersheet2026.cloudfunctions.net/smsSend";

function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>\"]/g, (m) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
    }[m]));
}

function formatRs(value) {
    return "Rs. " + Number(value || 0).toLocaleString("en-LK", {
        minimumFractionDigits: 2, maximumFractionDigits: 2
    });
}

function formatDateTime(ms) {
    if (!ms) return "—";
    const d = new Date(Number(ms));
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
        " " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

async function initAdminSms() {
    const role = String(sessionStorage.getItem("adminRole") || "")
        .trim().toLowerCase().replace(/[\s_-]+/g, "");
    const loggedIn = sessionStorage.getItem("adminLoggedIn") === "true";
    const superAdmin = role === "full" || role === "superadmin";
    const adminUsername = sessionStorage.getItem("adminUsername") || "Admin";

    if (!loggedIn) { window.location.replace("admin-login.html"); return; }
    if (!superAdmin) { window.location.replace("admin.html"); return; }

    const els = {
        banner: document.getElementById("smsApiBanner"),
        blackoutBanner: document.getElementById("smsBlackoutBanner"),
        template: document.getElementById("smsTemplate"),
        audience: document.getElementById("smsAudience"),
        testNumberField: document.getElementById("smsTestNumberField"),
        testNumber: document.getElementById("smsTestNumber"),
        message: document.getElementById("smsMessage"),
        estimate: document.getElementById("smsEstimate"),
        composeStatus: document.getElementById("smsComposeStatus"),
        reviewBtn: document.getElementById("smsReviewBtn"),
        clearBtn: document.getElementById("smsClearBtn"),
        coverage: document.getElementById("smsCoverage"),
        phonePrompt: document.getElementById("smsPhonePrompt"),
        phonePromptStatus: document.getElementById("smsPhonePromptStatus"),
        autoAlerts: document.getElementById("smsAutoAlerts"),
        autoStatus: document.getElementById("smsAutoStatus"),
        apiStatus: document.getElementById("smsApiStatus"),
        walletBalance: document.getElementById("smsWalletBalance"),
        rate: document.getElementById("smsRate"),
        senderId: document.getElementById("smsSenderId"),
        paymentMethod: document.getElementById("smsPaymentMethod"),
        settingsStatus: document.getElementById("smsSettingsStatus"),
        saveSettingsBtn: document.getElementById("smsSaveSettingsBtn"),
        logStatus: document.getElementById("smsLogStatus"),
        logList: document.getElementById("smsLogList"),
        reportSummary: document.getElementById("smsReportSummary"),
        otpLogStatus: document.getElementById("smsOtpLogStatus"),
        otpLogList: document.getElementById("smsOtpLogList"),
        confirmModal: document.getElementById("smsConfirmModal"),
        confirmBody: document.getElementById("smsConfirmBody"),
        confirmStatus: document.getElementById("smsConfirmStatus"),
        confirmCancelBtn: document.getElementById("smsConfirmCancelBtn"),
        confirmSendBtn: document.getElementById("smsConfirmSendBtn")
    };

    let settings = defaultSmsSettings();
    let stats = smsAudienceStats([]);
    let studentsLoaded = false;
    let studentRows = [];
    let savingSettings = false;
    let sending = false;

    SMS_TEMPLATES.forEach((tpl) => {
        const opt = document.createElement("option");
        opt.value = tpl.id;
        opt.textContent = tpl.label;
        els.template.appendChild(opt);
    });
    SMS_AUDIENCES.forEach((aud) => {
        const opt = document.createElement("option");
        opt.value = aud.key;
        opt.textContent = aud.label;
        els.audience.appendChild(opt);
    });
    els.autoAlerts.innerHTML = SMS_AUTO_ALERTS.map((alert) =>
        '<label class="sms-switch-row">' +
        '<input type="checkbox" data-auto-alert="' + esc(alert.key) + '" disabled>' +
        "<span><strong>" + esc(alert.label) + "</strong><small>" + esc(alert.detail) + "</small></span>" +
        "</label>"
    ).join("");

    function audienceLabel(key) {
        const found = SMS_AUDIENCES.find((a) => a.key === key);
        return found ? found.label : key;
    }

    function currentEstimate() {
        const info = smsSegmentInfo(els.message.value.trim());
        const recipients = els.audience.value === "test"
            ? 1
            : smsRecipientCount(stats, els.audience.value);
        const cost = estimateSmsCost(recipients, info.segments, settings.ratePerSms);
        return { info, recipients, cost };
    }

    function renderEstimate() {
        const { info, recipients, cost } = currentEstimate();
        if (!studentsLoaded) {
            els.estimate.textContent = "Loading students…";
            return;
        }
        els.estimate.innerHTML =
            "<strong>" + recipients + "</strong> recipient" + (recipients === 1 ? "" : "s") +
            " with a mobile number · <strong>" + info.characters + "</strong> characters · " +
            "<strong>" + info.segments + "</strong> SMS segment" + (info.segments === 1 ? "" : "s") +
            " per student (" + info.encoding + ", " + info.perSegment + " chars/segment) · " +
            "estimated cost <strong>" + formatRs(cost) + "</strong> at " + formatRs(settings.ratePerSms) + " per SMS." +
            (recipients === 0
                ? "<br>No active student in this audience has a mobile number yet — add numbers first (see Phone numbers below)."
                : "");
    }

    function downloadContactsCsv(key) {
        const seen = new Set();
        const lines = ["Student ID,Name,Mobile"];
        studentRows.forEach((row) => {
            if (!row.data || row.data.archived === true) return;
            if (key !== "all" && row.cohortKey !== key) return;
            const phone = studentPhone(row.data);
            if (!phone || seen.has(phone)) return;
            seen.add(phone);
            const name = String(row.data.name || row.data.fullName || row.data.studentName || "")
                .replace(/["\r\n,]/g, " ").trim();
            // Local 07 format for eSMS contact upload / Excel.
            lines.push(row.id + "," + name + ",0" + phone.slice(3));
        });
        const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "sms-contacts-" + key + ".csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    function renderCoverage() {
        const order = ["grade10", "grade11", "al2027", "al2028", "al2029", "other"];
        els.coverage.innerHTML =
            '<div class="sms-coverage-card"><strong>All students</strong>' +
            '<span class="sms-coverage-num">' + stats.withPhone + "</span>" +
            "<small>with mobile number · " + stats.withoutPhone + " without · " + stats.active + " active students</small>" +
            '<button type="button" class="sms-secondary-btn" data-download-contacts="all">Download CSV (Excel)</button></div>' +
            order.map((key) => {
                const row = stats.byCohort[key];
                return '<div class="sms-coverage-card"><strong>' + esc(SMS_COHORT_LABELS[key]) + "</strong>" +
                    '<span class="sms-coverage-num">' + row.withPhone + "</span>" +
                    "<small>with mobile number · " + row.withoutPhone + " without · " + row.active + " active students</small>" +
                    '<button type="button" class="sms-secondary-btn" data-download-contacts="' + key + '">Download CSV (Excel)</button></div>';
            }).join("");
        els.coverage.querySelectorAll("[data-download-contacts]").forEach((btn) => {
            btn.addEventListener("click", () => downloadContactsCsv(btn.getAttribute("data-download-contacts")));
        });
    }

    function renderBlackout() {
        els.blackoutBanner.hidden = !isDialogBlackout(Date.now());
    }

    function renderSettings() {
        els.apiStatus.value = settings.apiConnected
            ? "Dialog eSMS — Connected"
            : "Dialog eSMS — Not connected";
        els.banner.hidden = settings.apiConnected;
        renderBlackout();
        if (document.activeElement !== els.rate) els.rate.value = settings.ratePerSms;
        if (document.activeElement !== els.senderId) els.senderId.value = settings.senderId;
        if (document.activeElement !== els.paymentMethod) {
            els.paymentMethod.value = String(settings.paymentMethod);
        }
        els.phonePrompt.checked = settings.phonePrompt === true;
        els.phonePrompt.disabled = false;
        els.autoAlerts.querySelectorAll("[data-auto-alert]").forEach((input) => {
            input.checked = settings.autoAlerts[input.getAttribute("data-auto-alert")] === true;
            input.disabled = false;
        });
        renderEstimate();
    }

    let fb = null;
    try {
        fb = await import("./firebase.js");
    } catch (err) {
        console.error("Admin SMS Firebase load failed", err);
        els.estimate.textContent = "Firebase could not be loaded. Please reload the page.";
        return;
    }

    const settingRef = fb.doc(fb.db, "appSettings", "sms");

    async function saveSettings(patch, statusEl, savedText) {
        if (savingSettings) return false;
        savingSettings = true;
        statusEl.classList.remove("error");
        statusEl.textContent = "Saving…";
        try {
            await fb.setDoc(settingRef, Object.assign({}, patch, {
                updatedAt: Date.now(),
                updatedBy: adminUsername
            }), { merge: true });
            statusEl.textContent = "✓ Saved — " + savedText;
            return true;
        } catch (err) {
            console.error("SMS settings save failed", err);
            statusEl.textContent = "⚠ Could not save. Please try again.";
            statusEl.classList.add("error");
            return false;
        } finally {
            savingSettings = false;
        }
    }

    fb.onSnapshot(settingRef, (snap) => {
        settings = normalizeSmsSettings(snap.exists() ? snap.data() : null);
        renderSettings();
    }, (err) => {
        console.error("SMS settings load failed", err);
        settings = defaultSmsSettings();
        renderSettings();
        els.settingsStatus.textContent = "Could not load live settings — showing safe defaults (API not connected).";
        els.settingsStatus.classList.add("error");
    });

    fb.onSnapshot(fb.collection(fb.db, "students"), (snap) => {
        const rows = [];
        snap.forEach((d) => {
            const data = d.data() || {};
            rows.push({ id: d.id, data, cohortKey: resolveStudentCohort(d.id, data).key });
        });
        studentRows = rows;
        stats = smsAudienceStats(rows);
        studentsLoaded = true;
        renderCoverage();
        renderEstimate();
    }, (err) => {
        console.error("SMS student load failed", err);
        els.coverage.innerHTML = '<div class="sms-empty">Students could not be loaded. Please reload the page.</div>';
        els.estimate.textContent = "Recipient count unavailable — students could not be loaded.";
    });

    let reportCampaigns = [];
    let reportOtps = [];
    function renderSmsReport() {
        if (!els.reportSummary) return;
        const now = new Date();
        const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
        const cost = (e) => Number(e.campaignCost != null ? e.campaignCost : e.estimatedCost) || 0;
        const sum = (rows, from) => rows.filter((e) => Number(e.createdAt || e.requestedAt || 0) >= from)
            .reduce((a, e) => a + cost(e), 0);
        const campaignTotal = sum(reportCampaigns, 0);
        const otpTotal = sum(reportOtps, 0);
        const verified = reportOtps.filter((e) => e.status === "verified").length;
        const row = (label, value) => '<div class="sms-log-row"><div class="sms-log-main"><strong>' +
            esc(label) + '</strong><small>' + esc(value) + '</small></div></div>';
        els.reportSummary.innerHTML =
            row("Total SMS cost (all time)", formatRs(campaignTotal + otpTotal) +
                " — campaigns " + formatRs(campaignTotal) + " (" + reportCampaigns.length + ") · OTP " +
                formatRs(otpTotal) + " (" + reportOtps.length + " requests, " + verified + " verified)") +
            row("This month", formatRs(sum(reportCampaigns, startOfMonth) + sum(reportOtps, startOfMonth)) +
                " — campaigns " + formatRs(sum(reportCampaigns, startOfMonth)) +
                " · OTP " + formatRs(sum(reportOtps, startOfMonth))) +
            row("Today", formatRs(sum(reportCampaigns, startOfDay) + sum(reportOtps, startOfDay)) +
                " — campaigns " + formatRs(sum(reportCampaigns, startOfDay)) +
                " · OTP " + formatRs(sum(reportOtps, startOfDay)));
    }

    fb.onSnapshot(fb.collection(fb.db, "smsOtpLog"), (snap) => {
        const entries = [];
        snap.forEach((d) => entries.push(Object.assign({ id: d.id }, d.data())));
        entries.sort((a, b) => Number(b.requestedAt || 0) - Number(a.requestedAt || 0));
        reportOtps = entries;
        renderSmsReport();
        if (els.otpLogStatus) els.otpLogStatus.textContent = entries.length
            ? entries.length + " OTP request" + (entries.length === 1 ? "" : "s") + " recorded." : "";
        if (els.otpLogList) els.otpLogList.innerHTML = entries.length
            ? entries.slice(0, 50).map((e) =>
                '<div class="sms-log-row"><div class="sms-log-main"><strong>OTP — ' + esc(e.studentId || "") +
                '</strong><small>' + esc(formatDateTime(e.requestedAt)) + " · " + esc(e.status || "sent") +
                " · cost " + formatRs(e.campaignCost) +
                (e.walletBalance != null ? " · wallet " + formatRs(e.walletBalance) : "") +
                (e.verifiedAt ? " · password changed " + esc(formatDateTime(e.verifiedAt)) : "") +
                "</small></div></div>").join("")
            : '<div class="sms-empty">No OTP requests logged yet.</div>';
    }, (err) => {
        console.error("OTP log load failed", err);
        if (els.otpLogStatus) {
            els.otpLogStatus.textContent = "OTP log could not be loaded — Firestore rules may need the smsOtpLog collection allowed.";
            els.otpLogStatus.classList.add("error");
        }
    });

    fb.onSnapshot(fb.collection(fb.db, "smsLog"), (snap) => {
        const entries = [];
        snap.forEach((d) => entries.push(Object.assign({ id: d.id }, d.data())));
        entries.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        reportCampaigns = entries;
        renderSmsReport();
        const lastBalance = entries.find((e) => e.walletBalance != null);
        els.walletBalance.value = lastBalance
            ? formatRs(lastBalance.walletBalance) + " (after last send, " + formatDateTime(lastBalance.createdAt) + ")"
            : "— (shown after first send)";
        els.logStatus.classList.remove("error");
        els.logStatus.textContent = entries.length
            ? entries.length + " broadcast" + (entries.length === 1 ? "" : "s") + " recorded."
            : "";
        els.logList.innerHTML = entries.length
            ? entries.slice(0, 50).map((entry) => {
                const providerSummary = smsLogProviderSummary(entry);
                return '<div class="sms-log-row"><div class="sms-log-main">' +
                "<strong>" + esc(entry.message || "") + "</strong>" +
                "<small>" + esc(audienceLabel(entry.audience || "all")) + " · " +
                (Number(entry.recipientCount) || 0) + " recipients · " +
                (Number(entry.segments) || 0) + " segment(s) · est. " + formatRs(entry.estimatedCost) +
                " · " + esc(entry.status || "recorded") + " · " + esc(formatDateTime(entry.createdAt)) +
                (entry.sentBy ? " · by " + esc(entry.sentBy) : "") + "</small>" +
                (providerSummary ? "<small>" + esc(providerSummary) + "</small>" : "") +
                "</div></div>";
            }).join("")
            : '<div class="sms-empty">No SMS sent yet.</div>';
    }, (err) => {
        console.error("SMS log load failed", err);
        const denied = err && (err.code === "permission-denied" || /permission/i.test(String(err.message || "")));
        els.logStatus.textContent = denied
            ? "Send log is blocked by Firestore rules — publish the updated rules delivered with this feature, then reload."
            : "Send log could not be loaded. Please reload the page.";
        els.logStatus.classList.add("error");
        els.logList.innerHTML = '<div class="sms-empty">No SMS sent yet.</div>';
    });

    els.template.addEventListener("change", () => {
        const tpl = SMS_TEMPLATES.find((t) => t.id === els.template.value);
        if (!tpl) return;
        els.message.value = fillSmsTemplate(tpl.text, {
            cohort: SMS_COHORT_LABELS[els.audience.value] || "your cohort"
        });
        els.composeStatus.textContent = "Template added — replace {title} with the paper / quiz / notice name before sending.";
        els.composeStatus.classList.remove("error");
        renderEstimate();
        els.message.focus();
    });

    els.audience.addEventListener("change", () => {
        els.testNumberField.hidden = els.audience.value !== "test";
        renderEstimate();
    });
    els.message.addEventListener("input", renderEstimate);

    els.clearBtn.addEventListener("click", () => {
        els.message.value = "";
        els.template.value = "";
        els.composeStatus.textContent = "";
        renderEstimate();
    });

    els.autoAlerts.addEventListener("change", async (event) => {
        const input = event.target.closest("[data-auto-alert]");
        if (!input) return;
        const key = input.getAttribute("data-auto-alert");
        const next = Object.assign({}, settings.autoAlerts, { [key]: input.checked });
        const ok = await saveSettings({ autoAlerts: next }, els.autoStatus,
            "auto-alert choices updated. Automatic sending is not wired yet — these stay OFF until that step is connected.");
        if (!ok) input.checked = !input.checked;
    });

    els.phonePrompt.addEventListener("change", async () => {
        const on = els.phonePrompt.checked;
        const ok = await saveSettings({ phonePrompt: on }, els.phonePromptStatus,
            on ? "students without a mobile number will be asked at login."
               : "login mobile-number prompt is off.");
        if (!ok) els.phonePrompt.checked = !on;
    });

    els.saveSettingsBtn.addEventListener("click", async () => {
        const rate = Number(els.rate.value);
        const senderId = els.senderId.value.trim().slice(0, 11);
        const paymentMethod = Number(els.paymentMethod.value) === 4 ? 4 : 0;
        if (!Number.isFinite(rate) || rate < 0) {
            els.settingsStatus.textContent = "Enter a valid rate per SMS (0 or more).";
            els.settingsStatus.classList.add("error");
            els.rate.focus();
            return;
        }
        els.saveSettingsBtn.disabled = true;
        await saveSettings(
            { ratePerSms: rate, senderId, paymentMethod },
            els.settingsStatus,
            "rate " + formatRs(rate) + " per SMS" +
            (senderId ? ", sender ID “" + senderId + "” (must be attached to the Dialog account)" : ", Dialog default mask") +
            ", payment by " + (paymentMethod === 4 ? "API package" : "eSMS wallet") + "."
        );
        els.saveSettingsBtn.disabled = false;
    });

    function closeConfirm() {
        els.confirmModal.hidden = true;
    }

    els.reviewBtn.addEventListener("click", () => {
        const message = els.message.value.trim();
        const { info, recipients, cost } = currentEstimate();
        els.composeStatus.classList.remove("error");
        if (!message) {
            els.composeStatus.textContent = "Write a message first, or choose a template.";
            els.composeStatus.classList.add("error");
            els.message.focus();
            return;
        }
        if (message.includes("{title}") || message.includes("{cohort}")) {
            els.composeStatus.textContent = "Replace the {title} placeholder with the actual name before sending.";
            els.composeStatus.classList.add("error");
            els.message.focus();
            return;
        }
        if (els.audience.value === "test" && !els.testNumber.value.trim()) {
            els.composeStatus.textContent = "Enter the test mobile number first.";
            els.composeStatus.classList.add("error");
            els.testNumber.focus();
            return;
        }
        els.confirmBody.innerHTML =
            "<strong>Audience:</strong> " + esc(audienceLabel(els.audience.value)) + "<br>" +
            "<strong>Recipients:</strong> " + (els.audience.value === "test"
                ? "1 test number (" + esc(els.testNumber.value.trim()) + ") — no students"
                : recipients + " active students with a mobile number") + "<br>" +
            "<strong>Message:</strong> " + esc(message) + "<br>" +
            "<strong>Length:</strong> " + info.characters + " characters · " + info.segments +
            " segment(s) per student (" + info.encoding + ")<br>" +
            "<strong>Estimated cost:</strong> " + formatRs(cost) + " at " + formatRs(settings.ratePerSms) + " per SMS";
        els.confirmStatus.classList.remove("error");
        renderBlackout();
        const gate = smsSendGate({
            apiConnected: settings.apiConnected,
            recipients,
            now: Date.now()
        });
        els.confirmSendBtn.disabled = gate.disabled;
        els.confirmSendBtn.textContent = gate.buttonText;
        els.confirmStatus.textContent = gate.statusText;
        els.confirmModal.hidden = false;
    });

    els.confirmCancelBtn.addEventListener("click", closeConfirm);
    els.confirmModal.addEventListener("click", (event) => {
        if (event.target === els.confirmModal) closeConfirm();
    });

    els.confirmSendBtn.addEventListener("click", async () => {
        // Re-check the gate at click time: the blackout may
        // have started while the confirm dialog was open.
        const gate = smsSendGate({
            apiConnected: settings.apiConnected,
            recipients: currentEstimate().recipients,
            now: Date.now()
        });
        if (sending || gate.disabled) {
            els.confirmSendBtn.disabled = gate.disabled;
            els.confirmSendBtn.textContent = gate.buttonText;
            els.confirmStatus.textContent = gate.statusText;
            renderBlackout();
            return;
        }
        sending = true;
        els.confirmSendBtn.disabled = true;
        els.confirmStatus.classList.remove("error");
        els.confirmStatus.textContent = "Sending…";
        try {
            const response = await fetch(SMS_SEND_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    adminUsername,
                    audience: els.audience.value,
                    testNumber: els.audience.value === "test" ? els.testNumber.value.trim() : undefined,
                    message: els.message.value.trim(),
                    templateId: els.template.value || null
                })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || data.ok !== true) {
                // Server maps Dialog errors (blackout, wallet,
                // mask, credentials) to a friendly message.
                throw new Error(data.message || "SMS could not be sent.");
            }
            const resultText = formatSmsSendResult(data);
            els.confirmStatus.textContent = resultText;
            els.composeStatus.textContent = resultText + " See the send log below.";
            els.composeStatus.classList.toggle("error", !!data.partial);
            setTimeout(closeConfirm, data.partial ? 4000 : 1600);
        } catch (err) {
            console.error("SMS send failed", err);
            els.confirmStatus.textContent = "⚠ " + (err.message || "SMS could not be sent. Please try again.");
            els.confirmStatus.classList.add("error");
            els.confirmSendBtn.disabled = false;
        } finally {
            sending = false;
        }
    });

    renderSettings();
    renderCoverage();
    renderBlackout();
    // Keep the blackout banner honest if the page stays
    // open across 8:00 pm / 8:00 am.
    setInterval(renderBlackout, 60000);
}

initAdminSms();
