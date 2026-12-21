// Shared SMS helpers (sms-shared.js?v=3)
// Pure logic used by Admin SMS. No provider calls here —
// sending happens server-side through Dialog eSMS
// (functions/dialog-esms.js) once the secrets are set,
// the function is deployed and apiConnected is true.

export const SMS_PORTAL_URL = "https://drsandaruwanperera.lk/studentportal/";
export const SMS_DEFAULT_RATE = 0.43;

export const SMS_AUDIENCES = [
    { key: "all", label: "All active students" },
    { key: "grade10", label: "Grade 10" },
    { key: "grade11", label: "Grade 11" },
    { key: "al2027", label: "A/L 2027" },
    { key: "al2028", label: "A/L 2028" },
    { key: "al2029", label: "A/L 2029" },
    { key: "test", label: "Test number only" }
];

export const SMS_COHORT_LABELS = {
    grade10: "Grade 10",
    grade11: "Grade 11",
    al2027: "A/L 2027",
    al2028: "A/L 2028",
    al2029: "A/L 2029",
    other: "Other / Unassigned",
    all: "All students"
};

export const SMS_TEMPLATES = [
    {
        id: "new-paper",
        label: "New paper added",
        text: "Dr. Sandaruwan LMS: A new paper is now available for {cohort} - {title}. Open the LMS: " + SMS_PORTAL_URL
    },
    {
        id: "new-quiz",
        label: "New quiz",
        text: "Dr. Sandaruwan LMS: A new online quiz is open for {cohort} - {title}. Start it in the Exam section: " + SMS_PORTAL_URL
    },
    {
        id: "notice",
        label: "Notice",
        text: "Dr. Sandaruwan LMS notice for {cohort}: {title}. Details in the LMS: " + SMS_PORTAL_URL
    },
    {
        id: "fees-reminder",
        label: "Fees reminder",
        text: "Dr. Sandaruwan LMS: Monthly fees reminder for {cohort} - {title}. Please check the LMS: " + SMS_PORTAL_URL
    },
    {
        id: "results",
        label: "Results published",
        text: "Dr. Sandaruwan LMS: Results are published for {cohort} - {title}. See yours in the LMS: " + SMS_PORTAL_URL
    }
];

export const SMS_AUTO_ALERTS = [
    { key: "newPaper", label: "New paper published", detail: "SMS the cohort when a new paper is added to Study." },
    { key: "newQuiz", label: "New quiz published", detail: "SMS the cohort when an online quiz is published." },
    { key: "notice", label: "Notice posted", detail: "SMS the audience when an admin notice is posted." },
    { key: "feesDue", label: "Fees due reminder", detail: "SMS students whose monthly fees are still unpaid." },
    { key: "results", label: "Results published", detail: "SMS the cohort when results are published." }
];

export function defaultSmsSettings() {
    return {
        apiConnected: false,
        phonePrompt: true,
        ratePerSms: SMS_DEFAULT_RATE,
        senderId: "",
        // Dialog eSMS payment_method: 0 = wallet, 4 = package.
        paymentMethod: 0,
        autoAlerts: { newPaper: false, newQuiz: false, notice: false, feesDue: false, results: false }
    };
}

export function normalizeSmsSettings(data) {
    const base = defaultSmsSettings();
    const src = data && typeof data === "object" ? data : {};
    const rate = Number(src.ratePerSms);
    const alerts = src.autoAlerts && typeof src.autoAlerts === "object" ? src.autoAlerts : {};
    return {
        apiConnected: src.apiConnected === true,
        // Mandatory login-time mobile prompt: ON unless admin turns it off.
        phonePrompt: src.phonePrompt !== false,
        ratePerSms: Number.isFinite(rate) && rate >= 0 ? rate : base.ratePerSms,
        senderId: String(src.senderId || "").trim().slice(0, 11),
        paymentMethod: Number(src.paymentMethod) === 4 ? 4 : 0,
        autoAlerts: {
            newPaper: alerts.newPaper === true,
            newQuiz: alerts.newQuiz === true,
            notice: alerts.notice === true,
            feesDue: alerts.feesDue === true,
            results: alerts.results === true
        }
    };
}

