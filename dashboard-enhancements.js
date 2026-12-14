import { db, doc, getDoc, updateDoc, collection, getDocs, onSnapshot } from "./firebase.js";

const studentId = sessionStorage.getItem("studentId");
const studentRef = studentId ? doc(db, "students", studentId) : null;

function esc(value) {
    return String(value ?? "").replace(/[&<>\"]/g, (m) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;"
    }[m]));
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function injectStyle() {
    if (document.querySelector('link[data-dashboard-enhancements="1"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./dashboard-enhancements.css?v=3", import.meta.url).href;
    link.dataset.dashboardEnhancements = "1";
    document.head.appendChild(link);
}

function injectSidebarStyle() {
    if (document.getElementById("studentSidebarFixStyle")) return;

    const style = document.createElement("style");
    style.id = "studentSidebarFixStyle";
    style.textContent = `
        .sidebar { overflow-y:auto; overflow-x:hidden; }
        .sidebar-nav { flex-shrink:0; }
        .sidebar-spacer { flex:1 1 auto; min-height:12px; }
        .student-account { order:4; flex-shrink:0; }
        #logoutBtn.sidebar-logout {
            order:5;
            flex-shrink:0;
            margin-top:10px;
            margin-bottom:8px;
            min-height:44px;
            background:linear-gradient(135deg,#ef4444,#dc2626) !important;
            border:1px solid rgba(255,255,255,.12) !important;
            color:#fff !important;
            box-shadow:0 8px 18px rgba(239,68,68,.22);
            font-weight:700;
        }
        #logoutBtn.sidebar-logout:hover {
            background:linear-gradient(135deg,#dc2626,#b91c1c) !important;
            transform:translateY(-1px);
        }
    `;
    document.head.appendChild(style);
}

function cleanSidebarAndPlaceLogout() {
    const sidebar = document.querySelector(".sidebar");
    const logout = document.getElementById("logoutBtn");
    const account = document.querySelector(".student-account");
    const spacer = document.querySelector(".sidebar-spacer");

    if (sidebar && account && logout) {
        if (spacer) sidebar.insertBefore(spacer, account);
        sidebar.insertBefore(account, logout);
        sidebar.appendChild(logout);
    }

    if (logout && !logout.dataset.studentLogoutBound) {
        logout.dataset.studentLogoutBound = "1";
        logout.addEventListener("click", () => {
            [
                "loggedIn",
                "studentId",
                "studentType",
                "studentGrade",
                "studentName",
                "studentNIC"
            ].forEach((key) => sessionStorage.removeItem(key));
            try {
                localStorage.removeItem("drsandaruwanLmsInstalledSessionV1");
            } catch (error) {
                console.warn("Could not clear the saved installed-app session.", error);
            }
            window.location.replace(new URL("./index.html", import.meta.url).href);
        });
    }
}

function buildSections() {
    const content = document.querySelector(".content");
    if (!content || document.getElementById("dashboardEnhancements")) return;

    const wrap = document.createElement("div");
    wrap.id = "dashboardEnhancements";
    wrap.className = "dashboard-enhancements";
    wrap.innerHTML = `
        <div class="enhance-grid single-column">
            <section class="enhance-card target-card" id="targetSection">
                <div class="enhance-head">
                    <div>
                        <p class="enhance-eyebrow">MY TARGET</p>
                        <h2>Set Your Goal</h2>
                        <p class="enhance-muted">Choose the paper-completion target you want to reach.</p>
                    </div>
                    <span class="enhance-pill" id="targetPill">85%</span>
                </div>
                <div class="target-box">
                    <input id="targetInput" type="number" min="40" max="100" step="1" value="85" aria-label="Target percentage">
                    <span>% target</span>
                    <button class="target-save" id="targetSave" type="button">Save Target</button>
                </div>
                <div class="target-message" id="targetMessage"></div>
            </section>
        </div>

        <div class="enhance-grid">
            <section class="enhance-card" id="achievementSection">
                <div class="enhance-head">
                    <div>
                        <p class="enhance-eyebrow">ACHIEVEMENTS</p>
                        <h2>Keep Building Your Streak</h2>
                        <p class="enhance-muted">Milestones update from your real paper activity.</p>
                    </div>
                </div>
                <div class="achievement-list" id="achievementList"></div>
            </section>

            <section class="enhance-card" id="notificationSection">
                <div class="enhance-head">
                    <div>
                        <p class="enhance-eyebrow">NOTIFICATIONS</p>
                        <h2>Latest Updates</h2>
                        <p class="enhance-muted">Important notices from the portal.</p>
                    </div>
                </div>
                <div class="notification-list" id="portalNotificationList">
                    <div class="portal-empty">Loading updates…</div>
                </div>
            </section>
        </div>

        <section class="enhance-card" id="quickActionsSection">
            <div class="enhance-section-title">
                <p class="enhance-eyebrow">QUICK ACCESS</p>
                <h2>Continue Learning</h2>
            </div>
            <div class="quick-grid">
                <a class="quick-action" href="#" id="quickModel">
                    <span class="quick-action-icon">📘</span>
                    <span class="quick-action-copy"><strong>Model Papers</strong><small>Practice</small></span>
                </a>
                <a class="quick-action" href="#" id="quickPast">
                    <span class="quick-action-icon">📖</span>
                    <span class="quick-action-copy"><strong>Past Papers</strong><small>Examination</small></span>
                </a>
                <a class="quick-action" href="#" id="quickProgress">
                    <span class="quick-action-icon">📊</span>
                    <span class="quick-action-copy"><strong>My Progress</strong><small>Track learning</small></span>
                </a>
                <a class="quick-action" href="#" id="quickSupport">
                    <span class="quick-action-icon">🛟</span>
                    <span class="quick-action-copy"><strong>Support</strong><small>Get assistance</small></span>
                </a>
            </div>
        </section>
    `;

    const announcement = content.querySelector(".announcement-card");
    if (announcement) content.insertBefore(wrap, announcement);
    else content.appendChild(wrap);
}

function setupNavigation() {
    const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior:"smooth", block:"start" });
    const links = {
        myProgressNav: "summaryProgress",
        announcementsNav: "notificationSection",
        quickProgress: "summaryProgress",
        quickSupport: "supportNav",
        enhanceTargetNav: "targetSection",
        enhanceAchievementNav: "achievementSection",
        enhanceNotificationNav: "notificationSection"
    };

    Object.entries(links).forEach(([id, target]) => {
        const el = document.getElementById(id);
        if (!el || el.dataset.enhanceBound === "1") return;
        el.dataset.enhanceBound = "1";
        el.addEventListener("click", (event) => {
            event.preventDefault();
            if (target === "supportNav") document.querySelector(".support-card")?.scrollIntoView({ behavior:"smooth" });
            else scrollTo(target);
        });
    });
}

