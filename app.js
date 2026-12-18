// =====================================================
// STUDENT LOGIN SYSTEM
// =====================================================

import {
    db,
    doc,
    getDoc,
    updateDoc,
    runTransaction
} from "./firebase.js";

import { requireRecoveryCodeSetup } from "./student-recovery-setup.js?v=website-handoff-2";
import { initRecoveryPasswordReset } from "./student-recovery-reset.js?v=3";
import { isStudentOnboardingComplete } from "./student-onboarding.js";
import {
    normalizeStudentId,
    resolveStudentCohort
} from "./student-cohort.js?v=al-routing-20261214";


// =====================================================
// ELEMENTS
// =====================================================

const studentIdInput =
    document.getElementById("studentId");

const passwordInput =
    document.getElementById("password");

const loginBtn =
    document.getElementById("loginBtn");

const msg =
    document.getElementById("msg");

let loginInProgress = false;
let loginRedirecting = false;

function triggerLoginRipple(event) {
    if (!loginBtn) return;

    const bounds = loginBtn.getBoundingClientRect();
    const hasPointer = Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY);
    const x = hasPointer ? event.clientX - bounds.left : bounds.width / 2;
    const y = hasPointer ? event.clientY - bounds.top : bounds.height / 2;

    loginBtn.style.setProperty("--login-ripple-x", x + "px");
    loginBtn.style.setProperty("--login-ripple-y", y + "px");
    loginBtn.classList.remove("is-rippling");
    void loginBtn.offsetWidth;
    loginBtn.classList.add("is-rippling");

    window.setTimeout(() => loginBtn?.classList.remove("is-rippling"), 720);
}

function setLoginProcessingState() {
    if (loginBtn) {
        loginBtn.disabled = true;
        loginBtn.setAttribute("aria-busy", "true");
        loginBtn.setAttribute("aria-label", "Signing in. Please wait.");
        loginBtn.classList.remove("is-success", "is-rippling");
        loginBtn.classList.add("is-processing");
        loginBtn.innerHTML = `
            <span class="login-button-spinner" aria-hidden="true"></span>
            <span class="login-button-label">Signing In...</span>
        `;
    }

    showMessage("Verifying your account securely...", "info");
    msg?.classList.remove("is-login-transition-message");
    msg?.classList.add("is-login-processing-message");
}

function persistInstalledLmsStudentSession() {
    if (!isInstalledLmsApp() || sessionStorage.getItem("loggedIn") !== "true") return;

    const studentId = String(sessionStorage.getItem("studentId") || "").trim();
    if (!studentId) return;

    const record = {
        version: 1,
        studentId,
        studentType: String(sessionStorage.getItem("studentType") || ""),
        studentGrade: String(sessionStorage.getItem("studentGrade") || ""),
        studentName: String(sessionStorage.getItem("studentName") || studentId),
        alYear: String(sessionStorage.getItem("alYear") || "")
    };

    try {
        // Store session metadata only. Never persist passwords or NIC numbers.
        localStorage.setItem("drsandaruwanLmsInstalledSessionV1", JSON.stringify(record));
    } catch (error) {
        console.warn("Could not preserve the installed LMS app session on this device.", error);
    }
}

