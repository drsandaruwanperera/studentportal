// Social stats auto-update core (pure logic + adapters, unit-testable).
//
// Writes Firestore doc socialStats/current (project answersheet2026):
//   { schemaVersion: 1, updatedAt, platforms: { facebook, instagram, tiktok } }
// The main website reads that doc; this module is the only writer
// (via the Admin SDK in index.js, which bypasses Firestore rules).
//
// Ships dark: with no Meta token / IDs configured, Facebook and
// Instagram report status "not_configured" and keep any last good
// values; TikTok (public profile, no token) can still sync.
// Tokens are sent in the Authorization header only — never in URLs,
// the Firestore doc, or logs. Error values stored are short codes.
//
// "Recent" means the latest 5 posts and latest 5 reels/videos.

import { timingSafeEqual } from "node:crypto";

export const SOCIAL_STATS_SCHEMA_VERSION = 1;
export const SOCIAL_RECENT_LIMIT = 5;
export const DEFAULT_TIKTOK_USERNAME = "dr.sadaruwanperera";
export const DEFAULT_GRAPH_API_VERSION = "v25.0";

const PLACEHOLDER_VALUES = new Set(["", "not-configured", "todo", "changeme", "placeholder"]);

export function isConfiguredValue(value) {
    return !PLACEHOLDER_VALUES.has(String(value == null ? "" : value).trim().toLowerCase());
}

function numOrNull(value) {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

function strOrNull(value, maxLen) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, maxLen || 500) : null;
}

function epochMsOrNull(value) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
    if (typeof value === "string" && value) {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

export function emptyPlatform(platform) {
    if (platform === "facebook") {
        return {
            status: "not_configured", updatedAt: null, lastAttemptAt: null, errorCode: null,
            followers: null, recentPostsCount: null, recentReelsCount: null,
            recentReelsLikes: null, latestPost: null, posts: [], reels: []
        };
    }
    if (platform === "instagram") {
        return {
            status: "not_configured", updatedAt: null, lastAttemptAt: null, errorCode: null,
            username: null, followers: null, following: null, latestMedia: null
        };
    }
    return {
        status: "not_configured", updatedAt: null, lastAttemptAt: null, errorCode: null,
        username: null, followers: null, videos: null, likes: null
    };
}

// Keep only contract fields from a stored platform object (last good),
// dropping anything unexpected a previous version may have written.
function sanitizeStoredPlatform(platform, stored) {
    const base = emptyPlatform(platform);
    if (!stored || typeof stored !== "object") return base;
    base.updatedAt = epochMsOrNull(stored.updatedAt);
    if (platform === "facebook") {
        base.followers = numOrNull(stored.followers);
        base.recentPostsCount = numOrNull(stored.recentPostsCount);
        base.recentReelsCount = numOrNull(stored.recentReelsCount);
        base.recentReelsLikes = numOrNull(stored.recentReelsLikes);
        base.posts = Array.isArray(stored.posts) ? stored.posts.slice(0, SOCIAL_RECENT_LIMIT) : [];
        base.reels = Array.isArray(stored.reels) ? stored.reels.slice(0, SOCIAL_RECENT_LIMIT) : [];
        base.latestPost = stored.latestPost && typeof stored.latestPost === "object"
            ? stored.latestPost : (base.posts[0] || null);
    } else if (platform === "instagram") {
        base.username = strOrNull(stored.username, 100);
        base.followers = numOrNull(stored.followers);
        base.following = numOrNull(stored.following);
        base.latestMedia = stored.latestMedia && typeof stored.latestMedia === "object"
            ? stored.latestMedia : null;
    } else {
        base.username = strOrNull(stored.username, 100);
        base.followers = numOrNull(stored.followers);
        base.videos = numOrNull(stored.videos);
        base.likes = numOrNull(stored.likes);
    }
    return base;
}

function errorCodeOf(err) {
    const code = err && typeof err.code === "string" ? err.code : "";
    return /^[a-z0-9_]{1,60}$/i.test(code) ? code : "fetch_failed";
}

function codedError(code) {
    const err = new Error(code);
    err.code = code;
    return err;
}

// ---------------------------------------------------------------------
// Meta Graph API adapter (Facebook Page + linked Instagram professional
// account, one Page access token). Field/edge choices follow Meta's
// Graph API reference: Page followers_count/fan_count, /posts,
// /video_reels (fallback /videos), IG User followers_count/
// follows_count, IG /media. Permissions: pages_show_list,
// pages_read_engagement, instagram_basic (see SETUP guide).
// ---------------------------------------------------------------------

async function fetchJson(fetchImpl, url, options, timeoutMs) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller
        ? setTimeout(() => controller.abort(), timeoutMs || 15000)
        : null;
    let response;
    try {
        response = await fetchImpl(url, Object.assign({}, options, {
            signal: controller ? controller.signal : undefined
        }));
    } catch (err) {
        throw codedError(err && err.name === "AbortError" ? "timeout" : "network_error");
    } finally {
        if (timer) clearTimeout(timer);
    }
    let data = null;
    try { data = await response.json(); } catch (err) { data = null; }
    if (!response.ok) {
        const graphCode = data && data.error && data.error.code;
        throw codedError(graphCode ? "graph_" + graphCode : "http_" + response.status);
    }
    if (!data || typeof data !== "object") throw codedError("bad_response");
    if (data.error) {
        throw codedError(data.error.code ? "graph_" + data.error.code : "graph_error");
    }
    return data;
}

