/* =====================================================
   GRADE 11 PAST STUDENT RECORDS — archived batch view.

   Archive model (no new Firestore collection, so the
   current open username-login rules already allow it):

     students/{studentId}.archived = true
     students/{studentId}.archivedAt = <ms>
     students/{studentId}.archivedBy = <admin username>
     students/{studentId}.archiveBatch = "Grade 11 Past" (optional label)

   Archived students are excluded from every active admin
   list/count and cannot sign in (app.js gate). This page
   is the separate Admin place where their saved records
   remain visible to the Super Admin. The password field
   is never rendered here.
===================================================== */

function isArchivedStudent(data) {
  return !!(data && data.archived === true);
}

function pastStudentName(data) {
  return (data && (data.fullName || data.name || data.studentName || data.displayName)) || "Not Registered";
}

function pastBatchLabel(data) {
  var label = data && (data.archiveBatch || data.batch || data.cohortLabel);
  if (label) return String(label);
  var type = String((data && data.studentType) || "").trim().toLowerCase();
  if (type === "grade11" || type === "grade 11") return "Grade 11 Past";
  return "Past Student";
}

function pastArchivedAtMillis(data) {
  var value = data && data.archivedAt;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value.toMillis === "function") return value.toMillis();
  var parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function filterPastStudents(students, search) {
  var query = String(search || "").trim().toLowerCase();
  return (students || []).filter(function (student) {
    if (!isArchivedStudent(student.data)) return false;
    if (!query) return true;
    var searchable = (student.id + " " + pastStudentName(student.data) + " " +
      pastBatchLabel(student.data)).toLowerCase();
    return searchable.indexOf(query) !== -1;
  });
}

/* Whitelisted detail fields only — the password and recovery
   secrets on the student doc are never shown. */
var PAST_DETAIL_FIELDS = [
  ["Student ID", function (student) { return student.id; }],
  ["Admission No.", function (student) { return student.data.admissionNumber; }],
  ["Batch", function (student) { return pastBatchLabel(student.data); }],
  ["Student Type", function (student) { return student.data.studentType; }],
  ["Grade", function (student) { return student.data.grade; }],
  ["Category", function (student) { return student.data.category; }],
  ["A/L Year", function (student) { return student.data.alYear; }],
  ["NIC Number", function (student) { return student.data.nicNumber; }],
  ["Phone", function (student) { return student.data.phone || student.data.phoneNumber || student.data.mobile; }],
  ["Email", function (student) { return student.data.email; }],
  ["School", function (student) { return student.data.school; }],
  ["Registered", function (student) {
    return student.data.profileCompleted === true && student.data.registrationCompleted === true
      ? "Yes" : "No";
  }],
  ["Archived By", function (student) { return student.data.archivedBy; }]
];

function pastDetailRows(student) {
  return PAST_DETAIL_FIELDS.map(function (field) {
    var value = field[1](student);
    return { label: field[0], value: value == null || value === "" ? "—" : String(value) };
  }).filter(function (row) {
    return row.value !== "—" || row.label === "Student ID" || row.label === "Batch";
  });
}