function showLoginSuccessAndRedirect(
    destination,
    buttonLabel = "Success!",
    statusMessage = "Welcome back! Redirecting to your dashboard..."
) {
    const nextPage = String(destination || "").split(/[?#]/)[0].replace(/^\.\//, "");
    // One dashboard per cohort: separate A/L 2027 / A/L 2028 dashboards
    // (in al-2027/ and al-2028/) and separate Grade 10 / Grade 11 dashboards
    // (in grade-10/ and grade-11/). There is deliberately no root
    // dashboard.html fallback: unknown cohorts stay on the login page with a
    // clear message instead of landing on a 404.
    const dashboardTargets = {
        "dashboard-grade10.html": "./grade-10/dashboard.html?v=lmt-20261129",
        "dashboard-grade11.html": "./grade-11/dashboard.html?v=lmt-20261129",
        "dashboard-al2027.html": "./al-2027/dashboard.html?v=lmt-20261129",
        "dashboard-al2028.html": "./al-2028/dashboard.html?v=lmt-20261129"
    };
    const isDashboardPage = Object.prototype.hasOwnProperty.call(dashboardTargets, nextPage);
    if (isDashboardPage) persistInstalledLmsStudentSession();

    loginRedirecting = true;
    if (loginBtn) {
        loginBtn.disabled = true;
        loginBtn.removeAttribute("aria-busy");
        loginBtn.setAttribute("aria-label", buttonLabel + ". Redirecting.");
        loginBtn.classList.remove("is-processing", "is-rippling");
        loginBtn.classList.add("is-success");
        loginBtn.innerHTML = `
            <span class="login-success-check" aria-hidden="true">✓</span>
            <span class="login-button-label">${buttonLabel}</span>
        `;
    }
    showMessage(statusMessage, "success");
    msg?.classList.remove("is-login-processing-message");
    msg?.classList.add("is-login-transition-message");

    const target = isDashboardPage ? dashboardTargets[nextPage] : destination;
    window.setTimeout(() => {
        if (!isDashboardPage || isInstalledLmsApp()) {
            window.location.replace(target);
            return;
        }

        // Read the Super Admin's live Firestore setting on each successful login.
        // If the setting document has not been created yet, the popup defaults to ON.
        void (async () => {
            let promptEnabled = true;
            try {
                const settingSnapshot = await getDoc(doc(db, "appSettings", "studentAppInstallPrompt"));
                if (settingSnapshot.exists()) {
                    promptEnabled = settingSnapshot.data()?.enabled !== false;
                }
            } catch (error) {
                console.warn("Could not read the live app install prompt setting; using the default ON state.", error);
            }

            if (promptEnabled) {
                showMandatoryOptionalInstallChoice(() => window.location.replace(target));
            } else {
                window.location.replace(target);
            }
        })();
    }, 700);
}

// Install modal styles — new login design language (black / lime #a0ff1a).
// Injected once; the modal markup below uses these classes.
const LMS_INSTALL_MODAL_CSS = `/* LMS install modal — new login design language (black / lime #a0ff1a). */
#lmsPostLoginInstallPrompt,.lms-install-modal-backdrop{position:fixed;inset:0;z-index:999999;display:grid;place-items:center;padding:20px;background:radial-gradient(640px 420px at 50% 28%,rgba(160,255,26,.10),transparent 70%),rgba(0,0,0,.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);font-family:"Archivo",Arial,sans-serif}
.lms-install-modal-backdrop{z-index:10000}
.lms-im-card,.lms-install-modal{position:relative;width:min(440px,100%);max-height:94svh;overflow:auto;padding:30px 28px 24px;border:0;border-radius:28px;background:linear-gradient(160deg,rgba(18,18,18,.94),rgba(3,3,3,.96));color:#f2f7ec;text-align:center;box-shadow:0 50px 110px rgba(0,0,0,.7),0 0 120px rgba(160,255,26,.12);will-change:transform;animation:lmsImPin .8s cubic-bezier(.2,.8,.2,1) both}
@property --lmsImA{syntax:"<angle>";initial-value:0deg;inherits:false}
.lms-im-card::before,.lms-install-modal::before{content:"";position:absolute;inset:0;border-radius:28px;padding:1.5px;z-index:-1;background:conic-gradient(from var(--lmsImA),transparent 0 55%,#a0ff1a 75%,#eaffb8 82%,#a0ff1a 88%,transparent 100%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;animation:lmsImAng 5s linear infinite}
.lms-im-card::after,.lms-install-modal::after{content:"";position:absolute;inset:0;border-radius:28px;z-index:-1;box-shadow:inset 0 0 0 1px rgba(160,255,26,.18)}
@keyframes lmsImAng{to{--lmsImA:360deg}}
@keyframes lmsImPin{from{opacity:0;transform:translateY(40px) scale(.97)}to{opacity:1;transform:none}}
.lms-im-close,.lms-install-close{position:absolute;top:14px;right:14px;z-index:2;width:36px;height:36px;border:1px solid rgba(255,255,255,.12);border-radius:50%;background:rgba(255,255,255,.06);color:#d8d8d8;font-size:22px;line-height:1;cursor:pointer;display:grid;place-items:center;transition:border-color .25s,color .25s}
.lms-im-close:hover,.lms-install-close:hover{border-color:#a0ff1a;color:#a0ff1a}
.lms-im-art,.lms-install-art{position:relative;height:132px;display:grid;place-items:center;margin:2px 0 14px}
.lms-im-art::before,.lms-install-art::before{content:"";position:absolute;width:230px;height:230px;border-radius:50%;background:radial-gradient(circle,rgba(160,255,26,.20),transparent 65%);filter:blur(8px);animation:lmsImHalo 2.4s ease-in-out infinite}
@keyframes lmsImHalo{0%,100%{opacity:.55;transform:scale(.92)}50%{opacity:1;transform:scale(1.08)}}
.lms-im-phone,.lms-install-phone{position:relative;width:82px;height:124px;padding:12px 8px;border:2px solid rgba(160,255,26,.35);border-radius:18px;background:linear-gradient(145deg,#101a32,#050505);transform:rotate(-6deg);box-shadow:0 16px 40px rgba(0,0,0,.5),0 0 32px rgba(160,255,26,.22),0 0 70px rgba(160,255,26,.12);animation:lmsImFloat 6s ease-in-out infinite,lmsImGlow 2.4s ease-in-out infinite}
@keyframes lmsImGlow{0%,100%{box-shadow:0 16px 40px rgba(0,0,0,.5),0 0 32px rgba(160,255,26,.22),0 0 70px rgba(160,255,26,.12)}50%{box-shadow:0 16px 40px rgba(0,0,0,.5),0 0 54px rgba(160,255,26,.5),0 0 120px rgba(160,255,26,.3)}}
@keyframes lmsImFloat{0%,100%{transform:rotate(-6deg) translateY(0)}50%{transform:rotate(-6deg) translateY(-7px)}}
.lms-im-logo,.lms-install-appicon{width:52px;height:52px;margin:2px auto 10px;display:block;border-radius:13px;box-shadow:0 0 24px rgba(160,255,26,.35)}
.lms-im-phone i,.lms-install-phone i{display:block;height:4px;margin:7px 3px;border-radius:5px;background:rgba(160,255,26,.28)}
.lms-im-eyebrow,.lms-install-eyebrow{font:700 10px "JetBrains Mono",monospace;letter-spacing:.22em;text-transform:uppercase;color:#a0ff1a}
.lms-im-title,.lms-install-modal h2{margin:12px 0 10px;font:800 26px/1.2 "Archivo",Arial,sans-serif;letter-spacing:-.5px;color:#f2f7ec}
.lms-im-title span,.lms-install-modal h2 span{color:#a0ff1a}
.lms-im-desc,.lms-install-description{max-width:330px;margin:0 auto;color:#b0b0b0;font-size:13px;line-height:1.6}
.lms-im-benefits,.lms-install-benefits{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin:18px 0;color:#f2f7ec;font-size:11px;font-weight:700}
.lms-im-benefits span,.lms-install-benefits span{padding:8px 12px;border:1px solid rgba(160,255,26,.24);border-radius:30px;background:rgba(160,255,26,.05)}
.lms-im-benefits span b,.lms-install-benefits span b{color:#a0ff1a;font-weight:800}
.lms-im-help,.lms-install-help{margin:10px 0 0;color:#d9e7ef;font-size:12px;line-height:1.5}
.lms-im-help:empty,.lms-install-help:empty{display:none}
.lms-im-primary,.lms-install-primary{position:relative;overflow:hidden;width:100%;min-height:54px;margin-top:10px;border:0;border-radius:15px;background:#a0ff1a;color:#071000;font-size:15px;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 14px 34px rgba(160,255,26,.22);transition:transform .25s,box-shadow .25s}
.lms-im-primary:hover,.lms-install-primary:hover{transform:translateY(-2px);box-shadow:0 18px 44px rgba(160,255,26,.4)}
.lms-im-primary::after,.lms-install-primary::after{content:"";position:absolute;top:0;left:-60%;width:40%;height:100%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.7),transparent);transform:skewX(-20deg);animation:lmsImShine 3.2s ease-in-out 2s infinite}
@keyframes lmsImShine{0%{left:-60%}35%,100%{left:140%}}
.lms-im-primary:disabled,.lms-install-primary:disabled{opacity:.65;cursor:wait}
.lms-im-primary:focus-visible,.lms-install-primary:focus-visible,.lms-im-later:focus-visible,.lms-install-later:focus-visible,.lms-im-close:focus-visible,.lms-install-close:focus-visible{outline:3px solid #a0ff1a;outline-offset:3px}
.lms-im-later,.lms-install-later{width:100%;min-height:52px;margin-top:10px;border:1px solid rgba(255,255,255,.14);border-radius:15px;background:rgba(255,255,255,.03);color:#f2f7ec;font-size:14px;font-weight:800;cursor:pointer;transition:border-color .25s,color .25s}
.lms-im-later:hover,.lms-install-later:hover{border-color:#a0ff1a;color:#a0ff1a}
.lms-im-footnote,.lms-install-footnote{margin-top:16px;color:#7a7a7a;font:500 10px "JetBrains Mono",monospace;letter-spacing:.08em}
@media(max-width:420px){.lms-im-card,.lms-install-modal{padding:26px 20px 20px}.lms-im-title,.lms-install-modal h2{font-size:22px}}
@media(prefers-reduced-motion:reduce){.lms-im-card,.lms-install-modal,.lms-im-phone,.lms-install-phone,.lms-im-art::before,.lms-install-art::before,.lms-im-primary::after,.lms-install-primary::after,.lms-im-card::before,.lms-install-modal::before{animation:none!important}.lms-im-card,.lms-install-modal{opacity:1!important;transform:none!important}}`;

function ensureLmsInstallModalStyles() {
    if (document.getElementById("lmsInstallModalStyles")) return;
    const style = document.createElement("style");
    style.id = "lmsInstallModalStyles";
    style.textContent = LMS_INSTALL_MODAL_CSS;
    document.head.appendChild(style);
}

function showMandatoryOptionalInstallChoice(onContinue) {
    if (isInstalledLmsApp()) { onContinue(); return; }

    ensureLmsInstallModalStyles();

    const backdrop = document.createElement("div");
    backdrop.id = "lmsPostLoginInstallPrompt";
    backdrop.className = "lms-im-backdrop";
    backdrop.innerHTML = `
      <section class="lms-im-card" role="dialog" aria-modal="true" aria-labelledby="lmsPostInstallTitle">
        <button id="lmsPostInstallClose" class="lms-im-close" type="button" aria-label="Close">×</button>
        <div class="lms-im-art"><div class="lms-im-phone"><img class="lms-im-logo" src="./icons/dr-sandaruwan-lms-app.svg?v=1" alt="Dr. Sandaruwan LMS"><i></i><i></i></div></div>
        <div class="lms-im-eyebrow">YOUR LEARNING SPACE</div>
        <h2 id="lmsPostInstallTitle" class="lms-im-title">Install the Dr. Sandaruwan <span>LMS App?</span></h2>
        <p class="lms-im-desc">Get faster access to your learning dashboard with an app-like experience.</p>
        <div class="lms-im-benefits"><span><b>✓</b> Faster access</span><span><b>✓</b> Learning updates</span><span><b>✓</b> Study materials</span></div>
        <p id="lmsPostInstallHelp" class="lms-im-help" role="status" aria-live="polite"></p>
        <button id="lmsPostInstallNow" class="lms-im-primary" type="button">Install App</button>
        <button id="lmsPostInstallLater" class="lms-im-later" type="button">Maybe Later</button>
        <div class="lms-im-footnote">You can continue using the website anytime.</div>
      </section>
      </section>`;
    const finish = () => { backdrop.remove(); onContinue(); };
    backdrop.querySelector("#lmsPostInstallLater").addEventListener("click", finish);
    backdrop.querySelector("#lmsPostInstallClose").addEventListener("click", finish);
    backdrop.addEventListener("click", (event) => { if (event.target === backdrop) finish(); });
    backdrop.querySelector("#lmsPostInstallNow").addEventListener("click", async () => {
        const help = backdrop.querySelector("#lmsPostInstallHelp");
        const installButton = backdrop.querySelector("#lmsPostInstallNow");
        const promptEvent = window.lmsDeferredInstallPrompt || null;
        if (promptEvent) {
            installButton.disabled = true;
            try {
                await promptEvent.prompt();
                await promptEvent.userChoice;
                window.lmsDeferredInstallPrompt = null;
                finish();
            } catch (error) {
                console.warn("LMS installation prompt unavailable:", error);
                help.textContent = "Open your browser menu and choose Install app or Add to Home screen.";
                installButton.disabled = false;
                installButton.textContent = "Continue to LMS";
                installButton.onclick = finish;
            }
            return;
        }
        const ua = navigator.userAgent || "";
        const isApple = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        const isMac = !isApple && /macintosh|mac os x/i.test(ua);
        help.textContent = isApple
            ? "In Safari, tap Share → Add to Home Screen → Add."
            : isMac
                ? "In Safari, choose Share → Add to Dock. In Chrome or Edge, use the Install icon in the address bar or browser menu."
                : "In Microsoft Edge or Chrome, open the browser menu and choose Apps → Install this site as an app (or Install app).";
        installButton.textContent = "Continue to LMS";
        installButton.onclick = finish;
    });
    document.body.appendChild(backdrop);
    backdrop.querySelector("#lmsPostInstallNow").focus();
}


// =====================================================
// SHOW MESSAGE
// =====================================================

function showMessage(message, type = "error") {

    if (!msg) {
        return;
    }

    msg.textContent = message;

    msg.style.color = type === "success"
        ? "#16a34a"
        : type === "info"
            ? "#8b9cff"
            : "#f87171";
}


// Limit stalled Firestore reads so the login button cannot appear frozen
// indefinitely on a slow mobile connection.
function getStudentDocumentWithTimeout(studentRef, timeoutMs = 15000) {
    let timeoutId;
    const timeoutPromise = new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => {
            const error = new Error("Student lookup timed out.");
            error.code = "login/timeout";
            reject(error);
        }, timeoutMs);
    });

    return Promise.race([
        getDoc(studentRef),
        timeoutPromise
    ]).finally(() => {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    });
}