export function createMetaAdapter(options) {
    const opts = options || {};
    const fetchImpl = opts.fetchImpl || globalThis.fetch;
    const token = String(opts.pageAccessToken || "");
    const pageId = String(opts.pageId || "").trim();
    const igUserId = String(opts.igUserId || "").trim();
    const version = String(opts.graphApiVersion || DEFAULT_GRAPH_API_VERSION).trim()
        || DEFAULT_GRAPH_API_VERSION;
    const base = "https://graph.facebook.com/" + version + "/";

    function graphGet(path, fields, limit) {
        const params = new URLSearchParams();
        if (fields) params.set("fields", fields);
        if (limit) params.set("limit", String(limit));
        return fetchJson(fetchImpl, base + path + "?" + params.toString(), {
            method: "GET",
            headers: { Authorization: "Bearer " + token }
        }, opts.timeoutMs);
    }

    function mapPost(post) {
        if (!post || typeof post !== "object" || !post.id) return null;
        return {
            id: String(post.id),
            message: strOrNull(post.message, 1000),
            createdAt: epochMsOrNull(post.created_time),
            url: strOrNull(post.permalink_url, 500)
        };
    }

    function mapReel(video) {
        if (!video || typeof video !== "object" || !video.id) return null;
        const likes = video.likes && video.likes.summary
            ? numOrNull(video.likes.summary.total_count) : null;
        const reactions = video.reactions && video.reactions.summary
            ? numOrNull(video.reactions.summary.total_count) : null;
        return {
            id: String(video.id),
            title: strOrNull(video.title, 300) || strOrNull(video.description, 300),
            createdAt: epochMsOrNull(video.created_time),
            url: strOrNull(video.permalink_url, 500),
            likes: likes !== null ? likes : reactions
        };
    }

    return {
        async fetchFacebook() {
            const page = await graphGet(
                encodeURIComponent(pageId),
                "id,name,username,followers_count,fan_count"
            );
            const followers = numOrNull(page.followers_count) !== null
                ? numOrNull(page.followers_count) : numOrNull(page.fan_count);
            if (followers === null) throw codedError("bad_response");

            const postsData = await graphGet(
                encodeURIComponent(pageId) + "/posts",
                "id,message,created_time,permalink_url",
                SOCIAL_RECENT_LIMIT
            );
            if (!Array.isArray(postsData.data)) throw codedError("bad_response");
            const posts = postsData.data.map(mapPost).filter(Boolean)
                .slice(0, SOCIAL_RECENT_LIMIT);

            // Reels are best-effort: /video_reels needs the right Page
            // permissions and may be unavailable for some Pages, so a
            // reels failure must not block followers/posts updates.
            // Falls back to /videos; if both fail, reel counts are null
            // and errorCode flags it while status stays "ok".
            const reelFields = "id,title,description,created_time,permalink_url," +
                "likes.summary(true).limit(0),reactions.summary(true).limit(0)";
            let reels = null;
            let reelsErrorCode = null;
            for (const edge of ["video_reels", "videos"]) {
                try {
                    const data = await graphGet(
                        encodeURIComponent(pageId) + "/" + edge,
                        reelFields,
                        SOCIAL_RECENT_LIMIT
                    );
                    if (!Array.isArray(data.data)) throw codedError("bad_response");
                    reels = data.data.map(mapReel).filter(Boolean)
                        .slice(0, SOCIAL_RECENT_LIMIT);
                    reelsErrorCode = null;
                    break;
                } catch (err) {
                    reelsErrorCode = errorCodeOf(err);
                }
            }

            const knownLikes = reels
                ? reels.map((r) => r.likes).filter((v) => v !== null) : [];
            return {
                followers,
                recentPostsCount: posts.length,
                recentReelsCount: reels ? reels.length : null,
                recentReelsLikes: knownLikes.length
                    ? knownLikes.reduce((sum, v) => sum + v, 0) : null,
                latestPost: posts[0] || null,
                posts,
                reels: reels || [],
                reelsErrorCode
            };
        },

        async fetchInstagram() {
            const user = await graphGet(
                encodeURIComponent(igUserId),
                "id,username,followers_count,follows_count,media_count"
            );
            const followers = numOrNull(user.followers_count);
            if (followers === null) throw codedError("bad_response");

            const mediaData = await graphGet(
                encodeURIComponent(igUserId) + "/media",
                "id,caption,media_type,media_product_type,permalink,timestamp",
                1
            );
            if (!Array.isArray(mediaData.data)) throw codedError("bad_response");
            const item = mediaData.data[0];
            const latestMedia = item && item.id ? {
                id: String(item.id),
                caption: strOrNull(item.caption, 1000),
                createdAt: epochMsOrNull(item.timestamp),
                url: strOrNull(item.permalink, 500),
                mediaType: strOrNull(item.media_product_type, 50)
                    || strOrNull(item.media_type, 50)
            } : null;

            return {
                username: strOrNull(user.username, 100),
                followers,
                following: numOrNull(user.follows_count),
                latestMedia
            };
        }
    };
}

