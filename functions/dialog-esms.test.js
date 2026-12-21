// Dialog eSMS adapter + sms-core + Admin gate tests.
// All Dialog responses are mocked — no real credentials,
// no real sends. Run: node --test dialog-esms.test.js

import test from "node:test";
import assert from "node:assert/strict";
import {
    createDialogEsmsAdapter,
    toDialogMsisdn,
    makeTransactionId,
    isDialogBlackout,
    normalizePushNotificationUrl,
    mapDialogError,
    mergeDeliveryStatus,
    deliveryCountsFromStatuses,
    deliveryReportId,
    parseDeliveryQuery,
    isDeliveryWebhookAuthorized,
    handleDeliveryWebhook
} from "./dialog-esms.js";
import { handleSmsSendRequest, buildSmsLogEntry } from "./sms-core.js";
import {
    isDialogBlackout as uiIsDialogBlackout,
    smsSendGate,
    normalizeSmsSettings,
    formatSmsSendResult,
    smsLogProviderSummary
} from "../sms-shared.js";

// 2026-12-21 11:30 Asia/Colombo (daytime, outside blackout)
const DAYTIME_MS = Date.UTC(2026, 11, 21, 6, 0, 0);
// 2026-12-21 21:30 Asia/Colombo (inside blackout)
const BLACKOUT_MS = Date.UTC(2026, 11, 21, 16, 0, 0);

function jsonResponse(body, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        async json() { return body; },
        async text() { return JSON.stringify(body); }
    };
}

function loginOk(token = "tok-1", expiration = 43200) {
    return jsonResponse({
        status: "success", comment: "You have logged in",
        token, expiration, refreshToken: "ref", errCode: ""
    });
}

function sendOk(data = {}) {
    return jsonResponse({
        status: "success",
        comment: "Campaign Created",
        data: Object.assign({
            campaignId: 12345,
            campaignCost: 348,
            walletBalance: 4652,
            duplicatesRemoved: 0,
            invalidNumbers: 0,
            mask_blocked_numbers: 0
        }, data),
        errCode: ""
    });
}

function failed(errCode, comment = "failed") {
    return jsonResponse({ status: "failed", comment, data: "", errCode: String(errCode) });
}

// Mock fetch serving a queue of responses, recording calls.
function mockFetch(queue) {
    const calls = [];
    const fetchImpl = async (url, options) => {
        calls.push({
            url,
            method: options.method,
            headers: options.headers,
            body: JSON.parse(options.body)
        });
        if (!queue.length) throw new Error("mock fetch queue empty: " + url);
        const next = queue.shift();
        if (next instanceof Error) throw next;
        return next;
    };
    return { fetchImpl, calls };
}

function makeAdapter(queue, extra = {}) {
    const mock = mockFetch(queue);
    let clock = DAYTIME_MS;
    const adapter = createDialogEsmsAdapter(Object.assign({
        username: "test-user",
        password: "test-pass",
        fetchImpl: mock.fetchImpl,
        now: () => clock,
        random: () => 0.5
    }, extra));
    return { adapter, calls: mock.calls, setClock: (ms) => { clock = ms; } };
}

const PHONES = ["+94771234567", "+94777654321"];

test("msisdn conversion: stored formats to Dialog 7XXXXXXXX, invalids dropped", () => {
    assert.equal(toDialogMsisdn("+94771234567"), "771234567");
    assert.equal(toDialogMsisdn("94771234567"), "771234567");
    assert.equal(toDialogMsisdn("0771234567"), "771234567");
    assert.equal(toDialogMsisdn("771234567"), "771234567");
    assert.equal(toDialogMsisdn("+94 77 123 4567"), "771234567");
    assert.equal(toDialogMsisdn("+94112345678"), "");
    assert.equal(toDialogMsisdn("077123"), "");
    assert.equal(toDialogMsisdn(""), "");
    assert.equal(toDialogMsisdn(null), "");
    assert.equal(toDialogMsisdn("+447911123456"), "");
});

test("transaction_id: 16-digit safe integer, unique across calls", () => {
    const ids = new Set();
    for (let i = 0; i < 1000; i++) {
        const id = makeTransactionId(DAYTIME_MS, Math.random());
        assert.equal(Number.isSafeInteger(id), true);
        assert.match(String(id), /^\d{16}$/);
        ids.add(id);
    }
    assert.equal(ids.size, 1000);
});