const MAX_FAILED_LOGIN_ATTEMPTS = 2;
const ACCOUNT_SUPPORT_NUMBERS = ["94779011780", "94777771498"];

function isStudentAccountLocked(data) {
    return data?.accountLocked === true;
}

function showAccountLockedMessage(studentId) {
    if (!msg) return;
    msg.replaceChildren();
    msg.style.display = "block";
    msg.style.color = "#f87171";
    msg.style.lineHeight = "1.55";

    const heading = document.createElement("strong");
    heading.textContent = "🔒 Your account is locked";
    heading.style.display = "block";
    heading.style.marginBottom = "6px";

    const detail = document.createElement("span");
    detail.textContent = "There were 2 incorrect password attempts. Please contact an administrator and request an account release.";
    detail.style.display = "block";

    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.flexWrap = "wrap";
    actions.style.gap = "8px";
    actions.style.marginTop = "12px";

    const requestText = "Hello, my Student Assessment Portal account is locked after 2 incorrect password attempts. Student ID: " +
        studentId + ". Please verify my identity and help release my account. I have not included my password.";

    ACCOUNT_SUPPORT_NUMBERS.forEach((number, index) => {
        const link = document.createElement("a");
        link.href = "https://wa.me/" + number + "?text=" + encodeURIComponent(requestText);
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "WhatsApp Admin " + (index + 1);
        link.style.display = "inline-flex";
        link.style.padding = "9px 12px";
        link.style.borderRadius = "9px";
        link.style.background = "#16a34a";
        link.style.color = "#ffffff";
        link.style.fontWeight = "800";
        link.style.fontSize = "12px";
        link.style.textDecoration = "none";
        actions.appendChild(link);
    });

    msg.append(heading, detail, actions);
}

