// SMS broadcast core (pure logic, unit-testable).
//
// The provider API is NOT connected yet. Sending goes through a
// provider adapter:
//
//   adapter.sendSms({ to, message, senderId })
//     -> Promise<{ providerMessageId?: string }>
//
// Until an adapter is supplied (provider API details + SMS_API_KEY
// secret), every send returns 503 sms_not_configured and nothing
// is sent or logged as sent. The API key must live only as a
// Cloud Functions secret — never in this repo or the website.

export const SMS_AUDIENCE_KEYS = ["all", "grade10", "grade11", "al2027", "al2028", "al2029"];
export const SMS_MAX_MESSAGE_CHARS = 1000;

const GSM_BASIC = new Set(
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡" +
    "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
);
const GSM_EXT = new Set("^{}\\[~]|€\f");

export function smsSegments(message) {
    const text = String(message == null ? "" : message);
    if (!text) return 0;
    let units = 0;
    for (const ch of text) {
        if (GSM_BASIC.has(ch)) units += 1;
        else if (GSM_EXT.has(ch)) units += 2;
        else {
            return text.length <= 70 ? 1 : Math.ceil(text.length / 67);
        }
    }
    return units <= 160 ? 1 : Math.ceil(units / 153);
}

export function normalizePhoneNumber(value) {
    const clean = String(value == null ? "" : value).replace(/[\s\-()]/g, "");
    const match = clean.match(/^(?:\+94|94|0)(7\d{8})$/);
    return match ? "+94" + match[1] : "";
}

export function validateSmsRequest(body) {
    const src = body && typeof body === "object" ? body : {};
    const adminUsername = String(src.adminUsername || "").trim();
    const audience = String(src.audience || "").trim();
    const message = String(src.message || "").trim();
    const templateId = src.templateId == null ? null : String(src.templateId).slice(0, 60);

    if (!adminUsername) {
        return { ok: false, status: 400, error: "admin_required", message: "Admin username is required." };
    }
    if (!SMS_AUDIENCE_KEYS.includes(audience)) {
        return { ok: false, status: 400, error: "bad_audience", message: "Choose a valid audience." };
    }
    if (!message) {
        return { ok: false, status: 400, error: "empty_message", message: "Write a message first." };
    }
    if (message.length > SMS_MAX_MESSAGE_CHARS) {
        return { ok: false, status: 400, error: "message_too_long", message: "Message is too long." };
    }
    if (message.includes("{title}") || message.includes("{cohort}")) {
        return { ok: false, status: 400, error: "placeholder_left", message: "Replace the template placeholders before sending." };
    }
    return { ok: true, value: { adminUsername, audience, message, templateId } };
}

/**
 * Recipients are resolved server-side from student rows — the
 * client never supplies phone numbers. Archived students and
 * students without a valid mobile are always excluded, and
 * duplicate numbers receive one SMS.
 * rows: [{ id, data, cohortKey }]
 */
export function resolveSmsRecipients(rows, audience) {
    const seen = new Set();
    const recipients = [];
    (Array.isArray(rows) ? rows : []).forEach((row) => {
        if (!row || !row.data || row.data.archived === true) return;
        if (audience !== "all" && row.cohortKey !== audience) return;
        const phone = normalizePhoneNumber(
            row.data.phoneNumber || row.data.phone || row.data.mobileNumber || row.data.mobile || ""
        );
        if (!phone || seen.has(phone)) return;
        seen.add(phone);
        recipients.push({ studentId: row.id, phone });
    });
    return recipients;
}

export function buildSmsLogEntry({ request, recipientCount, segments, ratePerSms, status, sentCount, failedCount, now }) {
    const rate = Number(ratePerSms);
    const safeRate = Number.isFinite(rate) && rate >= 0 ? rate : 0.43;
    return {
        audience: request.audience,
        message: request.message,
        templateId: request.templateId || null,
        recipientCount,
        segments,
        ratePerSms: safeRate,
        estimatedCost: Math.round(recipientCount * segments * safeRate * 100) / 100,
        sentCount: sentCount || 0,
        failedCount: failedCount || 0,
        status,
        sentBy: request.adminUsername,
        createdAt: now
    };
}

/**
 * deps:
 *   getSetting() -> appSettings/sms data or null
 *   listStudentRows() -> [{ id, data, cohortKey }]
 *   writeLog(entry) -> Promise<void>
 *   adapter -> { sendSms } or null when provider not connected
 *   now() -> ms
 */