test("login + send success: request shape and response mapping", async () => {
    const { adapter, calls } = makeAdapter([loginOk(), sendOk()], {
        pushNotificationUrl: "https://example.com/smsDeliveryWebhook"
    });
    const result = await adapter.sendBroadcast({
        to: PHONES, message: "Hello", senderId: "Dr S Perera", paymentMethod: 0
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://esms.dialog.lk/api/v2/user/login");
    assert.deepEqual(calls[0].body, { username: "test-user", password: "test-pass" });
    assert.equal(calls[1].url, "https://e-sms.dialog.lk/api/v2/sms");
    assert.equal(calls[1].headers.Authorization, "Bearer tok-1");
    assert.deepEqual(calls[1].body.msisdn, [{ mobile: "771234567" }, { mobile: "777654321" }]);
    assert.equal(calls[1].body.sourceAddress, "Dr S Perera");
    assert.equal(calls[1].body.payment_method, 0);
    assert.match(String(calls[1].body.transaction_id), /^\d{16}$/);
    assert.equal(
        calls[1].body.push_notification_url,
        "https://example.com/smsDeliveryWebhook?"
    );
    assert.deepEqual(result.campaignIds, ["12345"]);
    assert.equal(result.campaignCost, 348);
    assert.equal(result.walletBalance, 4652);
    assert.equal(result.submittedCount, 2);
    assert.equal(result.partialError, null);
});

test("sender omitted when unset (account default mask), payment defaults to wallet", async () => {
    const { adapter, calls } = makeAdapter([loginOk(), sendOk()]);
    await adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "  " });
    assert.equal("sourceAddress" in calls[1].body, false);
    assert.equal("push_notification_url" in calls[1].body, false);
    assert.equal(calls[1].body.payment_method, 0);
});

test("payment_method 4 passed through from settings", async () => {
    const { adapter, calls } = makeAdapter([loginOk(), sendOk()]);
    await adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "", paymentMethod: 4 });
    assert.equal(calls[1].body.payment_method, 4);
});

test("sender ID over 11 chars rejected before any login attempt", async () => {
    const { adapter, calls } = makeAdapter([]);
    await assert.rejects(
        adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "Dr Sandaruwan" }),
        (err) => err.code === "dialog_mask_too_long" && err.loggable === false
    );
    assert.equal(calls.length, 0);
});

test("missing credentials fail closed with zero network calls", async () => {
    const mock = mockFetch([]);
    const adapter = createDialogEsmsAdapter({
        username: "", password: "", fetchImpl: mock.fetchImpl, now: () => DAYTIME_MS
    });
    await assert.rejects(
        adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "" }),
        (err) => err.code === "sms_not_configured" && err.httpStatus === 503
    );
    assert.equal(mock.calls.length, 0);
});

test("login 115 invalid credentials: stops immediately, no retry", async () => {
    const { adapter, calls } = makeAdapter([failed(115, "Username or password invalid")]);
    await assert.rejects(
        adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "" }),
        (err) => err.code === "dialog_invalid_credentials" &&
            err.dialogErrCode === 115 && /five wrong passwords/i.test(err.message)
    );
    assert.equal(calls.length, 1);
});

test("login 116 account locked: stops immediately, no retry", async () => {
    const { adapter, calls } = makeAdapter([failed(116, "Account locked")]);
    await assert.rejects(
        adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "" }),
        (err) => err.code === "dialog_account_locked" && err.dialogErrCode === 116
    );
    assert.equal(calls.length, 1);
});

test("token cached across broadcasts; re-login after expiry", async () => {
    const { adapter, calls, setClock } = makeAdapter(
        [loginOk("tok-1", 3600), sendOk(), sendOk(), loginOk("tok-2", 3600), sendOk()]
    );
    await adapter.sendBroadcast({ to: PHONES, message: "one", senderId: "" });
    await adapter.sendBroadcast({ to: PHONES, message: "two", senderId: "" });
    const logins = () => calls.filter((c) => c.url.includes("/user/login")).length;
    assert.equal(logins(), 1);
    setClock(DAYTIME_MS + 3600 * 1000);
    await adapter.sendBroadcast({ to: PHONES, message: "three", senderId: "" });
    assert.equal(logins(), 2);
    assert.equal(calls[calls.length - 1].headers.Authorization, "Bearer tok-2");
});