// ---------------------------------------------------------------------
// TikTok adapter. Default: server-side fetch of the public profile
// page and parse of the embedded JSON stats. This is NOT an official
// API — TikTok can change the page or block datacenter IPs at any
// time, in which case status becomes "error" and last good values
// stay. The adapter shape ({ fetchStats() -> {username, followers,
// videos, likes} }) is the swap point for the official Display API
// (GET open.tiktokapis.com/v2/user/info/, user.info.stats scope)
// after app review + account authorisation.
// ---------------------------------------------------------------------

function tiktokStatsFromObject(stats, username) {
    if (!stats || typeof stats !== "object") return null;
    const followers = numOrNull(stats.followerCount);
    const videos = numOrNull(stats.videoCount);
    const likes = numOrNull(stats.heartCount !== undefined ? stats.heartCount : stats.heart);
    if (followers === null || videos === null || likes === null) return null;
    return { username, followers, videos, likes };
}

export function parseTikTokProfileHtml(html, username) {
    const text = String(html || "");
    if (!text) return null;

    // Embedded JSON state (current profile pages).
    const scriptMatch = text.match(
        /<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/
    ) || text.match(/<script[^>]*id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/);
    if (scriptMatch) {
        try {
            const state = JSON.parse(scriptMatch[1]);
            const detail = state && state.__DEFAULT_SCOPE__
                && state.__DEFAULT_SCOPE__["webapp.user-detail"];
            const userInfo = detail && detail.userInfo;
            if (userInfo && userInfo.user
                && String(userInfo.user.uniqueId || "").toLowerCase()
                    === String(username).toLowerCase()) {
                const parsed = tiktokStatsFromObject(userInfo.stats, username);
                if (parsed) return parsed;
            }
            const users = state && state.UserModule && state.UserModule.users;
            if (users && typeof users === "object") {
                for (const key of Object.keys(users)) {
                    const entry = users[key];
                    if (entry && String(entry.uniqueId || key).toLowerCase()
                        === String(username).toLowerCase()) {
                        const parsed = tiktokStatsFromObject(entry.stats, username);
                        if (parsed) return parsed;
                    }
                }
            }
        } catch (err) {
            // Fall through to the regex scan.
        }
    }

    // Last resort: first stats-shaped numbers in the page. Only used
    // when the embedded JSON is missing/unparseable.
    const grab = (name) => {
        const match = text.match(new RegExp('"' + name + '"\\s*:\\s*(\\d+)'));
        return match ? Number(match[1]) : null;
    };
    const followers = grab("followerCount");
    const videos = grab("videoCount");
    const likes = grab("heartCount") !== null ? grab("heartCount") : grab("heart");
    if (followers === null || videos === null || likes === null) return null;
    return { username, followers, videos, likes };
}

export function createTikTokPublicAdapter(options) {
    const opts = options || {};
    const fetchImpl = opts.fetchImpl || globalThis.fetch;
    const username = String(opts.username || "").trim().replace(/^@/, "");
    return {
        async fetchStats() {
            const controller = typeof AbortController !== "undefined"
                ? new AbortController() : null;
            const timer = controller
                ? setTimeout(() => controller.abort(), opts.timeoutMs || 15000) : null;
            let response;
            try {
                response = await fetchImpl(
                    "https://www.tiktok.com/@" + encodeURIComponent(username),
                    {
                        method: "GET",
                        headers: {
                            "User-Agent": "Mozilla/5.0 (compatible; DrSandaruwanSocialSync/1.0)",
                            "Accept-Language": "en-US,en;q=0.9"
                        },
                        signal: controller ? controller.signal : undefined
                    }
                );
            } catch (err) {
                throw codedError(err && err.name === "AbortError" ? "timeout" : "network_error");
            } finally {
                if (timer) clearTimeout(timer);
            }
            if (!response.ok) throw codedError("http_" + response.status);
            const html = await response.text();
            const parsed = parseTikTokProfileHtml(html, username);
            if (!parsed) throw codedError("parse_failed");
            return parsed;
        }
    };
}