async function recordFailedLoginAttempt(studentRef, enteredPassword) {
    return runTransaction(db, async transaction => {
        const latestSnapshot = await transaction.get(studentRef);
        if (!latestSnapshot.exists()) {
            return { locked: false, attempts: 0, passwordChanged: false };
        }
        const latestData = latestSnapshot.data() || {};
        if (isStudentAccountLocked(latestData)) {
            return {
                locked: true,
                attempts: Number(latestData.failedLoginAttempts || MAX_FAILED_LOGIN_ATTEMPTS),
                passwordChanged: false
            };
        }
        if (String(latestData.password ?? "").trim() === enteredPassword) {
            return { locked: false, attempts: 0, passwordChanged: true };
        }
        const attempts = Math.max(0, Number(latestData.failedLoginAttempts || 0)) + 1;
        const locked = attempts >= MAX_FAILED_LOGIN_ATTEMPTS;
        transaction.update(studentRef, {
            failedLoginAttempts: attempts,
            accountLocked: locked,
            accountLockedAt: locked ? Date.now() : null
        });
        return { locked, attempts, passwordChanged: false };
    });
}

async function verifySuccessfulLogin(studentRef, enteredPassword) {
    // Re-read the student record to catch a password change or account lock
    // that happened after the initial lookup. Do not require a Firestore write
    // transaction to authenticate: some student roles are read-only by rules.
    const latestSnapshot = await getStudentDocumentWithTimeout(studentRef, 12000);
    if (!latestSnapshot.exists()) return { ok: false, locked: false };
    const latestData = latestSnapshot.data() || {};
    if (isStudentAccountLocked(latestData)) return { ok: false, locked: true };
    if (String(latestData.password ?? "").trim() !== enteredPassword) {
        return { ok: false, locked: false };
    }
    return { ok: true, locked: false, data: latestData };
}

