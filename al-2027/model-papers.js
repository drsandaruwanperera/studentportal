// ============================================================
// A/L TOP RANKING MODEL PAPERS
// ============================================================

import {
    db,
    doc,
    getDoc,
    collection,
    onSnapshot
} from "../firebase.js";


if (
    sessionStorage.getItem("loggedIn") !== "true"
) {
    window.location.replace("../index.html");
}


const studentId =
    sessionStorage.getItem("studentId");

const isAssignedAl2027 = sessionStorage.getItem("alYear") === "2027";
if (!isAssignedAl2027) {
    document.body.style.display = "none";
    window.location.replace("dashboard.html");
}

const paperCards = [
    {
        number: "01",
        card: document.getElementById("paper01Card"),
        button: document.getElementById("paper01Open")
    },
    {
        number: "02",
        card: document.getElementById("paper02Card"),
        button: document.getElementById("paper02Open")
    }
];


// ============================================================
// GET STUDENT DATA
// ============================================================

async function getStudentData() {

    if (!studentId) {
        return null;
    }

    try {
        const studentRef =
            doc(db, "students", studentId);

        const snapshot =
            await getDoc(studentRef);

        return snapshot.exists()
            ? snapshot.data()
            : null;

    } catch (error) {
        console.error("Firestore error:", error);
        return null;
    }
}


// ============================================================
// A/L STUDENT CHECK
// ============================================================

function isALStudent(studentData) {

    const studentType =
        String(
            studentData?.studentType || ""
        )
            .trim()
            .toLowerCase();

    const grade =
        String(
            studentData?.grade || ""
        )
            .trim()
            .toLowerCase();

    return (
        studentType === "al" ||
        studentType === "a/l" ||
        studentType === "a level" ||
        studentType === "advanced" ||
        studentType === "advanced level" ||
        grade === "al" ||
        grade === "a/l" ||
        grade === "a level" ||
        grade === "advanced" ||
        grade === "advanced level"
    );
}


// ============================================================
// ACCESS CHECK
// ============================================================

function hasPaperAccess(studentData) {

    if (isALStudent(studentData)) {
        return true;
    }

    if (!studentData) {
        return true;
    }

    if (!Object.prototype.hasOwnProperty.call(studentData, "paper01")) {
        return true;
    }

    const value = studentData.paper01;

    return (
        value === true ||
        value === "true" ||
        value === 1 ||
        value === "1"
    );
}


function hasViewedPaper(studentData, paperNumber) {

    const key =
        `paper${paperNumber}`;

    return (
        studentData?.paperViews?.al?.model?.[key] === true
    );
}


// ============================================================
// OPEN PAPER
// ============================================================

