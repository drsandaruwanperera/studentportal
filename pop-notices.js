import {
  db, collection, doc, getDoc, getDocs, setDoc, deleteDoc, onSnapshot
} from "./firebase.js";

(() => {
  "use strict";

  const role = String(sessionStorage.getItem("adminRole") || "")
    .trim().toLowerCase().replace(/[\s_-]+/g, "");
  const loggedIn = sessionStorage.getItem("adminLoggedIn") === "true";
  const superAdmin = role === "full" || role === "superadmin";

  if (!loggedIn) {
    window.location.replace("admin-login.html");
    return;
  }
  if (!superAdmin) {
    window.location.replace("admin.html");
    return;
  }

  const $ = id => document.getElementById(id);
  const form = $("popNoticeForm");
  const list = $("noticeList");
  const message = $("formMessage");
  const saveButton = $("saveNoticeBtn");
  const cancelButton = $("cancelEditBtn");
  const noticesRef = collection(db, "popNotices");
  const seedRef = doc(db, "popNotices", "__existingExamCountdownsV1");
  const topRankingSeedRef = doc(db, "popNotices", "__topRankingAnswersNoticeV1");
  const notices = new Map();
  let editingId = null;
  let activeFilter = "active";
  let latestItems = [];
  let unsubscribe = null;

  const fields = {
    title: $("noticeTitle"),
    subtitle: $("noticeSubtitle"),
    message: $("noticeMessage"),
    grade10: $("audienceGrade10"),
    grade11: $("audienceGrade11"),
    al2027: $("audienceAL2027"),
    al2028: $("audienceAL2028"),
    targetAt: $("countdownTargetAt"),
    startsAt: $("noticeStartsAt"),
    endsAt: $("noticeEndsAt"),
    buttonLabel: $("buttonLabel"),
    buttonUrl: $("buttonUrl"),
    enabled: $("noticeEnabled")
  };
  const typeInputs = Array.from(document.querySelectorAll('input[name="noticeType"]'));

  // Notice types: "countdown" (exam countdown, the original type) and
  // "results" (results / answers announcement, with an optional countdown).
  // Docs written before the results type existed have no `type` field and
  // are treated as exam countdowns.
  const NOTICE_TYPES = {
    countdown: "Exam countdown",
    results: "Results"
  };
  const AUDIENCE_LABELS = {
    grade10: "Grade 10",
    grade11: "Grade 11",
    al2027: "A/L 2027",
    al2028: "A/L 2028"
  };
  const typeOf = item => item.type === "results" ? "results" : "countdown";
  const getSelectedType = () => {
    const checked = typeInputs.find(input => input.checked);
    return checked ? checked.value : "countdown";
  };
  const setSelectedType = type => {
    typeInputs.forEach(input => {
      input.checked = input.value === type;
    });
  };

  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

  const toMillis = value => {
    if (value && typeof value.toMillis === "function") return value.toMillis();
    if (value instanceof Date) return value.getTime();
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  };

  function parseColomboDate(value) {
    if (!value) return NaN;
    // datetime-local has no timezone. The admin form explicitly uses Sri Lanka time.
    return Date.parse(value + ":00+05:30");
  }

  function toColomboInput(value) {
    const ms = toMillis(value);
    if (!ms) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Colombo",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date(ms));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day + "T" +
      values.hour + ":" + values.minute;
  }

  function formatDate(value) {
    const ms = toMillis(value);
    if (!ms) return "Not set";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Colombo", day: "2-digit", month: "short",
      year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).format(new Date(ms)) + " SL time";
  }

  function getStatus(item, now = Date.now()) {
    if (item.enabled === false) return "disabled";
    const start = toMillis(item.startsAt);
    const end = toMillis(item.endsAt);
    if (start && now < start) return "scheduled";
    if (end && now >= end) return "expired";
    if (start && end && start <= now && now < end) return "active";
    return "disabled";
  }

  function showMessage(text, isError = false) {
    message.textContent = text || "";
    message.classList.toggle("error", Boolean(isError));
    message.setAttribute("role", isError ? "alert" : "status");
  }

  async function seedExistingCountdowns() {
    const marker = await getDoc(seedRef);
    if (marker.exists()) return;

    const now = Date.now();
    const defaults = [
      {
        id: "grade11-exam-countdown-2026",
        title: "Grade 11",
        subtitle: "Annual Examination Countdown",
        message: "Official examination window: 08–17 December 2026 · Countdown to the first exam day.",
        audiences: ["grade11"],
        countdownLabel: "First exam day",
        targetAt: Date.parse("2026-12-08T00:00:00+05:30"),
        startsAt: now - 60000,
        endsAt: Date.parse("2026-12-18T00:00:00+05:30"),
        buttonLabel: "View Exam Details",
        buttonUrl: "my-program.html"
      },
      {
        id: "al2027-exam-countdown-2027",
        title: "A/L 2027",
        subtitle: "Final Examination Countdown",
        message: "Official examination window: 03–28 August 2027 · Countdown to the first exam day.",
        audiences: ["al2027"],
        countdownLabel: "First exam day",
        targetAt: Date.parse("2027-08-03T00:00:00+05:30"),
        startsAt: now - 60000,
        endsAt: Date.parse("2027-08-29T00:00:00+05:30"),
        buttonLabel: "View Exam Details",
        buttonUrl: "my-program.html"
      }
    ];

    for (const item of defaults) {
      const ref = doc(db, "popNotices", item.id);
      const existing = await getDoc(ref);
      if (!existing.exists()) {
        await setDoc(ref, {
          ...item,
          type: "countdown",
          enabled: true,
          active: true,
          expiresAt: item.endsAt,
          createdAt: now,
          updatedAt: now,
          createdBy: sessionStorage.getItem("adminUsername") || "Super Admin",
          updatedBy: sessionStorage.getItem("adminUsername") || "Super Admin",
          seededFromDashboardCountdown: true
        });
      }
    }

    await setDoc(seedRef, {
      seedVersion: 1,
      seededAt: Date.now(),
      source: "dashboard-home-experience.js"
    });
  }

  // TOP Ranking paper answers notice (A/L 2027). This replaces the old
  // hardcoded al-2027/al2027-answer-release-popup.js, which was never loaded
  // by any page (orphaned). The answers are live as PDFs and the destination
  // below is the page that popup pointed at. Seeded ACTIVE so A/L 2027
  // students are told the November Paper 01 answers are available; the admin
  // can edit the dates, pause or delete it from this editor. The window ends
  // 31 Jan 2027 — extend it in the editor if the answers should stay
  // announced longer. No countdown: this is an announcement, not an exam.
  async function seedTopRankingAnswersNotice() {
    const marker = await getDoc(topRankingSeedRef);
    if (marker.exists()) return;

    const now = Date.now();
    const item = {
      id: "al2027-top-ranking-answers-2026",
      type: "results",
      title: "A/L 2027",
      subtitle: "TOP Ranking Paper Answers Are Out",
      message: "November TOP Ranking Paper 01 answers are now available — 1st Paper and 2nd Paper answer sheets inside your student portal.",
      audiences: ["al2027"],
      countdownLabel: "Results",
      targetAt: 0,
      startsAt: now - 60000,
      endsAt: Date.parse("2027-01-31T00:00:00+05:30"),
      buttonLabel: "View Answers",
      buttonUrl: "al-2027/al-top-ranking-paper.html?paper=01&month=november&year=2026&focus=answers"
    };

    const ref = doc(db, "popNotices", item.id);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...item,
        enabled: true,
        active: true,
        expiresAt: item.endsAt,
        createdAt: now,
        updatedAt: now,
        createdBy: sessionStorage.getItem("adminUsername") || "Super Admin",
        updatedBy: sessionStorage.getItem("adminUsername") || "Super Admin",
        seededFromAnswerReleasePopup: "al2027-november-top-ranking-paper-answer-v1"
      });
    }

    await setDoc(topRankingSeedRef, {
      seedVersion: 1,
      seededAt: Date.now(),
      source: "al-2027/al2027-answer-release-popup.js (removed — replaced by this editor-managed notice)"
    });
  }

  function resetForm() {
    editingId = null;
    form.reset();
    setSelectedType("countdown");
    fields.enabled.checked = true;
    fields.buttonLabel.value = "View Exam Details";
    fields.buttonUrl.value = "my-program.html";
    $("formTitle").textContent = "Create New Notice";
    saveButton.textContent = "Save Notice";
    cancelButton.hidden = true;
    fields.grade10.checked = false;
    fields.grade11.checked = false;
    fields.al2027.checked = false;
    fields.al2028.checked = false;
    const now = Date.now();
    fields.startsAt.value = toColomboInput(now - 60000);
    fields.endsAt.value = toColomboInput(now + 7 * 24 * 60 * 60 * 1000);
    fields.targetAt.value = "";
    showMessage("");
  }

  function editNotice(item) {
    editingId = item.id;
    const type = typeOf(item);
    setSelectedType(type);
    fields.title.value = item.title || "";
    fields.subtitle.value = item.subtitle || "";
    fields.message.value = item.message || "";
    fields.grade10.checked = (item.audiences || []).includes("grade10");
    fields.grade11.checked = (item.audiences || []).includes("grade11");
    fields.al2027.checked = (item.audiences || []).includes("al2027");
    fields.al2028.checked = (item.audiences || []).includes("al2028");
    fields.targetAt.value = toColomboInput(item.targetAt);
    fields.startsAt.value = toColomboInput(item.startsAt);
    fields.endsAt.value = toColomboInput(item.endsAt);
    fields.buttonLabel.value = item.buttonLabel || (type === "results" ? "View Results" : "View Exam Details");
    fields.buttonUrl.value = item.buttonUrl || "my-program.html";
    fields.enabled.checked = item.enabled !== false;
    $("formTitle").textContent = "Edit Pop Notice";
    saveButton.textContent = "Save Changes";
    cancelButton.hidden = false;
    showMessage("Editing: " + (item.title || item.id));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const type = getSelectedType();
    const audiences = [];
    if (fields.grade10.checked) audiences.push("grade10");
    if (fields.grade11.checked) audiences.push("grade11");
    if (fields.al2027.checked) audiences.push("al2027");
    if (fields.al2028.checked) audiences.push("al2028");

    const targetAt = parseColomboDate(fields.targetAt.value);
    const startsAt = parseColomboDate(fields.startsAt.value);
    const endsAt = parseColomboDate(fields.endsAt.value);

    if (!audiences.length) {
      showMessage("Select at least one student batch.", true);
      return;
    }
    if (![startsAt, endsAt].every(Number.isFinite)) {
      showMessage("Enter the notice schedule dates (Show from / Hide after).", true);
      return;
    }
    if (endsAt <= startsAt) {
      showMessage("The Hide after date must be later than the Show from date.", true);
      return;
    }
    if (type === "countdown") {
      if (!Number.isFinite(targetAt) || targetAt <= 0) {
        showMessage("Choose a valid exam countdown date.", true);
        return;
      }
    } else if (fields.targetAt.value && !Number.isFinite(targetAt)) {
      showMessage("The countdown date is not valid — fix it or leave it blank for an announcement with no countdown.", true);
      return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Saving…";
    showMessage("Saving notice to the student portal…");

    try {
      const id = editingId || doc(noticesRef).id;
      const old = editingId ? notices.get(editingId) : null;
      const now = Date.now();
      const data = {
        type,
        title: fields.title.value.trim(),
        subtitle: fields.subtitle.value.trim(),
        message: fields.message.value.trim(),
        audiences,
        // Results notices may have no countdown (targetAt 0 = announcement
        // only). Countdown notices always carry a target.
        targetAt: Number.isFinite(targetAt) && targetAt > 0 ? targetAt : 0,
        startsAt,
        endsAt,
        // Mirrors for the student-side filters: the dashboard Alerts filter
        // honours `expiresAt` / `active`, while student-pop-notices.js uses
        // `endsAt` / `enabled`. Keeping both in sync means a scheduled notice
        // never shows early and an expired one disappears everywhere.
        expiresAt: endsAt,
        active: fields.enabled.checked,
        countdownLabel: old?.countdownLabel || (type === "results" ? "Results" : "Exam day"),
        buttonLabel: fields.buttonLabel.value.trim() || (type === "results" ? "View Results" : "View Exam Details"),
        buttonUrl: fields.buttonUrl.value.trim() || "my-program.html",
        enabled: fields.enabled.checked,
        updatedAt: now,
        updatedBy: sessionStorage.getItem("adminUsername") || "Super Admin"
      };
      if (!editingId) {
        data.createdAt = now;
        data.createdBy = sessionStorage.getItem("adminUsername") || "Super Admin";
      }
      await setDoc(doc(db, "popNotices", id), data, { merge: true });
      resetForm();
      showMessage("Notice saved. Matching students will see it after their next login.");
    } catch (error) {
      console.error("Pop notice save failed:", error);
      showMessage("Could not save. Firestore returned " + (error?.code || error?.message || "an unknown error") + ".", true);
    } finally {
      saveButton.disabled = false;
      if (!editingId) saveButton.textContent = "Save Notice";
    }
  });

  cancelButton.addEventListener("click", resetForm);

  function renderStats(items) {
    const counts = { active: 0, scheduled: 0, expired: 0 };
    items.forEach(item => {
      const status = getStatus(item);
      if (status === "active") counts.active++;
      else if (status === "scheduled") counts.scheduled++;
      else counts.expired++;
    });
    $("activeCount").textContent = counts.active;
    $("scheduledCount").textContent = counts.scheduled;
    $("expiredCount").textContent = counts.expired;
    $("activeTabCount").textContent = counts.active;
    $("scheduledTabCount").textContent = counts.scheduled;
    $("expiredTabCount").textContent = counts.expired;
    $("allTabCount").textContent = items.length;
    $("totalNotices").textContent = items.length + (items.length === 1 ? " notice" : " notices");
  }

  function renderList() {
    renderStats(latestItems);
    const filtered = latestItems.filter(item => activeFilter === "all" || getStatus(item) === activeFilter);
    if (!filtered.length) {
      list.innerHTML = '<div class="pop-empty-state">No ' + escapeHTML(activeFilter) + ' pop notices. Create a notice or switch the filter.</div>';
      return;
    }

    list.innerHTML = filtered.map(item => {
      const status = getStatus(item);
      const statusLabel = status === "active" ? "ACTIVE" : status === "scheduled" ? "SCHEDULED" : status === "expired" ? "EXPIRED" : "DISABLED";
      const type = typeOf(item);
      const audiences = (item.audiences || []).map(x => AUDIENCE_LABELS[x] || x).join(" · ");
      const targetMs = toMillis(item.targetAt);
      const dateChip = type === "countdown"
        ? "Exam: " + escapeHTML(formatDate(item.targetAt))
        : targetMs
          ? "Results: " + escapeHTML(formatDate(item.targetAt))
          : "Results: announcement (no countdown)";
      return '<article class="pop-notice-item">' +
        '<div class="pop-notice-item-top"><div class="pop-notice-title"><span class="pop-notice-icon">▦</span><div><h3>' + escapeHTML(item.title || "Untitled notice") + '</h3><p>' + escapeHTML(item.subtitle || (type === "results" ? "Results announcement" : "Exam countdown")) + '</p></div></div>' +
        '<span class="pop-status ' + status + '">' + statusLabel + '</span></div>' +
        '<div class="pop-notice-meta"><span class="pop-meta-chip">' + escapeHTML(NOTICE_TYPES[type]) + '</span><span class="pop-meta-chip">' + escapeHTML(audiences || "No audience") + '</span><span class="pop-meta-chip">' + dateChip + '</span></div>' +
        '<p class="pop-notice-message">' + escapeHTML(item.message || "") + '</p>' +
        '<div class="pop-notice-actions"><button type="button" data-edit="' + escapeHTML(item.id) + '">Edit</button><button type="button" data-toggle="' + escapeHTML(item.id) + '">' + (item.enabled === false ? "Enable" : "Pause") + '</button><button type="button" class="delete" data-delete="' + escapeHTML(item.id) + '">Delete</button></div>' +
        '</article>';
    }).join("");

    list.querySelectorAll("[data-edit]").forEach(button => {
      button.addEventListener("click", () => {
        const item = notices.get(button.dataset.edit);
        if (item) editNotice(item);
      });
    });

    list.querySelectorAll("[data-toggle]").forEach(button => {
      button.addEventListener("click", async () => {
        const item = notices.get(button.dataset.toggle);
        if (!item) return;
        button.disabled = true;
        try {
          await setDoc(doc(db, "popNotices", item.id), {
            enabled: item.enabled === false,
            active: item.enabled === false,
            updatedAt: Date.now(),
            updatedBy: sessionStorage.getItem("adminUsername") || "Super Admin"
          }, { merge: true });
        } catch (error) {
          console.error(error);
          showMessage("Could not update the notice status: " + (error?.code || error?.message || "unknown error"), true);
        } finally {
          button.disabled = false;
        }
      });
    });

    list.querySelectorAll("[data-delete]").forEach(button => {
      button.addEventListener("click", async () => {
        const item = notices.get(button.dataset.delete);
        if (!item || !confirm("Delete the pop notice “" + (item.title || item.id) + "”? Students will no longer receive it.")) return;
        button.disabled = true;
        try {
          await deleteDoc(doc(db, "popNotices", item.id));
          if (editingId === item.id) resetForm();
          showMessage("Pop notice deleted.");
        } catch (error) {
          console.error(error);
          showMessage("Could not delete the notice: " + (error?.code || error?.message || "unknown error"), true);
        } finally {
          button.disabled = false;
        }
      });
    });
  }

  document.querySelectorAll("[data-filter]").forEach(button => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.filter;
      document.querySelectorAll("[data-filter]").forEach(tab => tab.classList.toggle("active", tab === button));
      renderList();
    });
  });

  // App Install Popup control — same pattern as admin.js
  // initStudentAppInstallPromptControl: reads/writes Firestore doc
  // appSettings/studentAppInstallPrompt, field `enabled` (default true when
  // the doc does not exist). Superadmin-only: this page already redirects
  // non-superadmins away at the top of this file.
  function initAppInstallPromptControl() {
    const toggle = $("studentAppInstallPromptEnabled");
    const status = $("studentAppInstallPromptStatus");
    if (!toggle || !status) return;

    const settingRef = doc(db, "appSettings", "studentAppInstallPrompt");
    let settingLoaded = false;

    onSnapshot(settingRef, snapshot => {
      const enabled = snapshot.exists() ? snapshot.data().enabled !== false : true;
      toggle.checked = enabled;
      toggle.disabled = false;
      status.textContent = enabled
        ? "LIVE: Popup is enabled for students who have not installed the app."
        : "LIVE: Popup is disabled for all students.";
      settingLoaded = true;
    }, error => {
      console.error("Could not load app install prompt setting:", error);
      status.textContent = "Could not load live setting. Check Firestore permissions.";
      toggle.disabled = true;
    });

    toggle.disabled = true;
    toggle.addEventListener("change", async () => {
      if (!settingLoaded) return;
      const enabled = toggle.checked;
      toggle.disabled = true;
      status.textContent = "Saving live setting…";
      try {
        await setDoc(settingRef, {
          enabled,
          updatedAt: Date.now(),
          updatedBy: sessionStorage.getItem("adminUsername") || "Super Admin"
        }, { merge: true });
        status.textContent = enabled
          ? "Saved: popup is now enabled for students."
          : "Saved: popup is now disabled for students.";
      } catch (error) {
        console.error("Could not save app install prompt setting:", error);
        toggle.checked = !enabled;
        status.textContent = "Save failed. Check Firestore permissions and try again.";
      } finally {
        toggle.disabled = false;
      }
    });
  }

  // Grade 11 login hold — same pattern as the App Install Popup control
  // above: reads/writes Firestore doc appSettings/grade11LoginDisabled,
  // field `grade11LoginDisabled` (default false when the doc does not
  // exist, so Grade 11 login stays allowed until the Super Admin switches
  // the hold on). Blocking sign-in never changes or deletes any Grade 11
  // student record. Superadmin-only: this page already redirects
  // non-superadmins away at the top of this file.
  function initGrade11LoginControl() {
    const toggle = $("grade11LoginDisabled");
    const status = $("grade11LoginStatus");
    if (!toggle || !status) return;

    const settingRef = doc(db, "appSettings", "grade11LoginDisabled");
    let settingLoaded = false;

    onSnapshot(settingRef, snapshot => {
      const disabled = snapshot.exists() ? snapshot.data().grade11LoginDisabled === true : false;
      toggle.checked = disabled;
      toggle.disabled = false;
      status.textContent = disabled
        ? "LIVE: Grade 11 student login is blocked. Grade 11 students cannot sign in."
        : "LIVE: Grade 11 student login is allowed.";
      settingLoaded = true;
    }, error => {
      console.error("Could not load Grade 11 login hold setting:", error);
      status.textContent = "Could not load live setting. Check Firestore permissions.";
      toggle.disabled = true;
    });

    toggle.disabled = true;
    toggle.addEventListener("change", async () => {
      if (!settingLoaded) return;
      const disabled = toggle.checked;
      toggle.disabled = true;
      status.textContent = "Saving live setting…";
      try {
        await setDoc(settingRef, {
          grade11LoginDisabled: disabled,
          updatedAt: Date.now(),
          updatedBy: sessionStorage.getItem("adminUsername") || "Super Admin"
        }, { merge: true });
        status.textContent = disabled
          ? "Saved: Grade 11 student login is now blocked."
          : "Saved: Grade 11 student login is now allowed.";
      } catch (error) {
        console.error("Could not save Grade 11 login hold setting:", error);
        toggle.checked = !disabled;
        status.textContent = "Save failed. Check Firestore permissions and try again.";
      } finally {
        toggle.disabled = false;
      }
    });
  }

  async function start() {
    const adminNameEl = $("adminName");
    if (adminNameEl) adminNameEl.textContent = sessionStorage.getItem("adminUsername") || "Super Admin";
    resetForm();
    initAppInstallPromptControl();
    initGrade11LoginControl();

    try {
      await seedExistingCountdowns();
      await seedTopRankingAnswersNotice();
      unsubscribe = onSnapshot(noticesRef, snapshot => {
        notices.clear();
        latestItems = snapshot.docs
          .map(item => ({ id: item.id, ...item.data() }))
          .filter(item => !item.id.startsWith("__"))
          .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        latestItems.forEach(item => notices.set(item.id, item));
        renderList();
        if (message.textContent.startsWith("Loading")) showMessage("");
      }, error => {
        console.error("Could not read Pop Notices:", error);
        list.innerHTML = '<div class="pop-empty-state">Could not load pop notices: ' + escapeHTML(error?.code || error?.message || "Firestore error") + '.</div>';
        showMessage("Firestore read failed. Check the popNotices collection rules.", true);
      });
    } catch (error) {
      console.error("Could not initialise Pop Notices:", error);
      list.innerHTML = '<div class="pop-empty-state">The countdown starter notices could not be loaded.</div>';
      showMessage("Initial setup failed: " + (error?.code || error?.message || "Firestore error") + ". Check Firestore read/write rules.", true);
    }
  }

  window.addEventListener("beforeunload", () => {
    if (typeof unsubscribe === "function") unsubscribe();
  });

  start();
})();