// ---------------------------------------------------------------------
// Sync orchestration. Network fetches happen first; the merge onto
// the stored doc is a pure function so index.js can run it inside a
// Firestore transaction against the freshest doc (last good values
// are preserved per platform on error / not_configured).
// ---------------------------------------------------------------------

export async function collectPlatformResults(deps) {
    const config = deps.config || {};
    const jobs = [
        {
            platform: "facebook",
            configured: isConfiguredValue(config.metaPageAccessToken)
                && isConfiguredValue(config.metaPageId),
            run: () => deps.meta.fetchFacebook()
        },
        {
            platform: "instagram",
            configured: isConfiguredValue(config.metaPageAccessToken)
                && isConfiguredValue(config.metaIgUserId),
            run: () => deps.meta.fetchInstagram()
        },
        {
            platform: "tiktok",
            configured: isConfiguredValue(config.tiktokUsername),
            run: () => deps.tiktok.fetchStats()
        }
    ];
    const results = {};
    await Promise.all(jobs.map(async (job) => {
        if (!job.configured) {
            results[job.platform] = { outcome: "not_configured" };
            return;
        }
        try {
            const data = await job.run();
            if (!data || typeof data !== "object") throw codedError("bad_response");
            results[job.platform] = { outcome: "ok", data };
        } catch (err) {
            results[job.platform] = { outcome: "error", errorCode: errorCodeOf(err) };
        }
    }));
    return results;
}

export function mergeSocialStats(current, results, nowMs) {
    const stored = current && typeof current === "object" && current.platforms
        ? current.platforms : {};
    const platforms = {};
    for (const platform of ["facebook", "instagram", "tiktok"]) {
        const lastGood = sanitizeStoredPlatform(platform, stored[platform]);
        const result = results && results[platform]
            ? results[platform] : { outcome: "error", errorCode: "no_result" };
        if (result.outcome === "ok") {
            const data = Object.assign({}, result.data);
            const reelsErrorCode = data.reelsErrorCode || null;
            delete data.reelsErrorCode;
            platforms[platform] = Object.assign(emptyPlatform(platform), data, {
                status: "ok",
                updatedAt: nowMs,
                lastAttemptAt: nowMs,
                // Non-fatal sub-fetch problem (e.g. reels edge) is
                // flagged here without failing the whole platform.
                errorCode: reelsErrorCode ? "reels_" + reelsErrorCode : null
            });
        } else {
            platforms[platform] = Object.assign(lastGood, {
                status: result.outcome === "not_configured" ? "not_configured" : "error",
                // updatedAt stays at the last successful sync.
                updatedAt: lastGood.updatedAt,
                lastAttemptAt: nowMs,
                errorCode: result.outcome === "not_configured"
                    ? "not_configured" : (result.errorCode || "fetch_failed")
            });
        }
    }
    return {
        schemaVersion: SOCIAL_STATS_SCHEMA_VERSION,
        updatedAt: nowMs,
        platforms
    };
}

export async function runSocialStatsSync(deps) {
    const nowMs = deps.now();
    const results = await collectPlatformResults(deps);
    const doc = await deps.store.writeMerged(results, nowMs);
    return {
        ok: true,
        updatedAt: nowMs,
        platforms: {
            facebook: doc.platforms.facebook.status,
            instagram: doc.platforms.instagram.status,
            tiktok: doc.platforms.tiktok.status
        }
    };
}

// Scheduled entry point (index.js onSchedule wraps this).
export async function handleScheduledSync(deps) {
    return runSocialStatsSync(deps);
}

// Manual trigger: POST only, shared-secret header, constant-time
// compare. No secret configured = 503 (never an open trigger).
export async function handleManualTrigger(request, deps) {
    const req = request || {};
    if (req.method !== "POST") {
        return { status: 405, json: { ok: false, error: "method", message: "POST only." } };
    }
    const configured = String(deps.triggerSecret || "");
    if (!isConfiguredValue(configured)) {
        return {
            status: 503,
            json: { ok: false, error: "not_configured", message: "Manual trigger is not configured." }
        };
    }
    const provided = String(
        (req.headers && (req.headers["x-social-sync-secret"]
            || req.headers["X-Social-Sync-Secret"])) || ""
    );
    const a = Buffer.from(provided);
    const b = Buffer.from(configured);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return { status: 401, json: { ok: false, error: "unauthorized" } };
    }
    const summary = await runSocialStatsSync(deps);
    return { status: 200, json: summary };
}