function monthKey(year, month) { return `${year}-${String(month).toLowerCase()}`; }
function isCurrentMonth(year, month) { const now = new Date(); return Number(year) === now.getFullYear() && String(month).toLowerCase() === Object.keys(monthNames)[now.getMonth()]; }
async function canOpenMonth(year, month) {
  // Keep the current month's papers open even if an old Firestore override says locked.
  if (isCurrentMonth(year, month)) return true;
  const key = monthKey(year, month);
  try { const snap = await getDoc(doc(db, 'monthlyTopRankingAccess', key)); if (snap.exists() && typeof snap.data().override === 'boolean') return snap.data().override; }
  catch (error) { console.error('Monthly access check failed:', error); alert('Could not verify paper access. Please try again.'); return false; }
  return isCurrentMonth(year, month);
}
const monthlyAccessOverrides = {};
function monthIsOpenForUI(year, month) {
    // Current month should always be clickable; stale lock overrides must not block it.
    if (isCurrentMonth(year, month)) return true;
    const key = monthKey(year, month);
    if (Object.prototype.hasOwnProperty.call(monthlyAccessOverrides, key) && typeof monthlyAccessOverrides[key] === 'boolean') return monthlyAccessOverrides[key];
    return isCurrentMonth(year, month);
}
function updateMonthlyLockButtons() {
    paperCards.forEach(item => {
        if (!item.button) return;
        const open = monthIsOpenForUI(2026, 'september');
        item.button.disabled = !open;
        item.button.innerHTML = open ? 'Open Paper ' + item.number + ' →' : 'Locked';
        item.button.setAttribute('aria-label', open ? 'Open September 2026 Paper ' + item.number : 'September 2026 paper locked');
        item.card?.classList.toggle('locked', !open);
    });
    document.querySelectorAll('[data-month][data-paper]').forEach(btn => {
        const sectionKey = btn.closest('[data-monthly-paper-section]')?.dataset.monthlyPaperSection || '';
        const year = sectionKey.split('-')[0];
        const open = monthIsOpenForUI(year, btn.dataset.month);
        btn.disabled = !open;
        btn.innerHTML = open ? 'Open Paper ' + btn.dataset.paper + ' →' : 'Locked';
        btn.setAttribute('aria-label', open ? 'Open ' + btn.dataset.month + ' ' + year + ' Paper ' + btn.dataset.paper : btn.dataset.month + ' ' + year + ' paper locked');
    });
}
onSnapshot(collection(db, 'monthlyTopRankingAccess'), snapshot => {
    Object.keys(monthlyAccessOverrides).forEach(key => delete monthlyAccessOverrides[key]);
    snapshot.forEach(item => {
        const value = item.data()?.override;
        if (typeof value === 'boolean') monthlyAccessOverrides[item.id] = value;
    });
    updateMonthlyLockButtons();
}, error => { console.error('Monthly access status could not be loaded:', error); updateMonthlyLockButtons(); });
async function openPaper(paperNumber, paperButton, paperCard) {

    if (sessionStorage.getItem("alYear") !== "2027") {
        window.location.replace("dashboard.html");
        return;
    }

    if (!paperButton) {
        return;
    }

    const studentData =
        await getStudentData();

    if (!studentData) {
        alert(
            "Unable to verify your account. Please refresh the page and try again."
        );
        return;
    }

    if (!hasPaperAccess(studentData)) {
        paperCard?.classList.add("locked");
        alert(`Paper ${paperNumber} is not available for your account yet.`);
        return;
    }

    if (hasViewedPaper(studentData, paperNumber)) {
        paperCard?.classList.add("viewed");
        alert(
            `Paper ${paperNumber} has already been viewed and cannot be opened again.`
        );
        return;
    }

    if (!(await canOpenMonth(2026, 'september'))) { alert('This monthly paper is locked. Contact the administrator if access is needed.'); return; }
    window.location.href = `al-top-ranking-paper.html?paper=${paperNumber}&month=september&year=2026`;
}


// ============================================================
// INITIALIZE
// ============================================================

document.addEventListener(
    "DOMContentLoaded",
    async function() {

        const studentData =
            await getStudentData();

        if (sessionStorage.getItem("alYear") !== "2027") {
            window.location.replace("dashboard.html");
            return;
        }

        paperCards.forEach(
            function(item) {

                if (!item.button) {
                    return;
                }

                item.button.addEventListener(
                    "click",
                    function() {
                        openPaper(
                            item.number,
                            item.button,
                            item.card
                        );
                    }
                );

                if (!studentData) {
                    return;
                }

                if (!hasPaperAccess(studentData)) {
                    item.card?.classList.add("locked");
                    item.button.textContent = "Locked";
                    return;
                }

                if (hasViewedPaper(studentData, item.number)) {
                    item.card?.classList.add("viewed");
                    item.button.textContent = "Already Viewed";
                }
            }
        );
    }
);


const monthNames = {
    january:"January", february:"February", march:"March", april:"April",
    may:"May", june:"June", july:"July", august:"August",
    september:"September", october:"October", november:"November", december:"December"
};

