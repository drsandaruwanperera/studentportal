// Unit tests for social-stats-core.js (mocked Graph / TikTok / store).
// Run: cd functions && node --test social-stats-core.test.js

import { test } from "node:test";
import assert from "node:assert/strict";
import {
    createMetaAdapter,
    createTikTokPublicAdapter,
    parseTikTokProfileHtml,
    collectPlatformResults,
    mergeSocialStats,
    runSocialStatsSync,
    handleScheduledSync,
    handleManualTrigger
} from "./social-stats-core.js";

const NOW = 1766275200000; // fixed epoch ms

function jsonResponse(body, status) {
    return {
        ok: (status || 200) >= 200 && (status || 200) < 300,
        status: status || 200,
        json: async () => body,
        text: async () => JSON.stringify(body)
    };
}

function graphFetch(routes) {
    const calls = [];
    const fetchImpl = async (url, options) => {
        calls.push({ url, options });
        for (const [needle, body] of routes) {
            if (url.includes(needle)) {
                return typeof body === "function" ? body(url) : jsonResponse(body);
            }
        }
        return jsonResponse({ error: { code: 100, message: "unknown" } }, 400);
    };
    fetchImpl.calls = calls;
    return fetchImpl;
}

const FB_ROUTES = [
    ["/PAGE1/posts", { data: [
        { id: "p2", message: "New paper", created_time: "2026-12-19T10:00:00+0000", permalink_url: "https://fb/p2" },
        { id: "p1", message: "Old", created_time: "2026-12-18T10:00:00+0000", permalink_url: "https://fb/p1" }
    ] }],
    ["/PAGE1/video_reels", { data: [
        { id: "r1", title: "Reel 1", created_time: "2026-12-19T09:00:00+0000", permalink_url: "https://fb/r1", likes: { summary: { total_count: 40 } } },
        { id: "r2", description: "Reel 2", created_time: "2026-12-17T09:00:00+0000", permalink_url: "https://fb/r2", reactions: { summary: { total_count: 2 } } }
    ] }],
    ["/IG1/media", { data: [
        { id: "m1", caption: "Hi", media_type: "VIDEO", media_product_type: "REELS", permalink: "https://ig/m1", timestamp: "2026-12-19T08:00:00+0000" }
    ] }],
    ["/IG1?", { id: "IG1", username: "dr.sandaruwan", followers_count: 5000, follows_count: 12, media_count: 99 }],
    ["/PAGE1?", { id: "PAGE1", name: "Dr", followers_count: 20000, fan_count: 19000 }]
];

const TIKTOK_HTML = "<html><script id=\"__UNIVERSAL_DATA_FOR_REHYDRATION__\">" +
    JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.user-detail": { userInfo: {
        user: { uniqueId: "dr.sadaruwanperera" },
        stats: { followerCount: 3000, followingCount: 5, heartCount: 45000, videoCount: 120 }
    } } } }) + "</script></html>";

function makeDeps(overrides) {
    const o = overrides || {};
    const fetchImpl = o.fetchImpl || graphFetch(FB_ROUTES);
    let stored = o.stored || null;
    return {
        now: () => NOW,
        config: Object.assign({
            metaPageAccessToken: "test-token",
            metaPageId: "PAGE1",
            metaIgUserId: "IG1",
            tiktokUsername: "dr.sadaruwanperera"
        }, o.config || {}),
        meta: createMetaAdapter({
            fetchImpl, pageAccessToken: "test-token", pageId: "PAGE1", igUserId: "IG1"
        }),
        tiktok: createTikTokPublicAdapter({
            fetchImpl: o.tiktokFetch || (async () => ({
                ok: true, status: 200, text: async () => TIKTOK_HTML
            })),
            username: "dr.sadaruwanperera"
        }),
        store: {
            async writeMerged(results, nowMs) {
                stored = mergeSocialStats(stored, results, nowMs);
                return stored;
            }
        },
        triggerSecret: o.triggerSecret !== undefined ? o.triggerSecret : "s3cret-value",
        getStored: () => stored,
        fetchImpl
    };
}