test("send 100 token expired: exactly one re-login and one retry", async () => {
    const { adapter, calls } = makeAdapter(
        [loginOk("tok-1"), failed(100), loginOk("tok-2"), sendOk()]
    );
    const result = await adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "" });
    assert.equal(result.submittedCount, 2);
    assert.equal(calls.filter((c) => c.url.includes("/user/login")).length, 2);
    assert.equal(calls.filter((c) => c.url.endsWith("/api/v2/sms")).length, 2);
    assert.equal(calls[3].headers.Authorization, "Bearer tok-2");
});

test("send 100 twice: no login loop", async () => {
    const { adapter, calls } = makeAdapter(
        [loginOk("tok-1"), failed(100), loginOk("tok-2"), failed(100)]
    );
    await assert.rejects(
        adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "" }),
        (err) => err.code === "dialog_token_expired"
    );
    assert.equal(calls.length, 4);
});

test("104 transaction reused: one retry with a fresh transaction_id", async () => {
    const { adapter, calls } = makeAdapter([loginOk(), failed(104), sendOk()]);
    const result = await adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "" });
    assert.equal(result.submittedCount, 2);
    assert.notEqual(calls[1].body.transaction_id, calls[2].body.transaction_id);
});

test("error mapping: blackout 118 / wallet 114 / mask 108 / no numbers 109 / rate 117", async () => {
    const cases = [
        [118, "dialog_blackout", /8:00 pm and 8:00 am/],
        [114, "dialog_wallet_balance", /wallet balance is not enough/i],
        [108, "dialog_mask_not_attached", /not attached to the eSMS account/i],
        [109, "dialog_no_valid_numbers", /no valid mobile numbers/i],
        [117, "dialog_rate_limited", /rate-limiting/i]
    ];
    for (const [errCode, code, pattern] of cases) {
        const { adapter } = makeAdapter([loginOk(), failed(errCode)]);
        await assert.rejects(
            adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "Dr S Perera" }),
            (err) => err.code === code && err.dialogErrCode === errCode && pattern.test(err.message),
            "errCode " + errCode
        );
        assert.equal(mapDialogError(errCode).code, code);
    }
});

test("duplicates / invalid / mask-blocked mapped into result and submitted count", async () => {
    const phones = ["+94770000001", "+94770000002", "+94770000003", "+94770000004", "+94770000005"];
    const { adapter } = makeAdapter([loginOk(), sendOk({
        duplicatesRemoved: 1, invalidNumbers: 1, mask_blocked_numbers: 1
    })]);
    const result = await adapter.sendBroadcast({ to: phones, message: "Hi", senderId: "" });
    assert.equal(result.duplicatesRemoved, 1);
    assert.equal(result.invalidNumbers, 1);
    assert.equal(result.maskBlockedNumbers, 1);
    assert.equal(result.submittedCount, 2);
});

test("local invalid and duplicate numbers excluded before sending", async () => {
    const { adapter, calls } = makeAdapter([loginOk(), sendOk()]);
    const result = await adapter.sendBroadcast({
        to: ["+94771234567", "0771234567", "not-a-number", "+94112345678"],
        message: "Hi", senderId: ""
    });
    assert.deepEqual(calls[1].body.msisdn, [{ mobile: "771234567" }]);
    assert.equal(result.localInvalidCount, 2);
    assert.equal(result.localDuplicateCount, 1);
});

test("chunking: 2500 recipients become 3 campaigns of 1000/1000/500", async () => {
    const phones = Array.from({ length: 2500 }, (_, i) =>
        "+9477" + String(1000000 + i));
    const { adapter, calls } = makeAdapter([
        loginOk(),
        sendOk({ campaignId: 1, campaignCost: 430, walletBalance: 4570 }),
        sendOk({ campaignId: 2, campaignCost: 430, walletBalance: 4140 }),
        sendOk({ campaignId: 3, campaignCost: 215, walletBalance: 3925 })
    ]);
    const result = await adapter.sendBroadcast({ to: phones, message: "Hi", senderId: "" });
    const sends = calls.filter((c) => c.url.endsWith("/api/v2/sms"));
    assert.deepEqual(sends.map((c) => c.body.msisdn.length), [1000, 1000, 500]);
    assert.deepEqual(result.campaignIds, ["1", "2", "3"]);
    assert.equal(result.campaignCost, 1075);
    assert.equal(result.walletBalance, 3925);
    assert.equal(result.submittedCount, 2500);
    const txIds = sends.map((c) => c.body.transaction_id);
    assert.equal(new Set(txIds).size, 3);
});

