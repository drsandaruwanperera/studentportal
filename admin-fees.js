/* =====================================================
   ADMIN FEES — monthly class-fee Paid / Unpaid marking.

   Data model (no new Firestore collection, so the current
   open username-login rules already allow it — the
   `students` collection is read/write under those rules):

     students/{studentId}.fees = {
       "2026-12": { status: "paid" | "unpaid",
                    markedAt: <ms>, markedBy: <admin username> },
       ...
     }

   A month with no record counts as unpaid / fees due.
   The student dashboard reads only its own student doc.
===================================================== */

var FEE_MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

function feeMonthKey(year, monthIndex) {
  return year + "-" + String(monthIndex + 1).padStart(2, "0");
}

function currentFeeMonthKey(now) {
  var d = now || new Date();
  return feeMonthKey(d.getFullYear(), d.getMonth());
}

function addFeeMonths(key, delta) {
  var parts = String(key).split("-");
  var total = Number(parts[0]) * 12 + (Number(parts[1]) - 1) + delta;
  var year = Math.floor(total / 12);
  var monthIndex = total - year * 12;
  return feeMonthKey(year, monthIndex);
}

function feeMonthLabel(key) {
  var parts = String(key).split("-");
  var name = FEE_MONTH_NAMES[Number(parts[1]) - 1] || "";
  return name + " " + parts[0];
}

function isFeeMonthKey(key) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(key || ""));
}

/* Coming soon gate for the student Fees view, stored at
   appSettings/feesComingSoon (field `comingSoon`), the same pattern as
   appSettings/grade11LoginDisabled. Default ON: an absent doc/field, or
   any value other than explicit false, means Coming soon is on — so
   students see "Coming soon" immediately, and a failed read can never
   show a false "Fees due". The admin turns it off (comingSoon: false)
   once the paid list is marked. */
function isFeesComingSoon(data) {
  return !(data && data.comingSoon === false);
}

/* "paid" only when explicitly marked paid; anything else is due.
   Legacy fallback: the first release wrote the month through a
   backtick-quoted updateDoc field path ("fees.`2026-12`"), but the
   Firestore JS SDK splits string field paths on "." only — it does
   NOT unquote backticks — so those records were stored under the
   literal key "`2026-12`" and read back as unpaid. Read that key
   too (the correct key wins when both exist) so students already
   marked with the old code still show Paid. */
function feeRecordFor(data, monthKey) {
  var fees = data && typeof data.fees === "object" && data.fees ? data.fees : {};
  return fees[monthKey] || fees["`" + monthKey + "`"] || null;
}

function feeStatusFor(data, monthKey) {
  var record = feeRecordFor(data, monthKey);
  return record && record.status === "paid" ? "paid" : "unpaid";
}

/* Write payload for one month. Written with setDoc(..., {merge:true})
   as a nested map — NOT an updateDoc dot-path — so the "YYYY-MM"
   month key is stored verbatim (see feeRecordFor note above) and
   other months / student fields are preserved by the merge. */
function feeWritePayload(monthKey, record) {
  var fees = {};
  fees[monthKey] = record;
  return { fees: fees };
}

function feeCohortOf(data, studentId) {
  var type = String((data && data.studentType) || "").trim().toLowerCase();
  var grade = String((data && data.grade) || "").trim().toLowerCase();
  var id = String(studentId || "").trim().toUpperCase();
  var alYear = Number(data && data.alYear);

  if (type === "grade10" || type === "grade 10" || grade === "10" ||
      grade === "grade10" || grade === "grade 10") return "grade10";
  if (type === "grade11" || type === "grade 11" || grade === "11" ||
      grade === "grade11" || grade === "grade 11") return "grade11";

  if (alYear === 2027 || /^A27\d{3}$/.test(id) || /^27C\d{5}$/.test(id)) return "al2027";
  if (alYear === 2028 || /^A28\d{3}$/.test(id) || /^28[CN]\d{5}$/.test(id)) return "al2028";

  if (/^\d{5}$/.test(id)) {
    var n = Number(id);
    if (n >= 26000 && n <= 26999) return "grade11";
    if (n >= 27000 && n <= 27999) return "grade10";
  }
  return "al";
}

var FEE_COHORT_LABELS = {
  grade10: "Grade 10",
  grade11: "Grade 11",
  al2027: "A/L 2027",
  al2028: "A/L 2028",
  al: "A/L (other)"
};