test("success all platforms writes contract doc, token only in header", async () => {
    const deps = makeDeps();
    const summary = await runSocialStatsSync(deps);
    assert.deepEqual(summary.platforms, { facebook: "ok", instagram: "ok", tiktok: "ok" });
    const doc = deps.getStored();
    assert.equal(doc.schemaVersion, 1);
    assert.equal(doc.updatedAt, NOW);
    const fb = doc.platforms.facebook;
    assert.equal(fb.followers, 20000);
    assert.equal(fb.recentPostsCount, 2);
    assert.equal(fb.recentReelsCount, 2);
    assert.equal(fb.recentReelsLikes, 42);
    assert.equal(fb.latestPost.id, "p2");
    assert.equal(fb.updatedAt, NOW);
    assert.equal(fb.errorCode, null);
    const ig = doc.platforms.instagram;
    assert.equal(ig.username, "dr.sandaruwan");
    assert.equal(ig.followers, 5000);
    assert.equal(ig.following, 12);
    assert.equal(ig.latestMedia.mediaType, "REELS");
    const tt = doc.platforms.tiktok;
    assert.deepEqual(
        { followers: tt.followers, videos: tt.videos, likes: tt.likes },
        { followers: 3000, videos: 120, likes: 45000 }
    );
    for (const call of deps.fetchImpl.calls) {
        assert.ok(!call.url.includes("test-token"), "token must not be in URL");
        assert.equal(call.options.headers.Authorization, "Bearer test-token");
    }
    assert.ok(!JSON.stringify(doc).includes("test-token"));
});

test("facebook failure keeps last good values, status error", async () => {
    const stored = mergeSocialStats(null, {
        facebook: { outcome: "ok", data: {
            followers: 111, recentPostsCount: 1, recentReelsCount: 1,
            recentReelsLikes: 9, latestPost: { id: "old" },
            posts: [{ id: "old" }], reels: [{ id: "r" }]
        } },
        instagram: { outcome: "not_configured" },
        tiktok: { outcome: "not_configured" }
    }, NOW - 3600000);
    const failing = graphFetch([["/PAGE1?", () => jsonResponse({ error: { code: 190 } }, 400)]]);
    const deps = makeDeps({ stored, fetchImpl: failing });
    const summary = await runSocialStatsSync(deps);
    assert.equal(summary.platforms.facebook, "error");
    const fb = deps.getStored().platforms.facebook;
    assert.equal(fb.followers, 111);
    assert.equal(fb.latestPost.id, "old");
    assert.equal(fb.updatedAt, NOW - 3600000); // last success, not attempt
    assert.equal(fb.lastAttemptAt, NOW);
    assert.equal(fb.errorCode, "graph_190");
});

test("instagram not configured when IG id missing; facebook still syncs", async () => {
    const deps = makeDeps({ config: { metaIgUserId: "" } });
    const summary = await runSocialStatsSync(deps);
    assert.equal(summary.platforms.facebook, "ok");
    assert.equal(summary.platforms.instagram, "not_configured");
    const ig = deps.getStored().platforms.instagram;
    assert.equal(ig.followers, null);
    assert.equal(ig.updatedAt, null);
    assert.equal(ig.errorCode, "not_configured");
});

test("missing meta token: FB/IG not_configured, tiktok still runs", async () => {
    const deps = makeDeps({ config: { metaPageAccessToken: "not-configured" } });
    const summary = await runSocialStatsSync(deps);
    assert.deepEqual(summary.platforms, {
        facebook: "not_configured", instagram: "not_configured", tiktok: "ok"
    });
});