test("later chunk failure returns partial result instead of throwing", async () => {
    const phones = Array.from({ length: 1500 }, (_, i) =>
        "+9477" + String(1000000 + i));
    const { adapter } = makeAdapter([loginOk(), sendOk({ campaignId: 9 }), failed(114)]);
    const result = await adapter.sendBroadcast({ to: phones, message: "Hi", senderId: "" });
    assert.deepEqual(result.campaignIds, ["9"]);
    assert.equal(result.submittedCount, 1000);
    assert.equal(result.partialError.code, "dialog_wallet_balance");
});

test("network failure on send is not retried (duplicate-charge risk)", async () => {
    const { adapter, calls } = makeAdapter([loginOk(), new Error("socket hang up")]);
    await assert.rejects(
        adapter.sendBroadcast({ to: PHONES, message: "Hi", senderId: "" }),
        (err) => err.code === "dialog_network_error" && /check the Dialog portal/i.test(err.message)
    );
    assert.equal(calls.length, 2);
});

test("blackout window in Asia/Colombo (server + UI helpers agree)", () => {
    const cases = [
        [Date.UTC(2026, 11, 21, 14, 29), false], // 19:59 Colombo
        [Date.UTC(2026, 11, 21, 14, 30), true],  // 20:00 Colombo
        [Date.UTC(2026, 11, 21, 16, 0), true],   // 21:30 Colombo
        [Date.UTC(2026, 11, 21, 1, 0), true],    // 06:30 Colombo
        [Date.UTC(2026, 11, 21, 2, 29), true],   // 07:59 Colombo
        [Date.UTC(2026, 11, 21, 2, 30), false],  // 08:00 Colombo
        [DAYTIME_MS, false]
    ];
    for (const [ms, expected] of cases) {
        assert.equal(isDialogBlackout(ms), expected, new Date(ms).toISOString());
        assert.equal(uiIsDialogBlackout(ms), expected, new Date(ms).toISOString());
    }
});

test("push_notification_url normalization", () => {
    assert.equal(normalizePushNotificationUrl(""), "");
    assert.equal(normalizePushNotificationUrl("https://x.example/hook"),
        "https://x.example/hook?");
    assert.equal(normalizePushNotificationUrl("https://x.example/hook?"),
        "https://x.example/hook?");
    assert.equal(normalizePushNotificationUrl("https://x.example/hook?a=1"),
        "https://x.example/hook?a=1&");
    assert.equal(normalizePushNotificationUrl("http://x.example/hook"), "");
    assert.equal(normalizePushNotificationUrl("not a url"), "");
});

test("delivery status merge is forward-only and counts distinct numbers", () => {
    assert.equal(mergeDeliveryStatus(1, 3), 3);
    assert.equal(mergeDeliveryStatus(3, 1), 3);
    assert.equal(mergeDeliveryStatus(3, 4), 3);
    assert.equal(mergeDeliveryStatus(2, 3), 3);
    assert.equal(mergeDeliveryStatus(0, 1), 1);
    assert.equal(mergeDeliveryStatus(1, 99), 1);
    assert.deepEqual(
        deliveryCountsFromStatuses([1, 3, 3, 2, 4, 99]),
        { submitted: 1, delivered: 2, failed: 2, total: 5 }
    );
});

test("delivery report id is a stable hash without the phone number", () => {
    const id = deliveryReportId("12345", "94771234567");
    assert.match(id, /^[0-9a-f]{64}$/);
    assert.equal(id.includes("94771234567"), false);
    assert.equal(id, deliveryReportId("12345", "94771234567"));
    assert.notEqual(id, deliveryReportId("12346", "94771234567"));
});

