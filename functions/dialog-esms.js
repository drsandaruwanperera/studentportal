// Dialog eSMS adapter (Adeona Technologies, eSMS API v3.2).
//
// Credentials live ONLY as Cloud Functions secrets
// (ESMS_USERNAME / ESMS_PASSWORD) and are passed in by
// functions/index.js — never hardcode them here, never log
// them, and never accept them from the Admin page or chat.
//
// Auth: POST https://esms.dialog.lk/api/v2/user/login
//   { username, password } -> { status, token, expiration }
//   Token is valid ~12h. Five wrong passwords lock the
//   account (errCode 116), so login is NEVER retried in a
//   loop: one login, and at most one fresh login + one send
//   retry when Dialog reports the token expired (100).
//
// Send: POST https://e-sms.dialog.lk/api/v2/sms with
//   Authorization: Bearer <token>. One campaign per chunk
//   of at most 1000 recipients. Dialog blocks campaigns
//   during its blackout (generally 20:00-08:00
//   Asia/Colombo, errCode 118).

import { createHash } from "node:crypto";

export const DIALOG_LOGIN_URL = "https://esms.dialog.lk/api/v2/user/login";
export const DIALOG_SEND_URL = "https://e-sms.dialog.lk/api/v2/sms";
export const DIALOG_MAX_RECIPIENTS_PER_CAMPAIGN = 1000;
export const DIALOG_BLACKOUT_MESSAGE =
    "Dialog blocks SMS between 8:00 pm and 8:00 am (Sri Lanka time). " +
    "Nothing was sent — please send after 8:00 am.";

export class DialogEsmsError extends Error {
    constructor(code, message, options = {}) {
        super(message);
        this.name = "DialogEsmsError";
        this.code = code;
        this.dialogErrCode = options.dialogErrCode == null ? null : options.dialogErrCode;
        this.httpStatus = options.httpStatus || 502;
        // Whether sms-core should write a failed smsLog entry.
        // Configuration / pre-send validation errors are not
        // logged as broadcasts; Dialog-side failures are.
        this.loggable = options.loggable !== false;
        this.campaigns = options.campaigns || [];
    }
}

const ERROR_MAP = {
    100: ["dialog_token_expired", 502,
        "Dialog rejected the login token as expired. Nothing was sent — please try again."],
    104: ["dialog_transaction_reused", 502,
        "Dialog rejected the transaction ID as already used. Nothing was sent — please try again."],
    108: ["dialog_mask_not_attached", 422,
        "Dialog says this Sender ID (mask) is not attached to the eSMS account. " +
        "Check Admin → SMS → Sender ID matches the mask Dialog approved, or clear it to use the account default mask. Nothing was sent."],
    109: ["dialog_no_valid_numbers", 422,
        "Dialog found no valid mobile numbers in this audience after removing invalid, duplicate and mask-blocked numbers. Nothing was sent."],
    114: ["dialog_wallet_balance", 402,
        "Dialog eSMS wallet balance is not enough for this broadcast. Top up the wallet at e-sms.dialog.lk, then try again. Nothing was sent."],
    115: ["dialog_invalid_credentials", 503,
        "Dialog rejected the eSMS username or password. Check the ESMS_USERNAME / ESMS_PASSWORD secrets — do not keep retrying, " +
        "five wrong passwords lock the account. Nothing was sent."],
    116: ["dialog_account_locked", 503,
        "The Dialog eSMS account is locked (too many wrong passwords). Contact Dialog / Adeona to unlock it. Nothing was sent."],
    117: ["dialog_rate_limited", 429,
        "Dialog is rate-limiting requests right now. Wait a minute and try again. Nothing was sent."],
    118: ["dialog_blackout", 503, DIALOG_BLACKOUT_MESSAGE]
};