// =====================================================
// DETECT STUDENT TYPE
// Shared cohort routing lives in student-cohort.js: the explicit A/L 2028
// numeric ID list, 26xxx Grade 11, 27xxx Grade 10, A27/A28, legacy numeric
// A/L IDs, and every other five-digit ID -> A/L 2027.
// =====================================================

function detectStudentType(studentId, data = {}) {
    return resolveStudentCohort(studentId, data).type;
}


// =====================================================
// GET GRADE NAME
// =====================================================

function getGradeName(type) {

    if (
        type === "grade10"
    ) {

        return "Grade 10";

    }


    if (
        type === "grade11"
    ) {

        return "Grade 11";

    }


    if (
        type === "al"
    ) {

        return "Advanced Level";

    }


    return "Student";
}


// =====================================================
// SAVE SESSION
// =====================================================

function saveStudentSession(
    studentId,
    studentType,
    gradeName,
    data,
    cohort = resolveStudentCohort(studentId, data)
) {

    sessionStorage.setItem(
        "loggedIn",
        "true"
    );


    sessionStorage.setItem(
        "studentId",
        studentId
    );


    sessionStorage.setItem(
        "studentType",
        studentType
    );


    sessionStorage.setItem(
        "studentGrade",
        gradeName
    );

    // Keep the programme year with the login session so every LMS page uses
    // the correct A/L cohort, including numeric admission IDs.
    const sessionAlYear = cohort.type === "al" ? cohort.alYear : "";
    if (sessionAlYear) {
        sessionStorage.setItem("alYear", sessionAlYear);
    } else {
        sessionStorage.removeItem("alYear");
    }

    const studentName =
        data?.fullName ||
        data?.name ||
        data?.studentName ||
        data?.displayName ||
        "Student";


    sessionStorage.setItem(
        "studentName",
        studentName
    );


    if (
        data?.nicNumber
    ) {

        sessionStorage.setItem(
            "studentNIC",
            String(data.nicNumber)
        );

    }

}