test("delivery webhook handler validates and forwards", async () => {
    const seen = [];
    const deps = {
        async applyDeliveryReport(report) {
            seen.push(report);
            return { matched: true, delivery: { submitted: 0, delivered: 1, failed: 0, total: 1 } };
        }
    };
    const ok = await handleDeliveryWebhook(
        { campaignId: "12345", msisdn: "94771234567", status: "3" }, deps);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.matched, true);
    assert.equal(seen[0].status, 3);
    assert.equal(seen[0].reportId, deliveryReportId("12345", "94771234567"));

    for (const bad of [
        { msisdn: "94771234567", status: "3" },
        { campaignId: "12345", msisdn: "123", status: "3" },
        { campaignId: "12345", msisdn: "94771234567", status: "9" }
    ]) {
        const res = await handleDeliveryWebhook(bad, deps);
        assert.equal(res.status, 400);
    }
    assert.equal(parseDeliveryQuery({ campaignId: "1", msisdn: "0771234567", status: 1 }).ok, true);
});

test("delivery webhook shared key: enforced only when configured", () => {
    assert.equal(isDeliveryWebhookAuthorized({}, ""), true);
    assert.equal(isDeliveryWebhookAuthorized({ key: "abc" }, "abc"), true);
    assert.equal(isDeliveryWebhookAuthorized({ key: "wrong" }, "abc"), false);
    assert.equal(isDeliveryWebhookAuthorized({}, "abc"), false);
});

// ---------- sms-core integration ----------

function smsDeps({ setting, adapter, nowMs = DAYTIME_MS, logs = [] }) {
    return {
        now: () => nowMs,
        adapter,
        logs,
        async getSetting() { return setting; },
        async listStudentRows() {
            return [
                { id: "A27001", data: { phoneNumber: "+94771234567" }, cohortKey: "al2027" },
                { id: "A27002", data: { phoneNumber: "+94777654321" }, cohortKey: "al2027" },
                { id: "A27003", data: { phoneNumber: "+94770000003", archived: true }, cohortKey: "al2027" }
            ];
        },
        async writeLog(entry) { logs.push(entry); }
    };
}

const SEND_BODY = { adminUsername: "Admin", audience: "al2027", message: "New paper added" };

test("sms-core ships dark: apiConnected false returns 503, adapter untouched", async () => {
    let called = false;
    const deps = smsDeps({
        setting: { apiConnected: false },
        adapter: { async sendBroadcast() { called = true; } }
    });
    const res = await handleSmsSendRequest(SEND_BODY, deps);
    assert.equal(res.status, 503);
    assert.equal(res.json.error, "sms_not_configured");
    assert.equal(called, false);
    assert.equal(deps.logs.length, 0);
});

test("sms-core blackout: refused before adapter/login, no log written", async () => {
    let called = false;
    const deps = smsDeps({
        setting: { apiConnected: true, senderId: "Dr S Perera" },
        adapter: { async sendBroadcast() { called = true; } },
        nowMs: BLACKOUT_MS
    });
    const res = await handleSmsSendRequest(SEND_BODY, deps);
    assert.equal(res.status, 503);
    assert.equal(res.json.error, "dialog_blackout");
    assert.match(res.json.message, /8:00 pm and 8:00 am/);
    assert.equal(called, false);
    assert.equal(deps.logs.length, 0);
});

test("sms-core success: smsLog mapping + cost/wallet in response", async () => {
    const { adapter } = makeAdapter([loginOk(), sendOk({
        campaignId: 777, campaignCost: 0.86, walletBalance: 4999.14,
        duplicatesRemoved: 0, invalidNumbers: 0, mask_blocked_numbers: 0
    })]);
    const deps = smsDeps({
        setting: { apiConnected: true, senderId: "Dr S Perera", ratePerSms: 0.43, paymentMethod: 0 },
        adapter
    });
    const res = await handleSmsSendRequest(SEND_BODY, deps);
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.sentCount, 2);
    assert.equal(res.json.campaignCost, 0.86);
    assert.equal(res.json.walletBalance, 4999.14);
    assert.deepEqual(res.json.campaignIds, ["777"]);
    assert.equal(deps.logs.length, 1);
    const log = deps.logs[0];
    assert.equal(log.status, "sent");
    assert.equal(log.provider, "dialog-esms");
    assert.deepEqual(log.campaignIds, ["777"]);
    assert.equal(log.campaignCost, 0.86);
    assert.equal(log.walletBalance, 4999.14);
    assert.deepEqual(log.delivery, { submitted: 0, delivered: 0, failed: 0, total: 0 });
    assert.equal(log.providerError, null);
});