/** Normalise a Sri Lanka mobile to +947XXXXXXXX, or "" if not plausible. */
export function normalizePhoneNumber(value) {
    const clean = String(value == null ? "" : value).replace(/[\s\-()]/g, "");
    const match = clean.match(/^(?:\+94|94|0)(7\d{8})$/);
    return match ? "+94" + match[1] : "";
}

export function isValidPhoneNumber(value) {
    return normalizePhoneNumber(value) !== "";
}

/** Phone from a student doc (phoneNumber is the canonical field). */
export function studentPhone(data) {
    if (!data || typeof data !== "object") return "";
    return normalizePhoneNumber(
        data.phoneNumber || data.phone || data.mobileNumber || data.mobile || data.whatsappNumber || ""
    );
}

// GSM 03.38 basic character set (1 septet each) + extension set (2 septets).
const GSM_BASIC = new Set(
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡" +
    "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
);
const GSM_EXT = new Set("^{}\\[~]|€\f");

export function smsSegmentInfo(message) {
    const text = String(message == null ? "" : message);
    if (!text) return { encoding: "GSM", characters: 0, units: 0, segments: 0, perSegment: 160 };
    let units = 0;
    let gsm = true;
    for (const ch of text) {
        if (GSM_BASIC.has(ch)) units += 1;
        else if (GSM_EXT.has(ch)) units += 2;
        else { gsm = false; break; }
    }
    if (gsm) {
        return {
            encoding: "GSM",
            characters: Array.from(text).length,
            units,
            segments: units <= 160 ? 1 : Math.ceil(units / 153),
            perSegment: units <= 160 ? 160 : 153
        };
    }
    const utf16Units = text.length;
    return {
        encoding: "Unicode",
        characters: Array.from(text).length,
        units: utf16Units,
        segments: utf16Units <= 70 ? 1 : Math.ceil(utf16Units / 67),
        perSegment: utf16Units <= 70 ? 70 : 67
    };
}

export function estimateSmsCost(recipients, segments, ratePerSms) {
    const count = Math.max(0, Math.floor(Number(recipients) || 0));
    const parts = Math.max(0, Math.floor(Number(segments) || 0));
    const rate = Number(ratePerSms);
    const safeRate = Number.isFinite(rate) && rate >= 0 ? rate : SMS_DEFAULT_RATE;
    return Math.round(count * parts * safeRate * 100) / 100;
}

export function fillSmsTemplate(text, values) {
    const src = values && typeof values === "object" ? values : {};
    return String(text || "")
        .replace(/\{cohort\}/g, src.cohort == null ? "{cohort}" : String(src.cohort))
        .replace(/\{title\}/g, src.title == null ? "{title}" : String(src.title));
}

/**
 * Coverage + audience counts from student rows.
 * rows: [{ id, data, cohortKey }] — archived rows are excluded from
 * every active count and can never be recipients.
 */
export function smsAudienceStats(rows) {
    const cohorts = ["grade10", "grade11", "al2027", "al2028", "al2029", "other"];
    const byCohort = {};
    cohorts.forEach((key) => { byCohort[key] = { active: 0, withPhone: 0, withoutPhone: 0 }; });
    let active = 0;
    let withPhone = 0;
    (Array.isArray(rows) ? rows : []).forEach((row) => {
        if (!row || (row.data && row.data.archived === true)) return;
        const key = cohorts.includes(row.cohortKey) ? row.cohortKey : "other";
        const hasPhone = studentPhone(row.data) !== "";
        byCohort[key].active += 1;
        byCohort[key][hasPhone ? "withPhone" : "withoutPhone"] += 1;
        active += 1;
        if (hasPhone) withPhone += 1;
    });
    return { byCohort, active, withPhone, withoutPhone: active - withPhone };
}

export function smsRecipientCount(stats, audience) {
    if (!stats) return 0;
    if (audience === "all") return stats.withPhone || 0;
    const row = stats.byCohort && stats.byCohort[audience];
    return row ? row.withPhone : 0;
}

// =====================================================
// Dialog eSMS blackout + send gate (Admin UI)
// Dialog blocks campaigns 20:00-08:00 Asia/Colombo
// (errCode 118). Send is BLOCKED in the Admin page during
// the blackout rather than attempted: Dialog guarantees
// rejection in that window and there is no send queue, so
// attempting would only create a confusing failed log.
// The server refuses in the same window and still maps
// Dialog's own 118 if its policy window ever differs.
// =====================================================