export async function handleSmsSendRequest(body, deps) {
    const validation = validateSmsRequest(body);
    if (!validation.ok) {
        return { status: validation.status, json: { ok: false, error: validation.error, message: validation.message } };
    }
    const request = validation.value;
    const setting = (await deps.getSetting()) || {};

    if (setting.apiConnected !== true || !deps.adapter || typeof deps.adapter.sendSms !== "function") {
        return {
            status: 503,
            json: {
                ok: false,
                error: "sms_not_configured",
                message: "SMS API is not connected yet. Nothing was sent."
            }
        };
    }

    const rows = await deps.listStudentRows();
    const recipients = resolveSmsRecipients(rows, request.audience);
    const segments = smsSegments(request.message);
    if (!recipients.length) {
        return {
            status: 422,
            json: { ok: false, error: "no_recipients", message: "No active student in this audience has a mobile number." }
        };
    }

    let sentCount = 0;
    let failedCount = 0;
    for (const recipient of recipients) {
        try {
            await deps.adapter.sendSms({
                to: recipient.phone,
                message: request.message,
                senderId: String(setting.senderId || "").trim()
            });
            sentCount += 1;
        } catch (err) {
            failedCount += 1;
        }
    }

    const entry = buildSmsLogEntry({
        request,
        recipientCount: recipients.length,
        segments,
        ratePerSms: setting.ratePerSms,
        status: failedCount === 0 ? "sent" : sentCount === 0 ? "failed" : "partial",
        sentCount,
        failedCount,
        now: deps.now()
    });
    await deps.writeLog(entry);

    return {
        status: 200,
        json: {
            ok: sentCount > 0,
            recipientCount: recipients.length,
            sentCount,
            failedCount,
            segments,
            estimatedCost: entry.estimatedCost
        }
    };
}
// Cohort keys mirror student-cohort.js (login routing). Duplicated
// here because Cloud Functions deploy only the functions/ folder.
const AL_2028_NUMERIC_STUDENT_IDS = new Set("11074 11094 12705 13959 14069 14319 14334 14368 14369 14421 14723 14800 15189 15483 15508 15585 15690 15854 15960 16365 16889 16890 16891 16892 16895 16896 16898 16899 16900 16902 16903 16906 16907 16908 16909 16910 16913 16914 16915 16920 16923 16924 16941 16947 16966 16967 16975 16978 16979 16980 16986 16987 16988 16991 16995 17038 17039 17052 17054 17064 17071 17080 17093 17125 17172 17187 17188 17190 17191 17197 17205 17206 17207 17208 17209 17210 17212 17213 17218 17220 17225 17226 17240 17241 17242 17243 17244 17246 17247 17249 17254 17256 17269 17279 17280 17287 17288 17296 17306 17307 17317 17326 17327 17364 17366 17368 17386 17387 17427 17450".split(/\s+/));
const AL_LEGACY_NUMERIC_STUDENT_IDS = new Set("5118 9928 10008 10077 10093 12596 12651 12704 12705 12721 12758 13272 13821 14042 14043 14230 15130 15290 15324 15831 15995 16008 16010 16012 16013 16014 16016 16021 16022 16025 16030 16031 16044 16045 16046 16048 16049 16050 16052 16054 16059 16067 16068 16074 16081 16084 16106 16118 16124 16147 16157 16251 16294 16299 16335 16341 16343 16354 16356 16365 16370 16373 16375 16389 16390 16398 16399 16400 16418 16464 16501 16505 16529 16584 16585 16586 16737 16867 16938 16954 17065 17284 17415 17416".split(/\s+/));

export function cohortKeyForStudent(studentId, data = {}) {
    const id = String(studentId || "").trim().replace(/\s+/g, "").toUpperCase();
    if (AL_2028_NUMERIC_STUDENT_IDS.has(id)) return "al2028";
    if (/^\d{5}$/.test(id)) {
        const number = Number(id);
        if (number >= 26000 && number <= 26999) return "grade11";
        if (number >= 27000 && number <= 27999) return "grade10";
    }
    if (/^A27\d{3}$/.test(id) || /^27C\d{5}$/.test(id)) return "al2027";
    if (/^A28\d{3}$/.test(id) || /^28[CN]\d{5}$/.test(id)) return "al2028";
    if (/^A29\d{3}$/.test(id) || /^29[CN]\d{5}$/.test(id)) return "al2029";
    if (AL_LEGACY_NUMERIC_STUDENT_IDS.has(id)) return "al2027";
    if (/^\d{5}$/.test(id)) return "al2027";
    const values = [data.studentType, data.studentCategory, data.category, data.grade, data.studentGrade]
        .map((v) => String(v == null ? "" : v).trim().toLowerCase().replace(/[\s_-]+/g, ""))
        .filter(Boolean);
    for (const value of values) {
        if (value === "grade10" || value === "10" || value.includes("grade10")) return "grade10";
        if (value === "grade11" || value === "11" || value.includes("grade11")) return "grade11";
        if (value === "al" || value === "alevel" || value === "advanced" ||
            value === "advancedlevel" || value.includes("advancedlevel")) {
            const year = Number(data.alYear);
            return [2027, 2028, 2029].includes(year) ? "al" + year : "other";
        }
    }
    return "other";
}