test("sms-core Dialog 118 from provider: friendly error + failed log", async () => {
    const { adapter } = makeAdapter([loginOk(), failed(118)]);
    const deps = smsDeps({
        setting: { apiConnected: true, senderId: "Dr S Perera", ratePerSms: 0.43 },
        adapter
    });
    const res = await handleSmsSendRequest(SEND_BODY, deps);
    assert.equal(res.status, 503);
    assert.equal(res.json.error, "dialog_blackout");
    assert.match(res.json.message, /Dialog blocks SMS/);
    assert.equal(deps.logs.length, 1);
    assert.equal(deps.logs[0].status, "failed");
    assert.equal(deps.logs[0].providerError.code, "dialog_blackout");
    assert.equal(deps.logs[0].providerError.dialogErrCode, 118);
});

test("sms-core credential failure is not logged as a broadcast", async () => {
    const { adapter } = makeAdapter([failed(115)]);
    const deps = smsDeps({
        setting: { apiConnected: true, senderId: "", ratePerSms: 0.43 },
        adapter
    });
    const res = await handleSmsSendRequest(SEND_BODY, deps);
    assert.equal(res.status, 503);
    assert.equal(res.json.error, "dialog_invalid_credentials");
    assert.equal(deps.logs.length, 0);
});

test("buildSmsLogEntry defaults keep old fields and empty provider fields", () => {
    const entry = buildSmsLogEntry({
        request: { audience: "all", message: "Hi", templateId: null, adminUsername: "Admin" },
        recipientCount: 809, segments: 1, ratePerSms: 0.43,
        status: "sent", sentCount: 809, failedCount: 0, now: DAYTIME_MS
    });
    assert.equal(entry.estimatedCost, 347.87);
    assert.equal(entry.provider, null);
    assert.deepEqual(entry.campaignIds, []);
    assert.equal(entry.campaignCost, null);
});

// ---------- Admin UI gate / formatting (sms-shared) ----------

test("Admin gate: Send disabled until apiConnected, disabled in blackout, enabled daytime", () => {
    const dark = smsSendGate({ apiConnected: false, recipients: 100, now: DAYTIME_MS });
    assert.equal(dark.disabled, true);
    assert.match(dark.buttonText, /API not connected/);

    const blackout = smsSendGate({ apiConnected: true, recipients: 100, now: BLACKOUT_MS });
    assert.equal(blackout.disabled, true);
    assert.equal(blackout.blackout, true);
    assert.match(blackout.statusText, /8:00 pm and 8:00 am/);

    const empty = smsSendGate({ apiConnected: true, recipients: 0, now: DAYTIME_MS });
    assert.equal(empty.disabled, true);

    const ready = smsSendGate({ apiConnected: true, recipients: 100, now: DAYTIME_MS });
    assert.equal(ready.disabled, false);
    assert.equal(ready.buttonText, "Send to 100 students");
});

test("Admin settings: paymentMethod normalized, sender capped at 11", () => {
    assert.equal(normalizeSmsSettings({ paymentMethod: 4 }).paymentMethod, 4);
    assert.equal(normalizeSmsSettings({ paymentMethod: 9 }).paymentMethod, 0);
    assert.equal(normalizeSmsSettings(null).paymentMethod, 0);
    assert.equal(normalizeSmsSettings(null).apiConnected, false);
    assert.equal(normalizeSmsSettings({ senderId: "Dr Sandaruwan" }).senderId.length, 11);
});

test("Admin result + log summary show Dialog cost, wallet and delivery", () => {
    const text = formatSmsSendResult({
        sentCount: 807, campaignCost: 347.01, walletBalance: 4652.99,
        invalidNumbers: 1, maskBlockedNumbers: 1, duplicatesRemoved: 0
    });
    assert.match(text, /Sent to 807 students/);
    assert.match(text, /campaign cost Rs\. 347\.01/);
    assert.match(text, /wallet balance Rs\. 4,652\.99/);
    assert.match(text, /1 invalid, 1 mask-blocked/);

    const summary = smsLogProviderSummary({
        campaignCost: 347.01, walletBalance: 4652.99,
        delivery: { submitted: 5, delivered: 800, failed: 2, total: 807 }
    });
    assert.match(summary, /Dialog cost Rs\. 347\.01/);
    assert.match(summary, /delivered 800 · submitted 5 · failed 2/);
    assert.equal(smsLogProviderSummary({}), "");
});