function pastFeeRows(data) {
  var fees = data && typeof data.fees === "object" && data.fees ? data.fees : {};
  var byMonth = {};
  Object.keys(fees).forEach(function (key) {
    var month = key.replace(/`/g, "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
    if (!byMonth[month] || key === month) byMonth[month] = fees[key];
  });
  return Object.keys(byMonth).sort().map(function (month) {
    var record = byMonth[month] || {};
    return { month: month, status: record.status === "paid" ? "paid" : "unpaid" };
  });
}

function unarchivePayload(adminUsername, now) {
  return {
    archived: false,
    unarchivedAt: now || Date.now(),
    unarchivedBy: adminUsername || "Admin"
  };
}

export {
  isArchivedStudent,
  pastStudentName,
  pastBatchLabel,
  pastArchivedAtMillis,
  filterPastStudents,
  pastDetailRows,
  pastFeeRows,
  unarchivePayload
};

/* =====================================================
   PAGE (browser only)
===================================================== */
if (typeof document !== "undefined") {
  initPastStudentRecords();
}

async function initPastStudentRecords() {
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
    search: document.getElementById("pastSearch"),
    message: document.getElementById("pastMessage"),
    list: document.getElementById("pastStudentList"),
    detail: document.getElementById("pastDetail"),
    totalPill: document.getElementById("pastTotalPill")
  };
  var allStudents = [];
  var selectedId = "";
  var loaded = false;
  var restoring = false;
  var fb = null;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m];
    });
  }

  function setMessage(text, isError) {
    els.message.textContent = text || "";
    els.message.classList.toggle("error", !!isError);
  }

  function formatDate(millis) {
    if (!millis) return "Date not recorded";
    return new Date(millis).toLocaleDateString("en-GB", {
      day: "2-digit", month: "short", year: "numeric"
    });
  }

  function renderDetail(student) {
    if (!student) {
      els.detail.innerHTML =
        '<div class="past-empty">Select a past student record to view its saved details.</div>';
      return;
    }
    var rows = pastDetailRows(student);
    var archivedAt = pastArchivedAtMillis(student.data);
    rows.push({ label: "Archived On", value: formatDate(archivedAt) });
    var feeRows = pastFeeRows(student.data);
    els.detail.innerHTML =
      "<h3>" + esc(pastStudentName(student.data)) + "</h3>" +
      '<p class="past-detail-sub">' + esc(student.id) +
      '<span class="past-batch-tag">' + esc(pastBatchLabel(student.data)) + "</span></p>" +
      '<dl class="past-detail-grid">' + rows.map(function (row) {
        return '<div class="past-detail-row"><dt>' + esc(row.label) +
          "</dt><dd>" + esc(row.value) + "</dd></div>";
      }).join("") + "</dl>" +
      '<div class="past-fees"><h4>Fees history</h4>' +
      (feeRows.length ? feeRows.map(function (row) {
        return '<div class="past-fee-row"><span>' + esc(row.month) + '</span><b class="' +
          esc(row.status) + '">' + (row.status === "paid" ? "Paid" : "Unpaid") + "</b></div>";
      }).join("") : '<div class="past-fee-row"><span>No fee records saved.</span></div>') +
      "</div>" +
      '<button type="button" class="past-restore-btn" id="pastRestoreBtn"' +
      (restoring ? " disabled" : "") + ">" +
      (restoring ? "Restoring…" : "Restore to active students") + "</button>" +
      '<p class="past-restore-status" id="pastRestoreStatus" role="status" aria-live="polite"></p>';

    var restoreBtn = document.getElementById("pastRestoreBtn");
    restoreBtn.addEventListener("click", async function () {
      if (restoring || !fb) return;
      var confirmed = window.confirm(
        "Restore " + pastStudentName(student.data) + " (" + student.id +
        ") to active students? They will appear in the active lists again and can sign in, " +
        "subject to the Grade 11 login hold."
      );
      if (!confirmed) return;
      restoring = true;
      render();
      try {
        await fb.setDoc(
          fb.doc(fb.db, "students", student.id),
          unarchivePayload(adminUsername),
          { merge: true }
        );
        selectedId = "";
        setMessage("✓ Restored " + student.id + " to active students.");
      } catch (error) {
        console.error("Restore past student failed", error);
        var status = document.getElementById("pastRestoreStatus");
        if (status) {
          status.textContent = "⚠ Restore failed. Check Firestore permissions and try again.";
          status.classList.add("error");
        }
      } finally {
        restoring = false;
        render();
      }
    });
  }

  function render() {
    var archived = filterPastStudents(allStudents, "");
    var visible = filterPastStudents(allStudents, els.search.value);
    els.totalPill.textContent = archived.length +
      (archived.length === 1 ? " record" : " records");

    if (!loaded) {
      els.list.innerHTML = '<div class="past-empty">Loading past records…</div>';
      return;
    }
    if (!archived.length) {
      els.list.innerHTML =
        '<div class="past-empty">No past student records yet.<br>' +
        "When the previous Grade 11 batch is archived, their saved records will appear here.</div>";
      renderDetail(null);
      return;
    }
    if (!visible.length) {
      els.list.innerHTML =
        '<div class="past-empty">No past records match this search.</div>';
      renderDetail(null);
      return;
    }
    if (!visible.some(function (student) { return student.id === selectedId; })) {
      selectedId = visible[0].id;
    }
    els.list.innerHTML = visible.map(function (student) {
      var name = pastStudentName(student.data);
      return '<button type="button" class="past-student' +
        (student.id === selectedId ? " selected" : "") +
        '" data-past-id="' + esc(student.id) + '">' +
        '<span class="past-avatar">' + esc(name.charAt(0).toUpperCase()) + "</span>" +
        '<span class="past-student-main"><strong>' + esc(name) +
        '<span class="past-batch-tag">' + esc(pastBatchLabel(student.data)) + "</span></strong>" +
        "<small>" + esc(student.id) + " · Archived " +
        esc(formatDate(pastArchivedAtMillis(student.data))) + "</small></span></button>";
    }).join("");

    els.list.querySelectorAll("[data-past-id]").forEach(function (button) {
      button.addEventListener("click", function () {
        selectedId = button.getAttribute("data-past-id");
        render();
      });
    });

    renderDetail(visible.find(function (student) { return student.id === selectedId; }) || null);
  }

  els.search.addEventListener("input", render);
  render();

  try {
    fb = await import("./firebase.js");
    fb.onSnapshot(
      fb.collection(fb.db, "students"),
      function (snap) {
        allStudents = [];
        snap.forEach(function (d) {
          allStudents.push({ id: d.id, data: d.data() || {} });
        });
        allStudents.sort(function (a, b) {
          return String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
        });
        loaded = true;
        setMessage("");
        render();
      },
      function (error) {
        console.error("Past records load failed", error);
        loaded = true;
        setMessage("Unable to load past records. Please refresh and try again.", true);
        els.list.innerHTML = '<div class="past-empty">Unable to load past records.</div>';
      }
    );
  } catch (error) {
    console.error("Past records init failed", error);
    loaded = true;
    setMessage("Unable to load past records. Please refresh and try again.", true);
    els.list.innerHTML = '<div class="past-empty">Unable to load past records.</div>';
  }
}