export function mapDialogError(errCode, comment) {
    const code = Number(errCode);
    const mapped = ERROR_MAP[code];
    if (mapped) {
        return new DialogEsmsError(mapped[0], mapped[2], {
            dialogErrCode: code,
            httpStatus: mapped[1],
            // Credential/config failures are not broadcasts.
            loggable: code !== 115 && code !== 116
        });
    }
    const detail = String(comment || "").trim().slice(0, 200);
    return new DialogEsmsError(
        "dialog_error",
        "Dialog eSMS could not create the campaign" +
            (Number.isFinite(code) && code ? " (error " + code + ")" : "") +
            (detail ? ": " + detail : "") + ". Nothing was sent.",
        { dialogErrCode: Number.isFinite(code) && code ? code : null, httpStatus: 502 }
    );
}

/** +947XXXXXXXX (stored format) -> 7XXXXXXXX (Dialog format), or "". */
export function toDialogMsisdn(value) {
    const clean = String(value == null ? "" : value).replace(/[\s\-()]/g, "");
    const match = clean.match(/^(?:\+94|94|0)?(7\d{8})$/);
    return match ? match[1] : "";
}

// Random start offset so separate function instances are
// unlikely to mint the same ID in the same millisecond;
// the sequence itself guarantees uniqueness per instance.
let transactionSeq = Math.floor(Math.random() * 1000);

/**
 * Unique integer transaction_id, 1-18 digits per Dialog.
 * 13-digit epoch ms + 3-digit sequence/random suffix = 16
 * digits, which stays inside Number.MAX_SAFE_INTEGER so the
 * JSON number is exact. A Dialog 104 (already used) is
 * retried once with a fresh ID by the adapter.
 */
export function makeTransactionId(nowMs) {
    transactionSeq = (transactionSeq + 1) % 1000;
    return Math.floor(nowMs) * 1000 + transactionSeq;
}

/** Hour (0-23) in Asia/Colombo for a Date / epoch ms. */
export function colomboHour(dateOrMs) {
    const date = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Colombo",
        hour: "numeric",
        hourCycle: "h23"
    }).formatToParts(date);
    const hour = parts.find((p) => p.type === "hour");
    return hour ? Number(hour.value) % 24 : 0;
}

/** Dialog blackout: campaigns blocked 20:00-08:00 Asia/Colombo. */
export function isDialogBlackout(dateOrMs) {
    const hour = colomboHour(dateOrMs);
    return hour >= 20 || hour < 8;
}

/**
 * Dialog appends "campaignId=...&msisdn=...&status=..." to
 * push_notification_url, so it must end with "?" or "&".
 * Returns "" for anything that is not a valid https URL —
 * delivery counts then simply stay empty (see SETUP guide).
 */
export function normalizePushNotificationUrl(value) {
    const url = String(value || "").trim();
    if (!url) return "";
    let parsed;
    try {
        parsed = new URL(url);
    } catch (err) {
        return "";
    }
    if (parsed.protocol !== "https:") return "";
    if (url.endsWith("?") || url.endsWith("&")) return url;
    return url + (url.includes("?") ? "&" : "?");
}