function summarizeFees(students, monthKey) {
  var summary = { total: students.length, paid: 0, unpaid: 0, byCohort: {} };
  Object.keys(FEE_COHORT_LABELS).forEach(function (cohort) {
    summary.byCohort[cohort] = { total: 0, paid: 0, unpaid: 0 };
  });
  students.forEach(function (student) {
    var cohort = feeCohortOf(student.data, student.id);
    var status = feeStatusFor(student.data, monthKey);
    summary[status] += 1;
    summary.byCohort[cohort].total += 1;
    summary.byCohort[cohort][status] += 1;
  });
  return summary;
}

export {
  feeMonthKey,
  currentFeeMonthKey,
  addFeeMonths,
  feeMonthLabel,
  isFeeMonthKey,
  isFeesComingSoon,
  feeRecordFor,
  feeStatusFor,
  feeWritePayload,
  feeCohortOf,
  summarizeFees,
  FEE_COHORT_LABELS
};

/* =====================================================
   PAGE (browser only)
===================================================== */
if (typeof document !== "undefined") {
  initAdminFees();
}

async function initAdminFees() {
  var role = String(sessionStorage.getItem("adminRole") || "")
    .trim().toLowerCase().replace(/[\s_-]+/g, "");
  var loggedIn = sessionStorage.getItem("adminLoggedIn") === "true";
  var superAdmin = role === "full" || role === "superadmin";
  var adminUsername = sessionStorage.getItem("adminUsername") || "Admin";

  if (!loggedIn) {
    window.location.replace("admin-login.html");
    return;
  }
  if (!superAdmin) {
    window.location.replace("admin.html");
    return;
  }

  var els = {
    monthLabel: document.getElementById("monthLabel"),
    monthInput: document.getElementById("monthInput"),
    prevMonthBtn: document.getElementById("prevMonthBtn"),
    nextMonthBtn: document.getElementById("nextMonthBtn"),
    thisMonthBtn: document.getElementById("thisMonthBtn"),
    paidCount: document.getElementById("paidCount"),
    unpaidCount: document.getElementById("unpaidCount"),
    totalCount: document.getElementById("totalCount"),
    cohortSummary: document.getElementById("cohortSummary"),
    search: document.getElementById("feeSearch"),
    cohortFilter: document.getElementById("cohortFilter"),
    statusFilter: document.getElementById("statusFilter"),
    message: document.getElementById("feesMessage"),
    listTitle: document.getElementById("listTitle"),
    shownCount: document.getElementById("shownCount"),
    studentList: document.getElementById("studentList"),
    comingSoonToggle: document.getElementById("feesComingSoonToggle"),
    comingSoonStatus: document.getElementById("feesComingSoonStatus")
  };

  var selectedMonth = currentFeeMonthKey();
  var allStudents = [];
  var loaded = false;
  var savingIds = {};
  var savedIds = {};
  var errorIds = {};
  var fb = null;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>\"']/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m];
    });
  }

  function studentName(data) {
    return (data && (data.fullName || data.name || data.studentName || data.displayName)) || "Not Registered";
  }

  function setMessage(text, isError) {
    els.message.textContent = text || "";
    els.message.classList.toggle("error", !!isError);
  }

  function filteredStudents() {
    var search = (els.search.value || "").trim().toLowerCase();
    var cohort = els.cohortFilter.value;
    var status = els.statusFilter.value;
    return allStudents.filter(function (student) {
      var name = studentName(student.data);
      var studentCohort = feeCohortOf(student.data, student.id);
      var studentStatus = feeStatusFor(student.data, selectedMonth);
      var searchable = (student.id + " " + name + " " + FEE_COHORT_LABELS[studentCohort]).toLowerCase();
      return (!search || searchable.indexOf(search) !== -1) &&
        (cohort === "all" || studentCohort === cohort) &&
        (status === "all" || studentStatus === status);
    });
  }

  function render() {
    els.monthLabel.textContent = feeMonthLabel(selectedMonth);
    if (els.monthInput.value !== selectedMonth) els.monthInput.value = selectedMonth;
    els.listTitle.textContent = feeMonthLabel(selectedMonth) + " fee status";

    if (!loaded) return;

    var summary = summarizeFees(allStudents, selectedMonth);
    els.paidCount.textContent = summary.paid;
    els.unpaidCount.textContent = summary.unpaid;
    els.totalCount.textContent = summary.total;
    els.cohortSummary.innerHTML = Object.keys(FEE_COHORT_LABELS)
      .filter(function (cohort) { return summary.byCohort[cohort].total > 0; })
      .map(function (cohort) {
        var c = summary.byCohort[cohort];
        return '<span class="fees-cohort-chip">' + esc(FEE_COHORT_LABELS[cohort]) +
          ': <b>' + c.paid + ' paid</b> / ' + c.total + '</span>';
      }).join("");

    var shown = filteredStudents();
    els.shownCount.textContent = shown.length + " shown";

    if (!shown.length) {
      els.studentList.innerHTML = '<div class="fees-empty">No students match this search / filter for ' +
        esc(feeMonthLabel(selectedMonth)) + '.</div>';
      return;
    }

    els.studentList.innerHTML = shown.map(function (student) {
      var name = studentName(student.data);
      var cohort = feeCohortOf(student.data, student.id);
      var status = feeStatusFor(student.data, selectedMonth);
      var initial = (name || student.id || "S").trim().charAt(0).toUpperCase() || "S";
      var saving = !!savingIds[student.id];
      var saved = !!savedIds[student.id];
      var failed = !!errorIds[student.id];
      var nextLabel = status === "paid" ? "Unpaid" : "Paid";
      var btnText = saving ? "Saving…"
        : failed ? "⚠ Retry"
        : saved ? "✓ Saved"
        : (status === "paid" ? "✓ Paid" : "○ Unpaid");
      var btnTitle = failed
        ? "Save failed — click to retry marking " + nextLabel + " for " + feeMonthLabel(selectedMonth)
        : "Click to mark " + nextLabel + " for " + feeMonthLabel(selectedMonth);
      return '<article class="fees-student">' +
        '<span class="fees-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
        '<div class="fees-student-main"><strong>' + esc(name) +
        '<span class="fees-cohort-tag">' + esc(FEE_COHORT_LABELS[cohort]) + '</span></strong>' +
        '<small>Student ID: ' + esc(student.id) + ' · ' + esc(feeMonthLabel(selectedMonth)) + '</small></div>' +
        '<button type="button" class="fees-toggle ' + status + (failed ? " error" : "") + (saved ? " saved" : "") + '" data-fee-toggle="' + esc(student.id) + '"' +
        (saving ? " disabled" : "") +
        ' title="' + esc(btnTitle) + '" aria-label="' + esc(name + " — " + btnTitle) + '"' +
        ' aria-pressed="' + (status === "paid" ? "true" : "false") + '">' +
        btnText +
        '</button></article>';
    }).join("");

    Array.prototype.forEach.call(
      els.studentList.querySelectorAll("[data-fee-toggle]"),
      function (btn) {
        btn.addEventListener("click", function () {
          toggleFee(btn.getAttribute("data-fee-toggle"));
        });
      }
    );
  }

  async function toggleFee(studentId) {
    if (!fb || savingIds[studentId]) return;
    var student = allStudents.find(function (s) { return s.id === studentId; });
    if (!student) return;

    var month = selectedMonth;
    var nextStatus = feeStatusFor(student.data, month) === "paid" ? "unpaid" : "paid";
    var record = {
      status: nextStatus,
      markedAt: Date.now(),
      markedBy: adminUsername
    };
    var previous = feeRecordFor(student.data, month);

    /* Optimistic flip: the pill and the Paid/Unpaid/Total counts
       update immediately; rolled back below if the save fails. */
    if (!student.data.fees || typeof student.data.fees !== "object") student.data.fees = {};
    student.data.fees[month] = record;
    savingIds[studentId] = true;
    delete savedIds[studentId];
    delete errorIds[studentId];
    setMessage("Saving " + studentName(student.data) + " (" + studentId + ") as " +
      nextStatus + " for " + feeMonthLabel(month) + "…");
    render();
    try {
      await fb.setDoc(
        fb.doc(fb.db, "students", studentId),
        feeWritePayload(month, record),
        { merge: true }
      );
      savedIds[studentId] = true;
      setMessage("✓ Saved: " + studentName(student.data) + " (" + studentId + ") marked " +
        nextStatus + " for " + feeMonthLabel(month) + ".");
      setTimeout(function () {
        if (savedIds[studentId]) { delete savedIds[studentId]; render(); }
      }, 1800);
    } catch (error) {
      console.error("Fee update failed", error);
      if (previous) student.data.fees[month] = previous;
      else delete student.data.fees[month];
      errorIds[studentId] = true;
      setMessage("Could not save fee status for " + studentId + " (" +
        ((error && (error.code || error.message)) || "unknown error") +
        "). The row was put back — click Retry on the row to try again.", true);
    } finally {
      delete savingIds[studentId];
      render();
    }
  }

  function setMonth(key) {
    if (!isFeeMonthKey(key)) return;
    selectedMonth = key;
    setMessage("");
    render();
  }

  els.prevMonthBtn.addEventListener("click", function () { setMonth(addFeeMonths(selectedMonth, -1)); });
  els.nextMonthBtn.addEventListener("click", function () { setMonth(addFeeMonths(selectedMonth, 1)); });
  els.thisMonthBtn.addEventListener("click", function () { setMonth(currentFeeMonthKey()); });
  els.monthInput.addEventListener("change", function () { setMonth(els.monthInput.value); });
  els.search.addEventListener("input", render);
  els.cohortFilter.addEventListener("change", render);
  els.statusFilter.addEventListener("change", render);

  render();

  /* Coming soon toggle — appSettings/feesComingSoon, default ON when
     absent (see isFeesComingSoon). Same live-toggle pattern as the
     Pop Notices controls (onSnapshot + setDoc merge). */
  function initComingSoonControl() {
    var toggle = els.comingSoonToggle;
    var status = els.comingSoonStatus;
    if (!toggle || !status || !fb) return;
    var settingRef = fb.doc(fb.db, "appSettings", "feesComingSoon");
    var settingLoaded = false;

    fb.onSnapshot(settingRef, function (snapshot) {
      var comingSoon = isFeesComingSoon(snapshot.exists() ? snapshot.data() : null);
      toggle.checked = comingSoon;
      toggle.disabled = false;
      status.textContent = comingSoon
        ? "LIVE: Students see \u201cComing soon\u2026\u201d in the Fees section."
        : "LIVE: Students see their real Paid / Fees due status.";
      status.classList.remove("error");
      settingLoaded = true;
    }, function (error) {
      console.error("Could not load fees coming-soon setting", error);
      toggle.checked = true;
      toggle.disabled = true;
      status.textContent = "Could not load live setting. Students keep seeing \u201cComing soon\u2026\u201d. Check Firestore permissions.";
      status.classList.add("error");
    });

    toggle.disabled = true;
    toggle.addEventListener("change", async function () {
      if (!settingLoaded) return;
      var comingSoon = toggle.checked;
      toggle.disabled = true;
      status.textContent = "Saving live setting\u2026";
      status.classList.remove("error");
      try {
        await fb.setDoc(settingRef, {
          comingSoon: comingSoon,
          updatedAt: Date.now(),
          updatedBy: adminUsername
        }, { merge: true });
        status.textContent = comingSoon
          ? "Saved: students now see \u201cComing soon\u2026\u201d in the Fees section."
          : "Saved: students now see their real Paid / Fees due status.";
      } catch (error) {
        console.error("Could not save fees coming-soon setting", error);
        toggle.checked = !comingSoon;
        status.textContent = "Save failed. Check Firestore permissions and try again.";
        status.classList.add("error");
      } finally {
        toggle.disabled = false;
      }
    });
  }

  try {
    fb = await import("./firebase.js");
    initComingSoonControl();
    fb.onSnapshot(
      fb.collection(fb.db, "students"),
      function (snap) {
        allStudents = [];
        snap.forEach(function (d) {
          var data = d.data() || {};
          // Archived past-batch records are not marked for fees.
          if (data.archived === true) return;
          allStudents.push({ id: d.id, data: data });
        });
        allStudents.sort(function (a, b) {
          return String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
        });
        var firstLoad = !loaded;
        loaded = true;
        if (firstLoad) setMessage("");
        render();
      },
      function (error) {
        console.error("Fees student load failed", error);
        setMessage("Unable to load students. Please refresh and try again.", true);
        els.studentList.innerHTML = '<div class="fees-empty">Unable to load students.</div>';
      }
    );
  } catch (error) {
    console.error("Fees init failed", error);
    setMessage("Unable to load students. Please refresh and try again.", true);
    if (els.comingSoonStatus) {
      els.comingSoonStatus.textContent = "Could not load live setting. Students keep seeing \u201cComing soon\u2026\u201d.";
      els.comingSoonStatus.classList.add("error");
    }
  }
}