// =====================================================
// CLEAR PASSWORD CHANGE SESSION
// =====================================================

function clearPasswordChangeSession() {

    sessionStorage.removeItem(
        "mustChangePassword"
    );

    sessionStorage.removeItem(
        "passwordChangeRequired"
    );

}


function isInstalledLmsApp() {
    return (
        (typeof window.matchMedia === "function" &&
            window.matchMedia("(display-mode: standalone)").matches) ||
        navigator.standalone === true
    );
}

// =====================================================
// INSTALLED LMS APP USAGE TRACKING
// =====================================================
// Count a student once when they successfully sign in while the
// LMS is running as an installed standalone web app. This is an
// app-use indicator, not a store-verified download receipt.
// =====================================================

function getInstalledAppUsageFields(studentData, studentType) {
    const isStandaloneApp = isInstalledLmsApp();

    if (!isStandaloneApp) {
        return {};
    }

    const userAgent = String(navigator.userAgent || "");
    const platform = String(navigator.platform || "");
    const isAppleMobile =
        /iphone|ipad|ipod/i.test(userAgent) ||
        (platform === "MacIntel" && navigator.maxTouchPoints > 1);

    let appPlatform = "other";
    if (/android/i.test(userAgent)) {
        appPlatform = "android";
    } else if (isAppleMobile) {
        appPlatform = "apple-mobile";
    } else if (/macintosh|mac os x/i.test(userAgent)) {
        appPlatform = "mac";
    }

    const now = Date.now();
    const previousFirstLogin = Number(studentData?.lmsAppFirstLoginAt || 0);

    return {
        lmsAppFirstLoginAt:
            Number.isFinite(previousFirstLogin) && previousFirstLogin > 0
                ? previousFirstLogin
                : now,
        lmsAppLastLoginAt: now,
        lmsAppFirstPlatform:
            String(studentData?.lmsAppFirstPlatform || appPlatform),
        lmsAppLastPlatform: appPlatform,
        lmsAppCategory: String(studentType || "unknown")
    };
}


// =====================================================
// LOGIN
// =====================================================