function toCount(value) {
    if (Array.isArray(value)) return value.length;
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function toMoneyOrNull(value) {
    const n = Number(value);
    return value == null || value === "" || !Number.isFinite(n) ? null : n;
}

export function createDialogEsmsAdapter(options = {}) {
    const username = String(options.username || "").trim();
    const password = String(options.password || "");
    const fetchImpl = options.fetchImpl || globalThis.fetch;
    const now = options.now || (() => Date.now());
    const loginUrl = options.loginUrl || DIALOG_LOGIN_URL;
    const sendUrl = options.sendUrl || DIALOG_SEND_URL;
    const pushNotificationUrl = normalizePushNotificationUrl(options.pushNotificationUrl);

    // In-memory token cache: survives across warm invocations
    // of the same function instance, never persisted/logged.
    let cachedToken = "";
    let tokenExpiresAt = 0;
    let loginPromise = null;

    async function postJson(url, body, token) {
        let response;
        try {
            response = await fetchImpl(url, {
                method: "POST",
                headers: Object.assign(
                    { "Content-Type": "application/json" },
                    token ? { Authorization: "Bearer " + token } : {}
                ),
                body: JSON.stringify(body)
            });
        } catch (err) {
            // Network failure on send is ambiguous — Dialog may
            // or may not have created the campaign. Never retry
            // automatically (duplicate charge risk).
            throw new DialogEsmsError(
                "dialog_network_error",
                "Could not reach Dialog eSMS. The broadcast may not have been created — " +
                "check the Dialog portal before sending again, so students are not charged twice.",
                { httpStatus: 502 }
            );
        }
        let data = null;
        try {
            data = await response.json();
        } catch (err) {
            data = null;
        }
        if (!data || typeof data !== "object") {
            throw new DialogEsmsError(
                "dialog_error",
                "Dialog eSMS returned an unreadable response (HTTP " + response.status + "). " +
                "Check the Dialog portal before sending again.",
                { httpStatus: 502 }
            );
        }
        return data;
    }

    async function login() {
        if (!username || !password) {
            throw new DialogEsmsError(
                "sms_not_configured",
                "Dialog eSMS is not connected yet (ESMS_USERNAME / ESMS_PASSWORD secrets are not set). Nothing was sent.",
                { httpStatus: 503, loggable: false }
            );
        }
        const data = await postJson(loginUrl, { username, password }, "");
        if (data.status !== "success" || !data.token) {
            // 115 invalid credentials / 116 locked: stop here.
            // Retrying logins risks locking the account.
            cachedToken = "";
            tokenExpiresAt = 0;
            throw mapDialogError(data.errCode, data.comment);
        }
        const expirationSec = Number(data.expiration) > 0 ? Number(data.expiration) : 43200;
        cachedToken = String(data.token);
        // Refresh a minute early so a send never starts on a
        // token that expires mid-request.
        tokenExpiresAt = now() + Math.max(0, expirationSec - 60) * 1000;
        return cachedToken;
    }

    async function getToken(forceRefresh) {
        if (!forceRefresh && cachedToken && now() < tokenExpiresAt) {
            return cachedToken;
        }
        if (!loginPromise) {
            loginPromise = login().finally(() => { loginPromise = null; });
        }
        return loginPromise;
    }

    async function sendChunk({ msisdns, message, senderId, paymentMethod }) {
        let retriedAfterRelogin = false;
        let retriedAfterTransactionReuse = false;
        let forceRefresh = false;
        for (;;) {
            const token = await getToken(forceRefresh);
            forceRefresh = false;
            const transactionId = makeTransactionId(now());
            const body = {
                msisdn: msisdns.map((mobile) => ({ mobile })),
                message,
                transaction_id: transactionId,
                payment_method: paymentMethod
            };
            // Omit sourceAddress when unset so Dialog uses the
            // account's default mask.
            if (senderId) body.sourceAddress = senderId;
            if (pushNotificationUrl) body.push_notification_url = pushNotificationUrl;

            const data = await postJson(sendUrl, body, token);
            if (data.status === "success") {
                const d = data.data && typeof data.data === "object" ? data.data : {};
                const duplicatesRemoved = toCount(d.duplicatesRemoved);
                const invalidNumbers = toCount(d.invalidNumbers);
                const maskBlockedNumbers = toCount(d.mask_blocked_numbers);
                return {
                    campaignId: d.campaignId == null ? "" : String(d.campaignId),
                    transactionId: String(transactionId),
                    recipientCount: msisdns.length,
                    submittedCount: Math.max(
                        0,
                        msisdns.length - duplicatesRemoved - invalidNumbers - maskBlockedNumbers
                    ),
                    campaignCost: toMoneyOrNull(d.campaignCost),
                    walletBalance: toMoneyOrNull(d.walletBalance),
                    duplicatesRemoved,
                    invalidNumbers,
                    maskBlockedNumbers
                };
            }

            const errCode = Number(data.errCode);
            if (errCode === 100 && !retriedAfterRelogin) {
                // Token expired: exactly one fresh login + one
                // send retry. Never loop logins (lockout risk).
                retriedAfterRelogin = true;
                cachedToken = "";
                tokenExpiresAt = 0;
                forceRefresh = true;
                continue;
            }
            if (errCode === 104 && !retriedAfterTransactionReuse) {
                // Transaction ID already used: campaign was not
                // created, so one retry with a fresh ID is safe.
                retriedAfterTransactionReuse = true;
                continue;
            }
            throw mapDialogError(data.errCode, data.comment);
        }
    }

    /**
     * Send one broadcast. `to` is stored-format numbers
     * (+947XXXXXXXX); invalids/duplicates are dropped locally
     * and counted. Returns campaign totals; throws
     * DialogEsmsError when the first chunk fails. If a later
     * chunk fails, returns the campaigns that did send plus
     * `partialError` so the log/response stay honest.
     */
    async function sendBroadcast({ to, message, senderId, paymentMethod }) {
        const cleanSenderId = String(senderId || "").trim();
        if (cleanSenderId.length > 11) {
            throw new DialogEsmsError(
                "dialog_mask_too_long",
                "Sender ID is longer than 11 characters — Dialog masks are max 11. " +
                "Fix Admin → SMS → Sender ID. Nothing was sent.",
                { httpStatus: 422, loggable: false }
            );
        }
        const method = Number(paymentMethod) === 4 ? 4 : 0;

        const seen = new Set();
        const msisdns = [];
        let localInvalidCount = 0;
        let localDuplicateCount = 0;
        (Array.isArray(to) ? to : []).forEach((phone) => {
            const msisdn = toDialogMsisdn(phone);
            if (!msisdn) { localInvalidCount += 1; return; }
            if (seen.has(msisdn)) { localDuplicateCount += 1; return; }
            seen.add(msisdn);
            msisdns.push(msisdn);
        });
        if (!msisdns.length) {
            throw new DialogEsmsError(
                "dialog_no_valid_numbers",
                "No valid mobile numbers in this audience. Nothing was sent.",
                { httpStatus: 422, loggable: false }
            );
        }

        const campaigns = [];
        let partialError = null;
        for (let i = 0; i < msisdns.length; i += DIALOG_MAX_RECIPIENTS_PER_CAMPAIGN) {
            const chunk = msisdns.slice(i, i + DIALOG_MAX_RECIPIENTS_PER_CAMPAIGN);
            try {
                campaigns.push(await sendChunk({
                    msisdns: chunk,
                    message: String(message || ""),
                    senderId: cleanSenderId,
                    paymentMethod: method
                }));
            } catch (err) {
                if (!campaigns.length) throw err;
                partialError = {
                    code: err.code || "dialog_error",
                    message: err.message || "Dialog eSMS could not finish the broadcast.",
                    dialogErrCode: err.dialogErrCode == null ? null : err.dialogErrCode
                };
                break;
            }
        }

        const sum = (key) => campaigns.reduce((total, c) => total + (Number(c[key]) || 0), 0);
        const costs = campaigns.map((c) => c.campaignCost).filter((v) => v != null);
        const balances = campaigns.map((c) => c.walletBalance).filter((v) => v != null);
        return {
            provider: "dialog-esms",
            campaigns,
            campaignIds: campaigns.map((c) => c.campaignId).filter(Boolean),
            submittedCount: sum("submittedCount"),
            campaignCost: costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) * 100) / 100 : null,
            walletBalance: balances.length ? balances[balances.length - 1] : null,
            duplicatesRemoved: sum("duplicatesRemoved"),
            invalidNumbers: sum("invalidNumbers"),
            maskBlockedNumbers: sum("maskBlockedNumbers"),
            localInvalidCount,
            localDuplicateCount,
            partialError
        };
    }

    return {
        provider: "dialog-esms",
        sendBroadcast,
        // Single-recipient compatibility with the original
        // adapter shape in sms-core.js.
        async sendSms({ to, message, senderId, paymentMethod }) {
            const result = await sendBroadcast({ to: [to], message, senderId, paymentMethod });
            return {
                providerMessageId: result.campaignIds[0] || "",
                campaignCost: result.campaignCost,
                walletBalance: result.walletBalance
            };
        }
    };
}