function renderMonthlyPaperSections(items) {
    if (!isAssignedAl2027) return;
    const main = document.getElementById("paperSections");
    const coming = document.querySelector(".coming-section");
    if (!main) return;

    document.querySelectorAll("[data-monthly-paper-section]").forEach(el => el.remove());

    const groups = {};
    const isA27000Batch = sessionStorage.getItem("alYear") === "2027";
    const visibleItems = items.filter(x =>
        x.published !== false &&
        !(String(x.month).toLowerCase() === "september" && Number(x.year) === 2026)
    );

    // November 2026 Paper 01 belongs to the A27000 / A/L 2027 batch.
    // The repository stores the 1st- and 2nd-paper PDFs and matching answers.
    const hasNovemberPaper01 = visibleItems.some(x =>
        Number(x.year) === 2026 &&
        String(x.month).toLowerCase() === "november" &&
        Number(x.paperNumber) === 1
    );
    if (isA27000Batch && !hasNovemberPaper01) {
        visibleItems.push({
            year: 2026,
            month: "november",
            paperNumber: "01",
            title: "Paper 01",
            published: true,
            source: "repository"
        });
    }

    // December 2026 Paper 01 belongs to the A27000 / A/L 2027 batch.
    // The repository stores the 1st- and 2nd-paper PDFs and matching answers.
    const hasDecemberPaper01 = visibleItems.some(x =>
        Number(x.year) === 2026 &&
        String(x.month).toLowerCase() === "december" &&
        Number(x.paperNumber) === 1
    );
    if (isA27000Batch && !hasDecemberPaper01) {
        visibleItems.push({
            year: 2026,
            month: "december",
            paperNumber: "01",
            title: "Paper 01",
            published: true,
            source: "repository"
        });
    }

    visibleItems.forEach(x => {
        const key = `${x.year}-${String(x.month).toLowerCase()}`;
        (groups[key] ||= []).push(x);
    });

    // Sort by real calendar position, not month-name text:
    // newest/current month first, followed by earlier months (e.g. Nov, Oct, Sep).
    const sortedGroups = Object.entries(groups).sort((a, b) => {
        const [yearA, monthA] = a[0].split("-");
        const [yearB, monthB] = b[0].split("-");
        const yearDiff = Number(yearB) - Number(yearA);
        if (yearDiff !== 0) return yearDiff;
        const monthIndexA = Object.keys(monthNames).indexOf(monthA);
        const monthIndexB = Object.keys(monthNames).indexOf(monthB);
        return monthIndexB - monthIndexA;
    });
    sortedGroups.forEach(([key, papers]) => {
        const [year, month] = key.split("-");
        const section = document.createElement("section");
        section.className = "month-section monthly-dynamic-section";
        section.dataset.monthlyPaperSection = key;

        papers.sort((a,b) => Number(a.paperNumber)-Number(b.paperNumber));
        section.innerHTML = `
            <div class="section-heading">
                <div>
                    <span class="section-kicker">MONTHLY COLLECTION</span>
                    <h2>${monthNames[month] || month} ${year}</h2>
                    <p>Top Ranking Model Papers for ${monthNames[month] || month}</p>
                </div>
                <span class="month-badge">${(monthNames[month] || month).toUpperCase()}</span>
            </div>
            <div class="paper-list">
                ${papers.map(p => {
                    const n=String(p.paperNumber).padStart(2,"0");
                    return `
                    <article class="paper-card">
                        <div class="paper-number">${n}</div>
                        <div class="paper-info">
                            <span class="paper-kicker">TOP RANKING MODEL</span>
                            <h3>${p.title || `Paper ${n}`}</h3>
                            <p>1st Paper and 2nd Paper PDF resources</p>
                        </div>
                        <button type="button" class="paper-open" data-month="${month}" data-paper="${n}">
                            Open Paper ${n} <span>→</span>
                        </button>
                    </article>`;
                }).join("")}
            </div>`;

        // Keep the newest dynamic collection above the older static collection.
        const staticMonthSection = main.querySelector(".month-section:not(.monthly-dynamic-section)");
        if (staticMonthSection) main.insertBefore(section, staticMonthSection);
        else if (coming) main.insertBefore(section, coming);
        else main.appendChild(section);
    });

    main.querySelectorAll("[data-month][data-paper]").forEach(btn => {
        btn.addEventListener("click", async () => {
            const sectionKey = btn.closest("[data-monthly-paper-section]")?.dataset.monthlyPaperSection || "";
            const year = sectionKey.split("-")[0];
            if (!(await canOpenMonth(year, btn.dataset.month))) { alert("This monthly paper is locked. It is available during its month unless the administrator unlocks it."); return; }
            window.location.href = `al-top-ranking-paper.html?paper=${btn.dataset.paper}&month=${btn.dataset.month}&year=${year}`;
        });
    });
    updateMonthlyLockButtons();
}

function loadMonthlyTopRankingPapers() {
    try {
        onSnapshot(collection(db, "monthlyTopRankingPapers"), snapshot => {
            renderMonthlyPaperSections(snapshot.docs.map(d => ({id:d.id, ...d.data()})));
        }, error => {
            console.info("Monthly top ranking papers are not available yet.", error);
        });
    } catch (error) {
        console.info("Monthly paper listener could not start.", error);
    }
}

loadMonthlyTopRankingPapers();