async function loginStudent() {

    if (loginInProgress || loginRedirecting) return;

    const studentId =
        normalizeStudentId(
            studentIdInput?.value
        );


    const password =
        String(
            passwordInput?.value || ""
        ).trim();


    // =================================================
    // VALIDATION
    // =================================================

    if (!studentId) {

        showMessage(
            "Please enter your Student ID."
        );

        studentIdInput?.focus();

        return;
    }


    if (!password) {

        showMessage(
            "Please enter your password."
        );

        passwordInput?.focus();

        return;
    }


    if (navigator.onLine === false) {
        showMessage("You appear to be offline. Check your mobile data or Wi-Fi and try again.");
        return;
    }

    loginInProgress = true;

    // Close the mobile keyboard before showing the in-progress state.
    if (document.activeElement === studentIdInput || document.activeElement === passwordInput) {
        document.activeElement.blur();
    }

    // =================================================
    // BUTTON LOADING
    // =================================================

    setLoginProcessingState();


    try {

        // =============================================
        // FIRESTORE STUDENT DOCUMENT
        // =============================================

        const studentRef =
            doc(
                db,
                "students",
                studentId
            );


        const studentSnap = await getStudentDocumentWithTimeout(studentRef, 15000);


        // =============================================
        // STUDENT NOT FOUND
        // =============================================

        if (
            !studentSnap.exists()
        ) {

            showMessage(
                "Invalid Student ID or password."
            );

            return;

        }


        const data =
            studentSnap.data();

        if (isStudentAccountLocked(data)) {
            showAccountLockedMessage(studentId);
            return;
        }


        // =============================================
        // PASSWORD CHECK
        // =============================================

        const storedPassword =
            String(
                data?.password ?? ""
            );


        if (
            storedPassword !== password
        ) {
            const attemptResult = await recordFailedLoginAttempt(studentRef, password);
            if (attemptResult.locked) {
                showAccountLockedMessage(studentId);
                return;
            }
            if (attemptResult.passwordChanged) {
                showMessage("Your password has changed. Please enter the current password again.");
                return;
            }
            const remaining = Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - attemptResult.attempts);
            showMessage(
                "Invalid Student ID or password. " +
                attemptResult.attempts + " of " + MAX_FAILED_LOGIN_ATTEMPTS +
                " attempts used. " + remaining + " remaining."
            );
            return;
        }


        // =============================================
        // ARCHIVED ACCOUNT GATE
        // Past-batch records archived by the Super Admin
        // (archived === true, e.g. Grade 11 Past Student
        // Records) can never sign in again — regardless
        // of the cohort login-block toggle, so turning
        // that block off for a new batch does not let
        // the old batch back in. Runs only after the
        // password is verified, before any session.
        // =============================================

        if (data?.archived === true) {
            msg?.classList.remove("is-login-processing-message", "is-login-transition-message");
            showMessage("Grade 11 LMS access has ended. Thank you!");
            return;
        }


        // =============================================
        // DETECT CATEGORY
        // =============================================

        const cohort =
            resolveStudentCohort(
                studentId,
                data
            );

        const studentType = cohort.type;


        const gradeName =
            getGradeName(
                studentType
            );


        // =============================================
        // UNKNOWN CATEGORY
        // =============================================

        if (
            studentType === "unknown" || !cohort.dashboardPath
        ) {

            showMessage(
                "Unable to determine your student category. Please contact the System Administrator."
            );

            return;

        }


        // =============================================
        // GRADE 11 LOGIN HOLD
        // Grade 11 students (26000 series) have finished
        // the O/L course. When the Super Admin switches
        // the hold on (Firestore doc appSettings/
        // grade11LoginDisabled, field grade11LoginDisabled
        // = true), they can no longer sign in. Their
        // Firestore student records are NOT changed and
        // the hold can be switched off again at any time.
        // Absent doc / false / unreadable = login allowed
        // (safe default: merging this code alone changes
        // nothing). This runs only after the password is
        // verified and the cohort resolved to grade11,
        // and before any session is created.
        // =============================================

        if (
            studentType === "grade11"
        ) {

            let grade11LoginDisabled = false;

            try {
                const grade11LoginSetting = await getDoc(doc(db, "appSettings", "grade11LoginDisabled"));
                if (grade11LoginSetting.exists()) {
                    grade11LoginDisabled = grade11LoginSetting.data()?.grade11LoginDisabled === true;
                }
            } catch (error) {
                console.warn("Could not read the Grade 11 login hold setting; allowing login.", error);
            }

            if (grade11LoginDisabled) {
                msg?.classList.remove("is-login-processing-message", "is-login-transition-message");
                showMessage("Grade 11 LMS access has ended. Thank you!");
                return;
            }

        }


        // =============================================
        // SAVE SESSION
        // =============================================

        const verifiedLogin = await verifySuccessfulLogin(studentRef, password);
        if (verifiedLogin.locked) {
            showAccountLockedMessage(studentId);
            return;
        }
        if (!verifiedLogin.ok) {
            showMessage("Your password or account details changed. Please try again.");
            return;
        }

        const loginStudentData = verifiedLogin.data || data;

        // Recovery Code setup is a one-time account-security step only.
        // It must never require installing the app or block website dashboard access.
        await requireRecoveryCodeSetup(studentRef, studentId, loginStudentData);

        saveStudentSession(
            studentId,
            studentType,
            gradeName,
            loginStudentData,
            cohort
        );


        // Do not make the student wait for this secondary presence write.
        // The dashboard updates lastActiveAt as soon as it loads.
        void updateDoc(studentRef, {
            lastActiveAt: Date.now(),
            failedLoginAttempts: 0,
            lastSuccessfulLoginAt: Date.now(),
            ...getInstalledAppUsageFields(loginStudentData, studentType)
        }).catch((activeError) => {
            // Login must continue even when activity metadata is read-only for
            // this student role. Authentication has already been verified.
            console.warn("Optional login activity update failed:", activeError?.code || activeError);
        });


        // =================================================
        // CONSOLE DEBUG
        // =================================================

        console.log(
            "================================"
        );

        console.log(
            "LOGIN SUCCESS"
        );

        console.log(
            "Student ID:",
            studentId
        );

        console.log(
            "Student Type:",
            studentType
        );

        console.log(
            "Grade:",
            gradeName
        );

        console.log(
            "Must Change Password:",
            data?.mustChangePassword
        );

        console.log(
            "Profile Completed:",
            data?.profileCompleted
        );

        console.log(
            "Registration Completed:",
            data?.registrationCompleted
        );

        console.log(
            "================================"
        );


        // =================================================
        // MANDATORY STUDENT ONBOARDING
        // =================================================

        if (!isStudentOnboardingComplete(loginStudentData)) {
            clearPasswordChangeSession();
            showLoginSuccessAndRedirect(
                "student-registration.html",
                "Verified!",
                "Account verified. Opening your student registration..."
            );

            return;
        }


        // =================================================
        // A/L STUDENT
        // =================================================

        if (
            studentType === "al"
        ) {

            /*
                A/L students use the A/L registration page
                when first registration is incomplete.
            */

            // =========================================
            // A/L COMPLETED
            // Route each A/L student to their own year dashboard
            // (alYear was saved into the session by saveStudentSession).
            // Unknown years were stopped above with a clear message.
            // =========================================

            clearPasswordChangeSession();

            showLoginSuccessAndRedirect(
                cohort.alYear === "2027" ? "dashboard-al2027.html"
                    : "dashboard-al2028.html",
                "Success!",
                "Welcome back! Redirecting to your dashboard..."
            );


            return;

        }


        // =================================================
        // GRADE 10 / GRADE 11
        // MUST CHANGE PASSWORD
        // =================================================

        if (
            (
                studentType === "grade10" ||
                studentType === "grade11"
            ) &&
            data?.mustChangePassword === true
        ) {

            sessionStorage.setItem(
                "mustChangePassword",
                "true"
            );


            sessionStorage.setItem(
                "passwordChangeRequired",
                "true"
            );


            showLoginSuccessAndRedirect(
                "change-password.html?id=" + encodeURIComponent(studentId),
                "Verified!",
                "Account verified. Opening your secure password update..."
            );


            return;

        }


        // =================================================
        // GRADE 10 / GRADE 11 NORMAL LOGIN
        // Route each student to their own cohort dashboard.
        // =================================================

        if (
            studentType === "grade10" ||
            studentType === "grade11"
        ) {

            clearPasswordChangeSession();

            showLoginSuccessAndRedirect(
                studentType === "grade10" ? "dashboard-grade10.html" : "dashboard-grade11.html",
                "Success!",
                "Welcome back! Redirecting to your dashboard..."
            );


            return;

        }


        // =================================================
        // FALLBACK
        // Unreachable for recognised cohorts (unknown cohorts return above),
        // but never redirect to the deleted root dashboard.html.
        // =================================================

        clearPasswordChangeSession();
        showMessage(
            "Unable to determine your student category. Please contact the System Administrator."
        );

    }
    catch (error) {

        console.error(
            "Student login error:",
            error
        );


        msg?.classList.remove("is-login-processing-message", "is-login-transition-message");
        const errorCode = String(error?.code || "");
        if (errorCode === "login/timeout" || ["unavailable", "deadline-exceeded", "network-request-failed", "internal"].includes(errorCode)) {
            showMessage("The connection is taking too long. Check your mobile data or Wi-Fi, then try again.");
        } else if (navigator.onLine === false) {
            showMessage("You appear to be offline. Check your mobile data or Wi-Fi and try again.");
        } else if (errorCode === "permission-denied") {
            showMessage("Your login details could not be verified because the student database denied access. Please contact the administrator and share error code: permission-denied.");
        } else {
            console.error("Student login failure details:", { code: errorCode || "unknown", message: String(error?.message || "No error message") });
            showMessage("Unable to sign in (" + (errorCode || "unknown error") + "). Please check your Student ID and password, then contact the administrator if it continues.");
        }

    }
    finally {

        loginInProgress = false;

        if (loginBtn && !loginRedirecting) {

            loginBtn.disabled = false;
            loginBtn.removeAttribute("aria-busy");
            loginBtn.removeAttribute("aria-label");
            loginBtn.classList.remove("is-processing", "is-success", "is-rippling");

            loginBtn.innerHTML = `
                <span>
                    Sign In
                </span>

                <span class="login-arrow">
                    →
                </span>
            `;

        }

    }

}


