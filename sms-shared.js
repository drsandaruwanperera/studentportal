// Shared SMS helpers (sms-shared.js?v=2)
// Pure logic used by Admin SMS. No provider calls here — sending
// happens server-side later, once the provider API is connected.

export const SMS_PORTAL_URL = "https://drsandaruwanperera.lk/studentportal/";
export const SMS_DEFAULT_RATE = 0.43;

export const SMS_AUDIENCES = [
    { key: "all", label: "All active students" },
    { key: "grade10", label: "Grade 10" },
    { key: "grade11", label: "Grade 11" },
    { key: "al2027", label: "A/L 2027" },
    { key: "al2028", label: "A/L 2028" },
    { key: "al2029", label: "A/L 2029" }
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
