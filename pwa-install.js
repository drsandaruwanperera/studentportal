(() => {
  "use strict";

  const isStandalone = () =>
    (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) ||
    navigator.standalone === true;

  // Mark the installed PWA explicitly so app-only layout safeguards can
  // be applied without changing the normal browser website.
  if (isStandalone()) {
    document.documentElement.classList.add("installed-lms-app");
    document.documentElement.dataset.lmsDisplayMode = "standalone";
  }

  // Opening the installed LMS clears its Home Screen unread badge.
  // The service worker also clears the persisted unread IDs so new pushes
  // can start a fresh badge count after the student returns to the app.
  const clearLmsHomeScreenBadge = () => {
    if (!isStandalone()) return;
    try {
      if (typeof navigator.clearAppBadge === "function") {
        navigator.clearAppBadge().catch(() => {});
      }
    } catch (_) {}

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then((registration) => {
        const worker = registration.active || registration.waiting;
        worker?.postMessage({ type: "LMS_CLEAR_APP_BADGE" });
      }).catch(() => {});
    }
  };

  clearLmsHomeScreenBadge();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") clearLmsHomeScreenBadge();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./service-worker.js?v=20261122-app-badge", { scope: "./", updateViaCache: "none" })
        .catch((error) => {
          console.warn("LMS app setup could not register its service worker.", error);
        });
    });
  }

  if (isStandalone()) return;

  const wrapper = document.createElement("div");
  wrapper.className = "pwa-install-widget";
  wrapper.innerHTML = `
    <button class="pwa-install-button" type="button" aria-label="Install Dr. Sandaruwan LMS">
      <span class="pwa-install-icon" aria-hidden="true"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M4 17.5 24 7l20 10.5L24 28 4 17.5Z" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round"/><path d="M12 22.2v10.1c7.1 5.6 16.9 5.6 24 0V22.2M43.8 18v13" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><circle cx="43.8" cy="34.5" r="2.5" fill="currentColor"/></svg></span>
      <span>Install LMS App</span>
    </button>
    <span class="pwa-install-help" role="status" aria-live="polite"></span>
  `;

  const button = wrapper.querySelector("button");
  const help = wrapper.querySelector(".pwa-install-help");
  let deferredPrompt = null;

  // iPadOS can present a desktop-style Safari user agent, so also
  // recognise iPads by their touch-capable Mac platform identifier.
  const userAgent = navigator.userAgent || "";
  const platform = navigator.platform || "";
  const isAppleMobile =
    /iphone|ipad|ipod/i.test(userAgent) ||
    (platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isMac = !isAppleMobile && /macintosh|mac os x/i.test(userAgent);
  const getManualInstallHelp = () => {
    if (isAppleMobile) {
      return "In Safari, tap Share → Add to Home Screen → Add. If “Open as Web App” appears, leave it turned on.";
    }
    if (isMac) {
      return "In Safari on macOS Sonoma 14 or later, choose Share → Add to Dock (or File → Add to Dock).";
    }
    return "Open your browser menu and choose Install app or Add to Home screen.";
  };

  const style = document.createElement("style");
  style.textContent = `
    .pwa-install-widget {
      position: fixed;
      left: 16px;
      bottom: 18px;
      z-index: 2500;
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: calc(100vw - 32px);
      font-family: Inter, "Segoe UI", Arial, sans-serif;
    }
    .pwa-install-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 16px;
      border: 1px solid rgba(255,255,255,.16);
      border-radius: 999px;
      background: linear-gradient(135deg, #102b46, #1d526a);
      color: #fff;
      box-shadow: 0 10px 26px rgba(8,27,45,.24);
      font: 750 12px/1 Inter, "Segoe UI", Arial, sans-serif;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .pwa-install-button:focus-visible {
      outline: 3px solid #f2c56d;
      outline-offset: 3px;
    }
    .pwa-install-icon { display: grid; place-items: center; line-height: 1; }
    .pwa-install-icon svg { width: 19px; height: 19px; display: block; }
    .pwa-install-help {
      display: none;
      max-width: min(280px, calc(100vw - 48px));
      padding: 9px 12px;
      border: 1px solid #dce5ec;
      border-radius: 12px;
      background: #fff;
      color: #24364a;
      box-shadow: 0 8px 24px rgba(8,27,45,.12);
      font-size: 11px;
      line-height: 1.45;
    }
    .pwa-install-help.visible { display: block; }
    @media (max-width: 800px) {
      .pwa-install-widget { bottom: 88px; left: 12px; }
      .pwa-install-button { min-height: 42px; padding: 0 14px; }
    }
    @media (prefers-reduced-motion: no-preference) {
      .pwa-install-button { transition: transform .18s ease, box-shadow .18s ease; }
      .pwa-install-button:hover { transform: translateY(-2px); box-shadow: 0 13px 30px rgba(8,27,45,.3); }
    }
  `;

  document.head.appendChild(style);
  // Join the action row below the login card when it exists (WOW layout):
  // the row lays Install (left) and WhatsApp (right) side by side on
  // short viewports. Fall back to body for any page without the row.
  const actionRow = document.getElementById("wowActionRow");
  if (actionRow) actionRow.appendChild(wrapper);
  else document.body.appendChild(wrapper);

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    window.lmsDeferredInstallPrompt = event;
    button.setAttribute("aria-label", "Install Dr. Sandaruwan LMS on this device");
  });

  button.addEventListener("click", async () => {
    help.classList.remove("visible");
    if (!deferredPrompt) {
      help.textContent = getManualInstallHelp();
      help.classList.add("visible");
      return;
    }

    button.disabled = true;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      deferredPrompt = null;
      window.lmsDeferredInstallPrompt = null;
      if (choice && choice.outcome === "accepted") {
        wrapper.remove();
      } else {
        button.disabled = false;
      }
    } catch (error) {
      console.warn("The LMS app installation prompt was unavailable.", error);
      button.disabled = false;
      help.textContent = getManualInstallHelp();
      help.classList.add("visible");
    }
  });


  // Optional post-login install invitation. Website access is never gated.
  window.showLmsPostLoginInstallPrompt = (onContinue) => {
    const dismissedUntil = Number(localStorage.getItem("lmsInstallPromptDismissedUntil") || 0);
    if (isStandalone() || dismissedUntil > Date.now()) {
      onContinue?.();
      return;
    }

    const overlay = document.createElement("div");
    overlay.className = "lms-install-modal-backdrop";
    overlay.innerHTML = `
      <section class="lms-install-modal" role="dialog" aria-modal="true" aria-labelledby="lmsInstallTitle">
        <button class="lms-install-close" type="button" aria-label="Close">×</button>
        <div class="lms-install-art"><div class="lms-install-phone"><img class="lms-install-appicon" src="./icons/dr-sandaruwan-lms-app.svg?v=1" alt="Dr. Sandaruwan LMS"><i></i><i></i><i></i></div></div>
        <div class="lms-install-eyebrow">YOUR LEARNING SPACE</div>
        <h2 id="lmsInstallTitle">Install the Dr. Sandaruwan <span>LMS App?</span></h2>
        <p class="lms-install-description">Get faster access to your learning dashboard with an app-like experience.</p>
        <div class="lms-install-benefits">
          <span><b>✓</b> Faster access</span><span><b>✓</b> Learning updates</span><span><b>✓</b> Study materials</span>
        </div>
        <p class="lms-install-help" aria-live="polite"></p>
        <button class="lms-install-primary" type="button">Install App</button>
        <button class="lms-install-later" type="button">Maybe Later</button>
        <div class="lms-install-footnote">You can continue using the website anytime.</div>
      </section>`;
    const close = () => { overlay.remove(); onContinue?.(); };
    const primary = overlay.querySelector(".lms-install-primary");
    const later = overlay.querySelector(".lms-install-later");
    const helpText = overlay.querySelector(".lms-install-help");
    const dismiss = () => {
      try { localStorage.setItem("lmsInstallPromptDismissedUntil", String(Date.now() + 30 * 24 * 60 * 60 * 1000)); } catch (_) {}
      close();
    };
    overlay.querySelector(".lms-install-close").addEventListener("click", dismiss);
    later.addEventListener("click", dismiss);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) dismiss(); });
    primary.addEventListener("click", async () => {
      if (!deferredPrompt) {
        helpText.textContent = getManualInstallHelp();
        primary.textContent = "Continue to LMS";
        primary.onclick = close;
        return;
      }
      primary.disabled = true;
      try {
        await deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
      } catch (error) {
        console.warn("The LMS app installation prompt was unavailable.", error);
        helpText.textContent = getManualInstallHelp();
        primary.disabled = false;
        primary.textContent = "Continue to LMS";
        primary.onclick = close;
        return;
      }
      close();
    });
    document.body.appendChild(overlay);
    primary.focus();
  };

  const modalStyle = document.createElement("style");
  modalStyle.textContent = `
/* LMS install modal — new login design language (black / lime #a0ff1a). */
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
@media(prefers-reduced-motion:reduce){.lms-im-card,.lms-install-modal,.lms-im-phone,.lms-install-phone,.lms-im-art::before,.lms-install-art::before,.lms-im-primary::after,.lms-install-primary::after,.lms-im-card::before,.lms-install-modal::before{animation:none!important}.lms-im-card,.lms-install-modal{opacity:1!important;transform:none!important}}
  `;
  document.head.appendChild(modalStyle);

  window.addEventListener("appinstalled", () => wrapper.remove());
})();