// =====================================================
// SIGN IN BUTTON
// =====================================================

if (loginBtn) {

    loginBtn.addEventListener("click", triggerLoginRipple);

    loginBtn.addEventListener(
        "click",
        loginStudent
    );

}


// =====================================================
// ENTER KEY LOGIN
// =====================================================

if (studentIdInput) {

    studentIdInput.addEventListener(
        "keydown",
        (event) => {

            if (
                event.key === "Enter"
            ) {

                event.preventDefault();

                triggerLoginRipple();
                loginStudent();

            }

        }
    );

}


if (passwordInput) {

    passwordInput.addEventListener(
        "keydown",
        (event) => {

            if (
                event.key === "Enter"
            ) {

                event.preventDefault();

                triggerLoginRipple();
                loginStudent();

            }

        }
    );

}


// =====================================================
// CLEAR MESSAGE
// =====================================================

if (studentIdInput) {

    studentIdInput.addEventListener(
        "input",
        () => {

            if (msg) {
                msg.textContent = "";
                msg.style.display = "";
            }

        }
    );

}


if (passwordInput) {

    passwordInput.addEventListener(
        "input",
        () => {

            if (msg) {
                msg.textContent = "";
                msg.style.display = "";
            }

        }
    );

}


// =====================================================
initRecoveryPasswordReset();

// STARTUP LOG
// =====================================================

console.log(
    "========================================"
);

console.log(
    "Student Assessment Portal Login"
);

console.log(
    "Grade 11: 26000 - 26999"
);

console.log(
    "Grade 10: 27000 - 27999"
);

console.log(
    "A/L: A27000 - A29999"
);

console.log(
    "A/L Registration: ENABLED"
);

console.log(
    "Grade 10/11 Password Change: ENABLED"
);

console.log(
    "========================================"
);