function setupQuickLinks() {
    const pairs = [
        ["quickModel", "modelPapersCard"],
        ["quickPast", "pastPapersCard"],
        ["quickProgress", "summaryProgress"]
    ];
    pairs.forEach(([from, to]) => {
        const source = document.getElementById(from);
        const target = document.getElementById(to);
        if (!source || !target || source.dataset.bound === "1") return;
        source.dataset.bound = "1";
        source.addEventListener("click", (e) => {
            e.preventDefault();
            if (to === "summaryProgress") target.closest(".summary-card")?.scrollIntoView({ behavior:"smooth", block:"center" });
            else target.click();
        });
    });

    const support = document.getElementById("quickSupport");
    if (support && !support.dataset.bound) {
        support.dataset.bound = "1";
        support.addEventListener("click", (e) => {
            e.preventDefault();
            document.querySelector(".support-card")?.scrollIntoView({ behavior:"smooth" });
        });
    }
}

function animateNumber(element, target, suffix = "", duration = 900) {
    if (!element) return;
    const end = Number(target) || 0;
    const start = 0;
    const started = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);

    function frame(now) {
        const progress = Math.min(1, (now - started) / duration);
        const value = Math.round(start + (end - start) * ease(progress));
        element.textContent = `${value}${suffix}`;
        if (progress < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

function animateProgressFill(fill, target, duration = 1100) {
    if (!fill) return;
    const end = clamp(Number(target) || 0, 0, 100);
    fill.style.width = "0%";
    requestAnimationFrame(() => {
        fill.style.width = `${end}%`;
        fill.style.transition = `width ${duration}ms cubic-bezier(.22,1,.36,1)`;
    });
}

function animateRealDashboardData() {
    const totalEl = document.getElementById("totalPapers");
    const viewedEl = document.getElementById("viewedPapers");
    const summaryProgress = document.getElementById("summaryProgress");
    const progressValue = document.getElementById("progressValue");
    const progressFill = document.getElementById("progressFill");

    const readNumber = (el) => {
        if (!el) return 0;
        const match = String(el.textContent || "").match(/\d+(?:\.\d+)?/);
        return match ? Number(match[0]) : 0;
    };

    const total = readNumber(totalEl);
    const viewed = readNumber(viewedEl);
    const progress = clamp(readNumber(summaryProgress) || readNumber(progressValue), 0, 100);

    if (totalEl) animateNumber(totalEl, total, "", 950);
    if (viewedEl) animateNumber(viewedEl, viewed, "", 850);
    if (summaryProgress) animateNumber(summaryProgress, progress, "%", 1000);
    if (progressValue) animateNumber(progressValue, progress, "%", 1000);
    animateProgressFill(progressFill, progress);

    document.querySelectorAll(".summary-card").forEach((card, index) => {
        card.style.setProperty("--card-delay", `${index * 90}ms`);
        card.classList.add("data-animated");
    });
}

function getTrackedStats(data) {
    let total = 0;
    let viewed = 0;
    for (let i = 1; i <= 50; i++) {
        const key = `paper${String(i).padStart(2, "0")}Viewed`;
        if (Object.prototype.hasOwnProperty.call(data, key)) {
            total++;
            if (data[key] === true) viewed++;
        }
    }
    return {
        total,
        viewed,
        progress: total ? Math.round((viewed / total) * 100) : 0
    };
}

function renderAchievements(stats, target) {
    const list = document.getElementById("achievementList");
    if (!list) return;
    const items = [
        ["📘", "First Step", stats.viewed >= 1, "Viewed your first tracked paper"],
        ["🔥", "5 Papers", stats.viewed >= 5, "Reached 5 tracked papers"],
        ["🏆", "10 Papers", stats.viewed >= 10, "Reached 10 tracked papers"],
        ["📈", "50% Progress", stats.progress >= 50, "Reached 50% completion"],
        ["🎯", "Target Reached", stats.progress >= target, `Reached your ${target}% target`]
    ];
    list.innerHTML = items.slice(0, 4).map(([icon, title, unlocked, text]) => `
        <div class="achievement" style="opacity:${unlocked ? 1 : .55}">
            <div class="achievement-icon">${icon}</div>
            <div><strong>${esc(title)}${unlocked ? " ✓" : ""}</strong><span>${esc(text)}</span></div>
        </div>
    `).join("");
}

function setupTarget(data, stats) {
    const input = document.getElementById("targetInput");
    const pill = document.getElementById("targetPill");
    const save = document.getElementById("targetSave");
    const msg = document.getElementById("targetMessage");

    let target = clamp(Number(data.targetPercentage ?? data.targetMark ?? data.target ?? 85), 40, 100);
    if (!Number.isFinite(target)) target = 85;
    if (input) input.value = target;
    if (pill) pill.textContent = `${target}%`;
    renderAchievements(stats, target);

    save?.addEventListener("click", async () => {
        const next = clamp(Number(input?.value || 85), 40, 100);
        save.disabled = true;
        try {
            if (!studentRef) throw new Error("Student session unavailable.");
            await updateDoc(studentRef, { targetPercentage: next });
            target = next;
            if (pill) pill.textContent = `${next}%`;
            renderAchievements(stats, target);
            if (msg) msg.textContent = "Target saved successfully.";
        } catch (error) {
            console.error(error);
            if (msg) {
                msg.textContent = "Could not save target. Please try again.";
                msg.style.color = "#c73555";
            }
        } finally {
            save.disabled = false;
        }
    });
}

function timestampValue(value) {
    if (!value) return 0;
    if (typeof value.toMillis === "function") return value.toMillis();
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function formatDate(value) {
    const ms = timestampValue(value);
    return ms ? new Date(ms).toLocaleDateString("en-GB", { day:"2-digit", month:"short", year:"numeric" }) : "";
}

const AL_2028_NUMERIC_STUDENT_IDS = new Set(
    "11074 11094 12705 13959 14069 14319 14334 14368 14369 14421 14723 14800 15189 15483 15508 15585 15690 15854 15960 16365 16889 16890 16891 16892 16895 16896 16898 16899 16900 16902 16903 16906 16907 16908 16909 16910 16913 16914 16915 16920 16923 16924 16941 16947 16966 16967 16975 16978 16979 16980 16986 16987 16988 16991 16995 17038 17039 17052 17054 17064 17071 17080 17093 17125 17172 17187 17188 17190 17191 17197 17205 17206 17207 17208 17209 17210 17212 17213 17218 17220 17225 17226 17240 17241 17242 17243 17244 17246 17247 17249 17254 17256 17269 17279 17280 17287 17288 17296 17306 17307 17317 17326 17327 17364 17366 17368 17386 17387 17427 17450".split(/\s+/)
);

function normalizeGrade(value) {
    return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function resolveDashboardCohort(data = {}) {
    const id = String(studentId || "").trim().toUpperCase();
    const values = [
        data?.studentType, data?.studentCategory, data?.category, data?.grade,
        data?.studentGrade, sessionStorage.getItem("studentType"),
        sessionStorage.getItem("studentGrade")
    ].filter(value => value !== undefined && value !== null && value !== "");

    let type = "";
    for (const raw of values) {
        const value = normalizeGrade(raw);
        if (value === "grade10" || value === "g10" || value === "10" || value.includes("grade10")) { type = "grade10"; break; }
        if (value === "grade11" || value === "g11" || value === "11" || value.includes("grade11")) { type = "grade11"; break; }
        if (["al", "alevel", "advanced", "advancedlevel"].includes(value) || value.includes("advancedlevel")) { type = "al"; break; }
    }

    if (!type) {
        if (AL_2028_NUMERIC_STUDENT_IDS.has(id) || /^A2[789]\d{3}$/.test(id) || /^(?:27|28|29)[CN]/.test(id)) {
            type = "al";
        } else if (/^\d{5}$/.test(id)) {
            const number = Number(id);
            if (number >= 26000 && number <= 26999) type = "grade11";
            else if (number >= 27000 && number <= 27999) type = "grade10";
        }
    }

    let alYear = "";
    if (type === "al") {
        if (AL_2028_NUMERIC_STUDENT_IDS.has(id)) alYear = "2028";
        const explicitYear = Number(data?.alYear || 0);
        if (!alYear && [2027, 2028, 2029].includes(explicitYear)) alYear = String(explicitYear);
        if (!alYear) {
            const savedYear = String(sessionStorage.getItem("alYear") || "").match(/^20(27|28|29)$/);
            if (savedYear) alYear = savedYear[0];
        }
        if (!alYear) {
            const context = values.join(" ");
            const match = context.match(/20(27|28|29)/);
            if (match) alYear = "20" + match[1];
        }
        if (!alYear) {
            const match = id.match(/^(?:A)?(27|28|29)\d{3}$/) || id.match(/^(27|28|29)[CN]/);
            if (match) alYear = "20" + match[1];
        }
        if (!alYear) alYear = "2027";
    }

    return { type, alYear, key: type === "al" ? "al" + alYear : type };
}

function announcementTargetMatches(value, cohort) {
    const raw = String(value || "");
    const target = normalizeGrade(raw);
    if (!target || ["all", "allstudents", "everyone"].includes(target)) return true;

    // Admin announcement audiences may be stored as a list in one string.
    const audienceParts = raw.split(/[,;]|\\s+and\\s+/i).map(normalizeGrade).filter(Boolean);
    if (audienceParts.length > 1) {
        return audienceParts.some(part => announcementTargetMatches(part, cohort));
    }

    if (target.startsWith("grade10") || target === "g10" || target === "10") return cohort.type === "grade10";
    if (target.startsWith("grade11") || target === "g11" || target === "11") return cohort.type === "grade11";

    const yearMatch = target.match(/(?:al|alevel|advancedlevel)(?:20)?(27|28|29)/) ||
        target.match(/(?:20)?(27|28|29)(?:al|alevel)/);
    if (yearMatch) return cohort.type === "al" && cohort.alYear === "20" + yearMatch[1];

    if (/^(?:al|alevel|advancedlevel|advanced)(?:students?)?$/.test(target)) return cohort.type === "al";
    return target === normalizeGrade(cohort.type);
}

function announcementContentMatchesCohort(item, cohort) {
    const content = [item?.title, item?.message, item?.description, item?.category, item?.type]
        .filter(Boolean).join(" ").toLowerCase();
    if (!content) return true;

    const mentionsGrade10 = /\bgrade\s*[-_]?\s*10\b|\bg10\b/.test(content);
    const mentionsGrade11 = /\bgrade\s*[-_]?\s*11\b|\bg11\b/.test(content);
    const mentionsAL = /\ba\s*\/\s*l\b|\badvanced\s+level\b|\balevel\b/.test(content);
    const alYear = content.match(/\b(?:a\s*\/\s*l|advanced\s+level|alevel)\s*(?:20)?(27|28|29)\b/);
    const year = content.match(/\b20(27|28|29)\b/);
    const cohortPaperNotice = /top\s*ranking|model\s*paper|province\s*paper|theory\s*examination|smart\s*book|school\s*paper|answer\s*release/i.test(content);

    if (mentionsGrade10 && cohort.type !== "grade10") return false;
    if (mentionsGrade11 && cohort.type !== "grade11") return false;
    if (mentionsAL && cohort.type !== "al") return false;
    if (alYear && (cohort.type !== "al" || cohort.alYear !== "20" + alYear[1])) return false;

    // Year-labelled paper announcements without an explicit "A/L" label still
    // belong to the matching A/L cohort (for example, "October 2028 Top Ranking Model Paper").
    if (!alYear && year && cohortPaperNotice && cohort.type === "al" && cohort.alYear !== "20" + year[1]) return false;
    if (!mentionsAL && year && cohortPaperNotice &&
        (cohort.type === "grade10" || cohort.type === "grade11")) return false;
    return true;
}

function announcementMatchesStudent(item, studentData = {}) {
    if (item.enabled === false || item.active === false || item.showOnDashboard === false) return false;
    if (item.expiresAt && timestampValue(item.expiresAt) < Date.now()) return false;
    const cohort = resolveDashboardCohort(studentData);
    if (!cohort.type) return false;
    const target = item.grade ?? item.targetGrade ?? item.targetAudience ?? "all";
    const matchesTarget = Array.isArray(target)
        ? target.some(value => announcementTargetMatches(value, cohort))
        : announcementTargetMatches(target, cohort);
    return matchesTarget && announcementContentMatchesCohort(item, cohort);
}
function announcementDate(value) {
    const ms = timestampValue(value);
    return ms ? new Date(ms).toLocaleDateString("en-GB", {
        day:"2-digit", month:"short", year:"numeric"
    }) : "Latest";
}

function ensureNotificationUI() {
    if (document.getElementById("portalNotificationPopover")) return;

    const bell = document.querySelector(".lms-notification");
    if (!bell) return;

    bell.innerHTML = `
        <span class="notification-bell-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 10v4h4l10 5V5L7 10H3Z"></path><path d="M7 14l2 6h4l-2.5-5.25M20 9l2-1M20 15l2 1"></path></svg></span>
        <span class="notification-card-copy"><strong>Announcements</strong><small>Latest notices</small></span>
        <i class="notification-dot"></i>
        <b class="notification-count" id="notificationCount">0</b>
    `;

    const popover = document.createElement("div");
    popover.id = "portalNotificationPopover";
    popover.className = "portal-notification-popover";
    popover.innerHTML = `
        <div class="portal-popover-head">
            <div><strong>Notifications</strong><span>Latest updates for you</span></div>
            <button type="button" id="closeNotificationPopover">×</button>
        </div>
        <div id="portalNotificationItems" class="portal-notification-items">
            <div class="portal-empty">Loading updates…</div>
        </div>
        <a class="portal-notification-all" href="announcements.html">View all announcements →</a>
    `;
    document.body.appendChild(popover);

    const modal = document.createElement("div");
    modal.id = "announcementModal";
    modal.className = "announcement-modal";
    modal.innerHTML = `
        <div class="announcement-modal-backdrop" data-close-announcement></div>
        <article class="announcement-modal-card">
            <button type="button" class="announcement-modal-close" data-close-announcement>×</button>
            <div class="announcement-modal-icon">📢</div>
            <span class="announcement-modal-tag">ANNOUNCEMENT</span>
            <h2 id="announcementModalTitle">Portal Update</h2>
            <time id="announcementModalDate"></time>
            <p id="announcementModalMessage"></p>
            <div class="announcement-modal-actions">
                <a href="announcements.html" id="announcementModalViewAll">Open Announcements</a>
                <button type="button" data-close-announcement>Close</button>
            </div>
        </article>
    `;
    document.body.appendChild(modal);

    const toggleAnnouncementsPopover = (event) => {
        event.stopPropagation();
        const isOpening = !popover.classList.contains("open");
        popover.classList.toggle("open");
        if (isOpening) markNotificationsRead();
    };
    bell.addEventListener("click", toggleAnnouncementsPopover);
    const mobileAnnouncementButton = document.querySelector(".mobile-notification");
    if (mobileAnnouncementButton) mobileAnnouncementButton.addEventListener("click", toggleAnnouncementsPopover);
    document.getElementById("closeNotificationPopover")?.addEventListener("click", () => popover.classList.remove("open"));
    document.addEventListener("click", (event) => {
        if (!popover.contains(event.target) && !bell.contains(event.target) && !document.querySelector(".mobile-notification")?.contains(event.target)) popover.classList.remove("open");
    });
    modal.querySelectorAll("[data-close-announcement]").forEach((el) => {
        el.addEventListener("click", () => modal.classList.remove("open"));
    });
}

function openAnnouncementModal(item) {
    ensureNotificationUI();
    const modal = document.getElementById("announcementModal");
    if (!modal) return;
    document.getElementById("announcementModalTitle").textContent = item.title || "Portal Update";
    document.getElementById("announcementModalDate").textContent = announcementDate(item.createdAt);
    document.getElementById("announcementModalMessage").textContent =
        item.message || item.description || "Important information for students.";
    const link = document.getElementById("announcementModalViewAll");
    link.href = item.id
        ? `announcements.html?id=${encodeURIComponent(item.id)}`
        : "announcements.html";
    modal.classList.add("open");
    document.getElementById("portalNotificationPopover")?.classList.remove("open");
}

function notificationReadKey() {
    return `lmsReadNotifications_${studentId || "guest"}`;
}

function getReadNotificationIds() {
    try {
        return JSON.parse(localStorage.getItem(notificationReadKey()) || "[]");
    } catch {
        return [];
    }
}

function saveReadNotificationIds(ids) {
    try {
        localStorage.setItem(notificationReadKey(), JSON.stringify(ids.slice(-100)));
    } catch {}
}

function markNotificationsRead(items = null) {
    const current = items || window.__portalNotificationItems || [];
    if (!current.length) return;
    const ids = current.map(x => x.id).filter(Boolean);
    const merged = [...new Set([...getReadNotificationIds(), ...ids])];
    saveReadNotificationIds(merged);
    renderNotificationItems(current);
}

function renderNotificationItems(items) {
    const list = document.getElementById("portalNotificationItems");
    const count = document.getElementById("notificationCount");
    const dot = document.querySelector(".notification-dot");
    if (!list) return;

    window.__portalNotificationItems = items;
    const readIds = new Set(getReadNotificationIds());
    const unreadItems = items.filter(item => !readIds.has(item.id));

    if (count) {
        count.textContent = unreadItems.length > 9 ? "9+" : String(unreadItems.length);
        count.style.display = unreadItems.length ? "grid" : "none";
    }
    if (dot) dot.style.display = unreadItems.length ? "block" : "none";

    if (!items.length) {
        list.innerHTML = '<div class="portal-empty">No new notifications right now.</div>';
        return;
    }

    list.innerHTML = items.map((x) => `
        <button type="button" class="portal-notification-item" data-announcement-id="${esc(x.id)}">
            <span class="portal-notification-item-icon">📢</span>
            <span class="portal-notification-item-copy">
                <strong>${esc(x.title || "Portal Update")}</strong>
                <small>${esc(x.message || x.description || "Important information for students.")}</small>
                <time>${esc(announcementDate(x.createdAt))}</time>
            </span>
        </button>
    `).join("");

    list.querySelectorAll("[data-announcement-id]").forEach((button) => {
        button.addEventListener("click", () => {
            const item = items.find((x) => x.id === button.dataset.announcementId);
            if (item) openAnnouncementModal(item);
        });
    });
}

function loadLatestMonthlyPaper(studentData = {}) {
    const cohort = resolveDashboardCohort(studentData);
    // Monthly TOP Ranking Papers are assigned to the A/L 2027 cohort only.
    if (cohort.key !== "al2027") return;
    try {
        onSnapshot(collection(db, "monthlyTopRankingPapers"), snapshot => {
            const items = snapshot.docs
                .map(d => ({id:d.id, ...d.data()}))
                .filter(x => x.published !== false)
                .sort((a,b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));

            const latest = items[0];
            if (!latest) return;

            const month = String(latest.month || "").charAt(0).toUpperCase() + String(latest.month || "").slice(1);
            const number = String(latest.paperNumber || 1).padStart(2, "0");
            const title = document.getElementById("modelPapersTitle");
            const description = document.getElementById("modelPapersDescription");
            const link = document.querySelector("#modelPapersCard .material-link");

            if (title) title.textContent = "🏆 Top Ranking Model";
            if (description) description.textContent = `${month} ${latest.year || ""} • Paper ${number}`;
            if (link) {
                link.innerHTML = "Explore Top Ranking Model <span>→</span>";
                link.href = "al-2027/model-papers.html";
            }
        }, error => {
            console.info("Monthly paper dashboard listener unavailable.", error);
        });
    } catch (error) {
        console.info("Monthly paper dashboard listener could not start.", error);
    }
}

function announcementCategory(item) {
    const explicit = String(item.category || item.type || item.announcementType || "").toLowerCase().trim();
    if (explicit.includes("result")) return "results";
    if (explicit.includes("important") || explicit.includes("urgent")) return "important";

    const text = String(item.title || "") + " " + String(item.message || item.description || "");
    if (/result|results|marks|mark sheet|rank|ranking|exam result|performance/i.test(text)) return "results";
    if (/important|urgent|deadline|notice|must read|attention|exam|paper release|answer release/i.test(text)) return "important";
    return "all";
}

let dashboardAnnouncementFilter = "all";

function getDashboardAnnouncementItems(items) {
    if (dashboardAnnouncementFilter === "all") return items;
    return items.filter((item) => announcementCategory(item) === dashboardAnnouncementFilter);
}

function renderDashboardAnnouncements(items) {
    const list = document.getElementById("dashboardAnnouncementSummary") || document.getElementById("portalNotificationList");
    if (!list) return;

    const filtered = getDashboardAnnouncementItems(items);

    if (!filtered.length) {
        list.innerHTML = '<div class="portal-empty">No announcements in this category right now.</div>';
        return;
    }

    list.innerHTML = filtered.map((item) => {
        const category = announcementCategory(item);
        const label = category === "results" ? "RESULTS" : category === "important" ? "IMPORTANT" : "ANNOUNCEMENT";
        const icon = category === "results" ? "📊" : category === "important" ? "⚡" : "📢";
        return `
            <button type="button" class="portal-notice dashboard-announcement-item" data-dashboard-announcement-id="${esc(item.id)}">
                <span class="portal-notice-icon">${icon}</span>
                <span>
                    <strong>${esc(item.title || "Portal Update")} <em class="dashboard-announcement-category">${label}</em></strong>
                    <p>${esc(item.message || item.description || "Important information for students.")}</p>
                    <time>${esc(announcementDate(item.createdAt))}</time>
                </span>
                <b class="dashboard-announcement-arrow">›</b>
            </button>
        `;
    }).join("");

    list.querySelectorAll("[data-dashboard-announcement-id]").forEach((button) => {
        button.addEventListener("click", () => {
            const item = items.find((x) => x.id === button.dataset.dashboardAnnouncementId);
            if (item) openAnnouncementModal(item);
        });
    });
}

function setupDashboardAnnouncementFilters() {
    const tabs = document.querySelectorAll("[data-announcement-filter]");
    if (!tabs.length || tabs[0].dataset.bound === "1") return;

    tabs.forEach((tab) => {
        tab.dataset.bound = "1";
        tab.addEventListener("click", () => {
            dashboardAnnouncementFilter = tab.dataset.announcementFilter || "all";
            tabs.forEach((item) => {
                const active = item === tab;
                item.classList.toggle("active", active);
                item.setAttribute("aria-selected", active ? "true" : "false");
            });
            renderDashboardAnnouncements(window.__dashboardAnnouncements || []);
        });
    });
}

function loadNotifications(studentData = {}) {
    setupDashboardAnnouncementFilters();
    ensureNotificationUI();

    const list = document.getElementById("portalNotificationItems");
    if (!list) return;

    try {
        onSnapshot(collection(db, "announcements"), (snap) => {
            const items = snap.docs
                .map((d) => ({ id:d.id, ...d.data() }))
                .filter((item) => !["legacy-grade11-top-ranking-results", "legacy-al-answer-release-paper01-september2026"].includes(item.id))
                .filter((item) => announcementMatchesStudent(item, studentData))
                .sort((a,b) => timestampValue(b.createdAt) - timestampValue(a.createdAt));

            // Dashboard keeps the complete active announcement feed and local category filters.
            window.__dashboardAnnouncements = items;
            renderDashboardAnnouncements(items);

            // Header notification popover keeps a compact latest-6 view.
            renderNotificationItems(items.slice(0, 6));
        }, (error) => {
            console.info("Announcements collection is not available yet.", error);
            renderNotificationItems([]);
        });
    } catch (error) {
        console.info("Notification listener could not start.", error);
        renderNotificationItems([]);
    }
}

async function init() {
    injectStyle();
    injectSidebarStyle();
    cleanSidebarAndPlaceLogout();
    buildSections();
    setupNavigation();
    setupQuickLinks();
    // Cohort-specific Study cards are configured by dashboard-home-experience.js.

    // dashboard.js is loaded before this module, so these values are the real live dashboard values.
    animateRealDashboardData();

    if (!studentRef) {
        loadNotifications({});
        return;
    }

    try {
        const snap = await getDoc(studentRef);
        const data = snap.exists() ? snap.data() : {};
        window.__dashboardStudentData = data;
        const cohort = resolveDashboardCohort(data);
        if (cohort.key) document.body.dataset.studentCohort = cohort.key;
        const stats = getTrackedStats(data);
        setupTarget(data, stats);
    } catch (error) {
        console.error("Could not load student enhancement data:", error);
    }

    loadNotifications(window.__dashboardStudentData || {});
    loadLatestMonthlyPaper(window.__dashboardStudentData || {});
}

init();