// =====================================================
// Delivery reports (push_notification_url webhook)
// Dialog GETs: ?campaignId=<id>&msisdn=94...&status=<n>
//   1 submitted to SMSC, 2 submission failed,
//   3 delivered, 4 delivery failed.
// For success Dialog sends 1 then 3, order not guaranteed,
// so per-number status only ever moves forward.
// =====================================================

export const DELIVERY_STATUS = {
    SUBMITTED: 1,
    SUBMISSION_FAILED: 2,
    DELIVERED: 3,
    DELIVERY_FAILED: 4
};

const DELIVERY_PRIORITY = { 1: 1, 2: 2, 4: 3, 3: 4 };

export function mergeDeliveryStatus(previous, next) {
    const prev = Number(previous) || 0;
    const incoming = Number(next) || 0;
    if (!DELIVERY_PRIORITY[incoming]) return prev;
    if (!DELIVERY_PRIORITY[prev]) return incoming;
    return DELIVERY_PRIORITY[incoming] > DELIVERY_PRIORITY[prev] ? incoming : prev;
}

/** Counts of distinct numbers by their furthest status. */
export function deliveryCountsFromStatuses(statuses) {
    const counts = { submitted: 0, delivered: 0, failed: 0, total: 0 };
    (Array.isArray(statuses) ? statuses : []).forEach((status) => {
        const n = Number(status);
        if (!DELIVERY_PRIORITY[n]) return;
        counts.total += 1;
        if (n === DELIVERY_STATUS.DELIVERED) counts.delivered += 1;
        else if (n === DELIVERY_STATUS.SUBMITTED) counts.submitted += 1;
        else counts.failed += 1;
    });
    return counts;
}

