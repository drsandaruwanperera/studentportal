// Study Buddy AI chat endpoint (Firebase Cloud Functions, Gen 2).
//
// The Gemini API key lives ONLY as a Cloud Functions secret
// (GEMINI_API_KEY) — never in this repo or the website code.
// Set it with:  firebase functions:secrets:set GEMINI_API_KEY
// Model is a config value: GEMINI_MODEL env var, default below.

import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import {
    handleStudyBuddyRequest,
    EXAM_SESSION_STALE_MS
} from "./study-buddy-core.js";

initializeApp();
const db = getFirestore();

const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

async function callGemini({ systemPrompt, history, message }) {
    const contents = history.map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text }]
    }));
    contents.push({ role: "user", parts: [{ text: message }] });

    const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(GEMINI_MODEL) + ":generateContent";
    const response = await fetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": GEMINI_API_KEY.value()
        },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: {
                temperature: 0.4,
                maxOutputTokens: 700
            }
        })
    });
    if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error("Gemini API " + response.status + ": " + detail.slice(0, 300));
    }
    const data = await response.json();
    const parts = data &&
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts;
    if (!Array.isArray(parts)) return "";
    return parts.map((part) => part.text || "").join("").trim();
}

const deps = {
    now: () => Date.now(),

    async getSetting() {
        const snap = await db.doc("appSettings/studyBuddy").get();
        return snap.exists ? snap.data() : null;
    },

    async getStudent(studentId) {
        let snap = await db.doc("students/" + studentId).get();
        if (!snap.exists && studentId !== studentId.toUpperCase()) {
            snap = await db.doc("students/" + studentId.toUpperCase()).get();
        }
        return snap.exists ? snap.data() : null;
    },

    async hasActiveExamSession(studentId, nowMs) {
        const snap = await db.collection("quizSessions")
            .where("studentId", "==", studentId)
            .get();
        return snap.docs.some((docSnap) => {
            const data = docSnap.data() || {};
            if (data.status === "submitted") return false;
            const heartbeatAt = Number(data.heartbeatAt) || 0;
            return heartbeatAt > 0 && (nowMs - heartbeatAt) <= EXAM_SESSION_STALE_MS;
        });
    },

    async reserveUsage(studentId, dateKey, limit) {
        const ref = db.doc("studyBuddyUsage/" + studentId + "__" + dateKey);
        return db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const count = snap.exists ? (Number(snap.data().count) || 0) : 0;
            if (count >= limit) return { allowed: false, count };
            tx.set(ref, {
                studentId,
                date: dateKey,
                count: count + 1,
                updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });
            return { allowed: true, count: count + 1 };
        });
    },

    async refundUsage(studentId, dateKey) {
        const ref = db.doc("studyBuddyUsage/" + studentId + "__" + dateKey);
        await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists) return;
            const count = Number(snap.data().count) || 0;
            tx.set(ref, {
                count: Math.max(0, count - 1),
                updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });
        });
    },

    callGemini
};

export const studyBuddyChat = onRequest(
    {
        region: "asia-south1",
        cors: ["https://drsandaruwanperera.lk"],
        secrets: [GEMINI_API_KEY],
        maxInstances: 5,
        timeoutSeconds: 60
    },
    async (req, res) => {
        if (req.method !== "POST") {
            res.status(405).json({ ok: false, error: "method", message: "POST only." });
            return;
        }
        try {
            const result = await handleStudyBuddyRequest(req.body || {}, deps);
            res.status(result.status).json(result.json);
        } catch (err) {
            console.error("studyBuddyChat failed", err);
            res.status(500).json({
                ok: false,
                error: "server_error",
                message: "Study Buddy could not answer just now. Please try again in a moment."
            });
        }
    }
);

// =====================================================
// SMS broadcast endpoint (provider API not connected yet)
//
// When the provider is ready:
//   1. firebase functions:secrets:set SMS_API_KEY
//   2. Implement createSmsProviderAdapter() below with the
//      provider's API docs, bind the secret in onRequest
//      secrets: [SMS_API_KEY], and pass the adapter in deps.
//   3. Set appSettings/sms apiConnected = true.
// Until then every request returns 503 sms_not_configured
// and nothing is sent. The API key must live only as a
// Cloud Functions secret — never in this repo or chat.
// =====================================================

import { handleSmsSendRequest, cohortKeyForStudent } from "./sms-core.js";

function createSmsProviderAdapter() {
    // TODO(provider): return { async sendSms({ to, message, senderId }) {...} }
    return null;
}

const smsDeps = {
    now: () => Date.now(),
    adapter: createSmsProviderAdapter(),

    async getSetting() {
        const snap = await db.doc("appSettings/sms").get();
        return snap.exists ? snap.data() : null;
    },

    async listStudentRows() {
        const snap = await db.collection("students").get();
        return snap.docs.map((docSnap) => {
            const data = docSnap.data() || {};
            return { id: docSnap.id, data, cohortKey: cohortKeyForStudent(docSnap.id, data) };
        });
    },

    async writeLog(entry) {
        await db.collection("smsLog").add(
            Object.assign({}, entry, { createdAtServer: FieldValue.serverTimestamp() })
        );
    }
};

export const smsSend = onRequest(
    {
        region: "asia-south1",
        cors: ["https://drsandaruwanperera.lk"],
        maxInstances: 2,
        timeoutSeconds: 300
    },
    async (req, res) => {
        if (req.method !== "POST") {
            res.status(405).json({ ok: false, error: "method", message: "POST only." });
            return;
        }
        try {
            const result = await handleSmsSendRequest(req.body || {}, smsDeps);
            res.status(result.status).json(result.json);
        } catch (err) {
            console.error("smsSend failed", err);
            res.status(500).json({
                ok: false,
                error: "server_error",
                message: "SMS could not be sent just now. Please try again in a moment."
            });
        }
    }
);
