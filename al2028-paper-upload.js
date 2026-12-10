// =====================================================
// A/L 2028 PAPER UPLOADS — ADMIN
// =====================================================
// Upload new papers for the four A/L 2028 sections and
// control them per paper (View / Download). Uploaded
// papers appear for A/L 2028 students in real time.
//
// Firestore: al2028Papers / {section}-paper-{NN}
//   { section, paperNo, title, kind: "answer",
//     pdfUrl, storagePath,
//     viewAllowed, downloadAllowed, published,
//     createdAt, updatedAt }
//
// Firebase Storage:
//   al2028/{section}/paper-{NN}.pdf
//   (section = theory | model-answers | smart-book |
//    school-paper)
//
// Student pages that read this collection:
//   Theory Examination  -> al-2028/Theory Examination/
//                          theory-examination.html
//   Model Paper Answers -> student-model-answers.html
//                          (al2028 branch)
//   Smart Book Answers  -> al-2028/Smart Book/smart-book.html
//   School Paper Answers -> al-2028/School Paper Answer/
//                          school-paper-answers.html
// =====================================================

import {
    db,
    storage,
    doc,
    setDoc,
    updateDoc,
    collection,
    onSnapshot,
    query,
    where
} from "./firebase.js";

import {
    ref,
    uploadBytes,
    getDownloadURL
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-storage.js";


// =====================================================
// ADMIN PROTECTION
// =====================================================

const adminLoggedIn =
    sessionStorage.getItem("adminLoggedIn") === "true";

const adminRole =
    String(
        sessionStorage.getItem("adminRole") || ""
    )
        .toLowerCase()
        .replace(/[\s_-]+/g, "");

if (!adminLoggedIn) {
    window.location.replace("admin-login.html");
}

if (adminRole !== "superadmin" && adminRole !== "full") {
    alert("Access denied. Super Administrator only.");
    window.location.replace("admin.html");
}


// =====================================================
// SECTIONS
// =====================================================

const SECTIONS = {

    theory: {
        title: "Theory Examination",
        desc: "Theory examination answer PDFs for A/L 2028.",
        dest: "Appears on: A/L 2028 → Theory Examination list (opens in the protected viewer).",
        // Paper 01 and 02 already exist as repository files.
        staticCount: 2
    },

    "model-answers": {
        title: "Model Paper Answers",
        desc: "Official model-paper answer PDFs for A/L 2028.",
        dest: "Appears on: A/L 2028 → Model Paper Answers page.",
        staticCount: 0
    },

    "smart-book": {
        title: "Smart Book Answers",
        desc: "Smart Book answer PDFs for A/L 2028.",
        dest: "Appears on: A/L 2028 → Smart Book Answers list.",
        // Paper No. 1 already exists as a repository file.
        staticCount: 1
    },

    "school-paper": {
        title: "School Paper Answers",
        desc: "School paper answer PDFs for A/L 2028.",
        dest: "Appears on: A/L 2028 → School Paper Answers list.",
        // Paper No. 1 already exists as a repository file.
        staticCount: 1
    }

};


let activeSection = "theory";
let allPapers = [];


// =====================================================
// ELEMENTS
// =====================================================

const panelTitle = document.getElementById("panelTitle");
const panelDesc = document.getElementById("panelDesc");
const panelDest = document.getElementById("panelDest");
const paperNoEl = document.getElementById("paperNo");
const paperTitleEl = document.getElementById("paperTitle");
const pdfFileEl = document.getElementById("pdfFile");
const namingEl = document.getElementById("namingRule");
const uploadForm = document.getElementById("uploadForm");
const uploadBtn = document.getElementById("uploadBtn");
const uploadStatus = document.getElementById("uploadStatus");
const uploadList = document.getElementById("uploadList");
const uploadCount = document.getElementById("uploadCount");


// =====================================================
// HELPERS
// =====================================================

function escapeHTML(value) {

    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

}


function pad2(value) {

    return String(value).padStart(2, "0");

}


function storagePath(section, paperNo) {

    return `al2028/${section}/paper-${pad2(paperNo)}.pdf`;

}


function setStatus(message) {

    if (uploadStatus) {
        uploadStatus.textContent = message || "";
    }

}


// =====================================================
// NAMING RULE
// =====================================================

function updateNamingRule() {

    if (!namingEl) {
        return;
    }

    const no = pad2(
        String(paperNoEl ? paperNoEl.value : "1")
            .replace(/\D/g, "") || "1"
    );

    namingEl.innerHTML =
        `Upload any PDF — it will be saved in Firebase Storage as:<br>` +
        `<code>${storagePath(activeSection, no)}</code><br>` +
        `Students open it from the ${escapeHTML(SECTIONS[activeSection].title)} list.`;

}


// =====================================================
// TABS
// =====================================================

function selectSection(section) {

    activeSection = section;

    document
        .querySelectorAll(".tab")
        .forEach(function (tab) {
            tab.classList.toggle(
                "on",
                tab.dataset.section === section
            );
        });

    const info = SECTIONS[section];

    if (panelTitle) {
        panelTitle.textContent = info.title;
    }

    if (panelDesc) {
        panelDesc.textContent = info.desc;
    }

    if (panelDest) {
        panelDest.textContent = info.dest;
    }

    // Suggest the next free paper number for this section.
    // Repository papers (e.g. Theory 01–02) are not in Firestore,
    // so the section's static count is the floor.
    const used = allPapers
        .filter(function (p) {
            return p.section === section;
        })
        .map(function (p) {
            return Number(p.paperNo || 0);
        });

    const nextNo = Math.max(
        SECTIONS[section].staticCount || 0,
        ...used
    ) + 1;

    if (paperNoEl) {
        paperNoEl.value = nextNo;
    }

    if (paperTitleEl) {
        paperTitleEl.value = `Paper No. ${nextNo}`;
    }

    updateNamingRule();
    renderList();

}


document
    .querySelectorAll(".tab")
    .forEach(function (tab) {

        tab.addEventListener("click", function () {
            selectSection(tab.dataset.section);
        });

    });


// =====================================================
// RENDER LIST
// =====================================================

function renderList() {

    if (!uploadList) {
        return;
    }

    const items = allPapers
        .filter(function (p) {
            return p.section === activeSection;
        })
        .sort(function (a, b) {
            return Number(a.paperNo || 0) - Number(b.paperNo || 0);
        });

    if (uploadCount) {
        uploadCount.textContent =
            `${items.length} paper${items.length === 1 ? "" : "s"}`;
    }

    if (!items.length) {

        uploadList.innerHTML =
            '<div class="upload-empty">No papers uploaded for this section yet.</div>';

        return;

    }

    uploadList.innerHTML = "";

    items.forEach(function (item) {

        const row = document.createElement("div");
        row.className = "upload-row";

        const no = pad2(item.paperNo || "");

        row.innerHTML = `
            <div class="no">Paper ${escapeHTML(no)}</div>
            <div>
                <strong>${escapeHTML(item.title || ("Paper No. " + no))}</strong>
                <small>
                    ${item.pdfUrl
                        ? `<a href="${escapeHTML(item.pdfUrl)}" target="_blank" rel="noopener noreferrer">✓ Uploaded — view file</a>`
                        : "No file yet"}
                    · <code>${escapeHTML(item.storagePath || "")}</code>
                </small>
            </div>
            <div class="toggle-row">
                <label><input type="checkbox" data-toggle-field="viewAllowed" ${item.viewAllowed !== false ? "checked" : ""}> View</label>
                <label><input type="checkbox" data-toggle-field="downloadAllowed" ${item.downloadAllowed === true ? "checked" : ""}> Download</label>
            </div>
        `;

        row.querySelectorAll("[data-toggle-field]")
            .forEach(function (box) {

                box.addEventListener("change", async function () {

                    try {

                        await updateDoc(
                            doc(db, "al2028Papers", item.id),
                            {
                                [box.dataset.toggleField]: box.checked,
                                updatedAt: new Date().toISOString()
                            }
                        );

                    }
                    catch (error) {

                        console.error(error);
                        box.checked = !box.checked;
                        alert("Could not save that toggle.\n\n" + error.message);

                    }

                });

            });

        uploadList.appendChild(row);

    });

}


// =====================================================
// UPLOAD
// =====================================================

uploadForm.addEventListener("submit", async function (event) {

    event.preventDefault();

    const paperNo = String(paperNoEl ? paperNoEl.value : "")
        .replace(/\D/g, "")
        .padStart(2, "0");

    const title = (paperTitleEl ? paperTitleEl.value : "").trim()
        || `Paper No. ${paperNo}`;

    const file = pdfFileEl && pdfFileEl.files
        ? pdfFileEl.files[0]
        : null;

    if (!/^\d{2}$/.test(paperNo) || Number(paperNo) < 1) {
        alert("Please enter a paper number from 01 to 99.");
        return;
    }

    if (!file) {
        alert("Please choose the answer PDF to upload.");
        return;
    }

    if (file.type !== "application/pdf") {
        alert("The uploaded file must be a PDF.");
        return;
    }

    const path = storagePath(activeSection, paperNo);
    const docId = `${activeSection}-paper-${paperNo}`;

    try {

        uploadBtn.disabled = true;
        setStatus("Uploading PDF…");

        const storageRef = ref(storage, path);
        await uploadBytes(storageRef, file);
        const url = await getDownloadURL(storageRef);

        setStatus("Saving paper record…");

        await setDoc(
            doc(db, "al2028Papers", docId),
            {
                section: activeSection,
                paperNo,
                title,
                kind: "answer",
                pdfUrl: url,
                storagePath: path,
                viewAllowed: true,
                downloadAllowed: false,
                published: true,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            },
            { merge: true }
        );

        setStatus(`✅ "${title}" uploaded — students see it now.`);
        pdfFileEl.value = "";

    }
    catch (error) {

        console.error(error);
        setStatus("❌ Upload failed.");
        alert("Upload failed.\n\n" + error.message);

    }
    finally {

        uploadBtn.disabled = false;

    }

});


if (paperNoEl) {
    paperNoEl.addEventListener("input", updateNamingRule);
}


// =====================================================
// REALTIME LISTENER
// =====================================================

onSnapshot(
    collection(db, "al2028Papers"),
    function (snapshot) {

        allPapers = snapshot.docs.map(function (d) {
            return { id: d.id, ...d.data() };
        });

        renderList();

        // Keep the suggested next number in sync (only when the
        // admin has not typed a number yet).
        const used = allPapers
            .filter(function (p) {
                return p.section === activeSection;
            })
            .map(function (p) {
                return Number(p.paperNo || 0);
            });

        if (paperNoEl && !paperNoEl.value) {
            paperNoEl.value = Math.max(
                SECTIONS[activeSection].staticCount || 0,
                ...used
            ) + 1;
        }

        updateNamingRule();

    },
    function (error) {

        console.error("A/L 2028 papers listener failed:", error);

        if (uploadList) {
            uploadList.innerHTML =
                '<div class="upload-empty">Could not load uploaded papers.</div>';
        }

    }
);


// =====================================================
// START
// =====================================================

selectSection("theory");