export const SMS_BLACKOUT_TEXT =
    "Dialog blocks SMS between 8:00 pm and 8:00 am (Sri Lanka time). " +
    "Sending is disabled until 8:00 am — you can still prepare the message now.";

/** Hour (0-23) in Asia/Colombo for a Date / epoch ms. */
export function colomboHour(dateOrMs) {
    const date = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Colombo",
        hour: "numeric",
        hourCycle: "h23"
    }).formatToParts(date);
    const hour = parts.find((part) => part.type === "hour");
    return hour ? Number(hour.value) % 24 : 0;
}

export function isDialogBlackout(dateOrMs) {
    const hour = colomboHour(dateOrMs == null ? Date.now() : dateOrMs);
    return hour >= 20 || hour < 8;
}

/**
 * One decision for the confirm dialog's Send button.
 * Order matters: not-connected first (ships dark), then
 * blackout, then empty audience.
 */
export function smsSendGate({ apiConnected, recipients, now } = {}) {
    const blackout = isDialogBlackout(now == null ? Date.now() : now);
    if (apiConnected !== true) {
        return {
            blackout,
            disabled: true,
            buttonText: "Send SMS (API not connected)",
            statusText: "Sending is disabled until Dialog eSMS is connected on the server " +
                "and the API status shows Connected. Nothing will be sent now."
        };
    }
    if (blackout) {
        return {
            blackout,
            disabled: true,
            buttonText: "Send SMS (Dialog blackout until 8:00 am)",
            statusText: SMS_BLACKOUT_TEXT
        };
    }
    if (!recipients) {
        return {
            blackout,
            disabled: true,
            buttonText: "Send SMS",
            statusText: "No recipient in this audience has a mobile number yet."
        };
    }
    return {
        blackout,
        disabled: false,
        buttonText: "Send to " + recipients + " students",
        statusText: "This will charge your Dialog eSMS wallet. Check the message and cost before sending."
    };
}

function formatRsShared(value) {
    return "Rs. " + Number(value || 0).toLocaleString("en-LK", {
        minimumFractionDigits: 2, maximumFractionDigits: 2
    });
}

/** Success line after a send: actual Dialog cost + wallet. */
export function formatSmsSendResult(data) {
    const src = data && typeof data === "object" ? data : {};
    let text = "✓ Sent to " + (Number(src.sentCount) || 0) + " students";
    if (src.campaignCost != null) {
        text += " · Dialog campaign cost " + formatRsShared(src.campaignCost);
    }
    if (src.walletBalance != null) {
        text += " · wallet balance " + formatRsShared(src.walletBalance);
    }
    const removed = [];
    if (Number(src.invalidNumbers)) removed.push(src.invalidNumbers + " invalid");
    if (Number(src.maskBlockedNumbers)) removed.push(src.maskBlockedNumbers + " mask-blocked");
    if (Number(src.duplicatesRemoved)) removed.push(src.duplicatesRemoved + " duplicates removed");
    if (removed.length) text += " · " + removed.join(", ");
    text += ".";
    if (src.partial && src.providerError && src.providerError.message) {
        text += " ⚠ Partial send: " + src.providerError.message;
    }
    return text;
}

/** Extra send-log line: campaign cost/wallet/delivery/error. */
export function smsLogProviderSummary(entry) {
    const src = entry && typeof entry === "object" ? entry : {};
    const parts = [];
    if (src.campaignCost != null) parts.push("Dialog cost " + formatRsShared(src.campaignCost));
    if (src.walletBalance != null) parts.push("wallet " + formatRsShared(src.walletBalance));
    if (Number(src.invalidNumbers)) parts.push(src.invalidNumbers + " invalid");
    if (Number(src.maskBlockedNumbers)) parts.push(src.maskBlockedNumbers + " mask-blocked");
    if (Number(src.duplicatesRemoved)) parts.push(src.duplicatesRemoved + " duplicates removed");
    const delivery = src.delivery && typeof src.delivery === "object" ? src.delivery : null;
    if (delivery && Number(delivery.total)) {
        parts.push("delivered " + (Number(delivery.delivered) || 0) +
            " · submitted " + (Number(delivery.submitted) || 0) +
            " · failed " + (Number(delivery.failed) || 0));
    }
    if (src.providerError && src.providerError.message) {
        parts.push("⚠ " + src.providerError.message);
    }
    return parts.join(" · ");
}