test("reels edge failure is non-fatal and flagged", async () => {
    const routes = FB_ROUTES.filter(([n]) => !n.includes("video_reels"));
    routes.push(["/PAGE1/video_reels", () => jsonResponse({ error: { code: 10 } }, 403)]);
    routes.push(["/PAGE1/videos", () => jsonResponse({ error: { code: 10 } }, 403)]);
    const deps = makeDeps({ fetchImpl: graphFetch(routes) });
    await runSocialStatsSync(deps);
    const fb = deps.getStored().platforms.facebook;
    assert.equal(fb.status, "ok");
    assert.equal(fb.followers, 20000);
    assert.equal(fb.recentReelsCount, null);
    assert.deepEqual(fb.reels, []);
    assert.equal(fb.errorCode, "reels_graph_10");
});

test("tiktok parse variants: SIGI_STATE, regex fallback, wrong user, garbage", () => {
    const sigi = "<script id=\"SIGI_STATE\">" + JSON.stringify({
        UserModule: { users: { "dr.sadaruwanperera": {
            uniqueId: "dr.sadaruwanperera",
            stats: { followerCount: 10, heart: 20, videoCount: 3 }
        } } }
    }) + "</script>";
    assert.deepEqual(parseTikTokProfileHtml(sigi, "dr.sadaruwanperera"),
        { username: "dr.sadaruwanperera", followers: 10, videos: 3, likes: 20 });

    const regexOnly = "x {\"followerCount\": 77, \"heartCount\": 88, \"videoCount\": 9} y";
    assert.deepEqual(parseTikTokProfileHtml(regexOnly, "dr.sadaruwanperera"),
        { username: "dr.sadaruwanperera", followers: 77, videos: 9, likes: 88 });

    assert.equal(parseTikTokProfileHtml("<html>login wall</html>", "dr.sadaruwanperera"), null);
    assert.equal(parseTikTokProfileHtml("", "dr.sadaruwanperera"), null);
    assert.equal(parseTikTokProfileHtml(null, "dr.sadaruwanperera"), null);
});

test("tiktok fetch failure keeps last good", async () => {
    const deps = makeDeps({
        tiktokFetch: async () => ({ ok: false, status: 403, text: async () => "" })
    });
    const summary = await runSocialStatsSync(deps);
    assert.equal(summary.platforms.tiktok, "error");
    const tt = deps.getStored().platforms.tiktok;
    assert.equal(tt.followers, null);
    assert.equal(tt.errorCode, "http_403");
});

test("invalid graph shapes become error, not crash", async () => {
    const bad = graphFetch([
        ["/PAGE1/posts", { data: "nope" }],
        ["/PAGE1?", { id: "PAGE1" }], // no follower counts
        ["/IG1/media", { data: [] }],
        ["/IG1?", { username: "x" }] // no followers_count
    ]);
    const deps = makeDeps({ fetchImpl: bad });
    const results = await collectPlatformResults(deps);
    assert.equal(results.facebook.outcome, "error");
    assert.equal(results.facebook.errorCode, "bad_response");
    assert.equal(results.instagram.outcome, "error");
});

test("manual trigger auth: reject missing/wrong, 503 unconfigured, accept correct", async () => {
    const deps = makeDeps();
    let res = await handleManualTrigger({ method: "POST", headers: {} }, deps);
    assert.equal(res.status, 401);
    res = await handleManualTrigger(
        { method: "POST", headers: { "x-social-sync-secret": "wrong-value!" } }, deps);
    assert.equal(res.status, 401);
    res = await handleManualTrigger({ method: "GET", headers: {} }, deps);
    assert.equal(res.status, 405);
    const unconfigured = makeDeps({ triggerSecret: "" });
    res = await handleManualTrigger(
        { method: "POST", headers: { "x-social-sync-secret": "anything" } }, unconfigured);
    assert.equal(res.status, 503);
    res = await handleManualTrigger(
        { method: "POST", headers: { "x-social-sync-secret": "s3cret-value" } }, deps);
    assert.equal(res.status, 200);
    assert.equal(res.json.platforms.facebook, "ok");
});

test("scheduled handler runs a full sync", async () => {
    const deps = makeDeps();
    const summary = await handleScheduledSync(deps);
    assert.equal(summary.ok, true);
    assert.equal(deps.getStored().platforms.tiktok.status, "ok");
});