/**
 * Report doc ID: hash of campaign + number, so student
 * phone numbers are never stored in the delivery reports
 * or the (admin-readable) smsLog.
 */
export function deliveryReportId(campaignId, msisdn) {
    return createHash("sha256")
        .update(String(campaignId) + ":" + String(msisdn))
        .digest("hex");
}

/**
 * Dialog sends no signature with delivery reports, so the
 * webhook URL can carry a shared key (?key=...&campaignId=).
 * When ESMS_DELIVERY_WEBHOOK_KEY is configured, reports
 * without the matching key are rejected; when it is not
 * configured, reports are accepted (delivery counts only —
 * a forged report cannot send SMS or spend wallet balance).
 */
export function isDeliveryWebhookAuthorized(query, expectedKey) {
    const key = String(expectedKey || "");
    if (!key) return true;
    return !!query && String(query.key || "") === key;
}

export function parseDeliveryQuery(query) {
    const src = query && typeof query === "object" ? query : {};
    const campaignId = String(src.campaignId == null ? "" : src.campaignId).trim();
    const msisdn = String(src.msisdn == null ? "" : src.msisdn).replace(/[\s\-()]/g, "");
    const status = Number(src.status);
    if (!campaignId || !/^\d{1,20}$/.test(campaignId)) {
        return { ok: false, message: "campaignId is required." };
    }
    if (!/^(?:\+?94|0)?7\d{8}$/.test(msisdn)) {
        return { ok: false, message: "msisdn is not a valid Sri Lanka mobile." };
    }
    if (!DELIVERY_PRIORITY[status]) {
        return { ok: false, message: "status must be 1, 2, 3 or 4." };
    }
    return { ok: true, value: { campaignId, msisdn, status } };
}

/**
 * deps.applyDeliveryReport({ campaignId, msisdn, status, reportId })
 *   -> Promise<{ matched: boolean, delivery: object|null }>
 * matched=false means the smsLog entry does not exist yet
 * (webhook raced the send); the report is still stored by
 * the caller and reconciled when the log is written.
 */
export async function handleDeliveryWebhook(query, deps) {
    const parsed = parseDeliveryQuery(query);
    if (!parsed.ok) {
        return { status: 400, json: { ok: false, error: "bad_delivery_report", message: parsed.message } };
    }
    const { campaignId, msisdn, status } = parsed.value;
    const result = await deps.applyDeliveryReport({
        campaignId,
        msisdn,
        status,
        reportId: deliveryReportId(campaignId, msisdn)
    });
    return {
        status: 200,
        json: {
            ok: true,
            campaignId,
            matched: !!(result && result.matched),
            delivery: (result && result.delivery) || null
        }
    };
}
