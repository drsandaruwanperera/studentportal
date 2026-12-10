import {
    db,
    storage,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    collection,
    onSnapshot,
    query,
    where
} from "../firebase.js";

import {
    ref,
    uploadBytes,
    getDownloadURL
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-storage.js";

// ==========================
// Super Admin Protection
// ==========================

const adminLoggedIn =
    sessionStorage.getItem("adminLoggedIn") === "true";

const adminRole =
    sessionStorage.getItem("adminRole") || "limited";

if (!adminLoggedIn) {

    window.location.replace(
        "../admin-login.html"
    );

}

if (adminRole !== "full") {

    alert(
        "Access denied. Super Admin only."
    );

    window.location.replace(
        "../admin.html"
    );

}


// ==========================
// Tables
// ==========================

const tables = {
    1: document.getElementById("term1Table"),
    2: document.getElementById("term2Table"),
    3: document.getElementById("term3Table")
};


// ==========================
// Load Papers
// ==========================

async function loadPapers() {

    for (let term = 1; term <= 3; term++) {

        const table =
            tables[term];

        table.innerHTML = "";

        for (let i = 1; i <= 4; i++) {

            const paper =
                String(i).padStart(2, "0");

            const id =
                `term${term}_paper${paper}`;

            const ref =
                doc(
                    db,
                    "grade10Papers",
                    id
                );

            let snap =
                await getDoc(ref);

            let data;

            if (!snap.exists()) {

                data = {

                    title:
                        `Model Paper ${paper}`,

                    available:
                        i === 1

                };

                await setDoc(
                    ref,
                    data
                );

            } else {

                data =
                    snap.data();

            }


            const row =
                document.createElement("tr");

            row.innerHTML = `

                <td>
                    Paper ${paper}
                </td>

                <td>

                    <input
                        type="text"
                        id="title-${id}"
                        value="${data.title || ""}"
                    >

                </td>

                <td>

                    <input
                        type="checkbox"
                        id="available-${id}"
                        ${data.available === true
                            ? "checked"
                            : ""}
                    >

                </td>

                <td>

                    <button
                        class="saveBtn"
                        data-id="${id}"
                    >
                        Save
                    </button>

                    <button
                        class="manageBtn"
                        data-term="${term}"
                        data-paper="${paper}"
                    >
                        Manage
                    </button>

                </td>

            `;

            table.appendChild(row);

        }

    }


    attachEvents();

}


// ==========================
// Save + Manage Events
// ==========================

function attachEvents() {

    document
        .querySelectorAll(".saveBtn")
        .forEach(btn => {

            btn.addEventListener(
                "click",
                savePaper
            );

        });


    document
        .querySelectorAll(".manageBtn")
        .forEach(btn => {

            btn.addEventListener(
                "click",
                () => {

                    const term =
                        btn.dataset.term;

                    const paper =
                        btn.dataset.paper;

                    window.location.href =
                        `grade10-paper-manage.html?term=${term}&paper=${paper}`;

                }
            );

        });

}


// ==========================
// Save Paper
// ==========================

async function savePaper(event) {

    const id =
        event.currentTarget.dataset.id;

    const title =
        document
            .getElementById(
                `title-${id}`
            )
            .value
            .trim();

    const available =
        document
            .getElementById(
                `available-${id}`
            )
            .checked;


    if (!title) {

        alert(
            "Please enter a paper title."
        );

        return;

    }


    try {

        await setDoc(
            doc(
                db,
                "grade10Papers",
                id
            ),
            {
                title,
                available
            },
            {
                merge: true
            }
        );

        alert(
            `${id} saved successfully.`
        );

    }
    catch (error) {

        console.error(
            error
        );

        alert(
            "Failed to save paper."
        );

    }

}


// ==========================
// Start
// ==========================

loadPapers();



// =====================================================
// PAPER CATEGORIES MANAGER
// =====================================================
// Admin picks a term, adds a NEW paper category (heading),
// then adds + uploads papers inside it. Everything is
// stored in Firestore + Firebase Storage and appears for
// Grade 10 students in real time (grade10-term.js listens
// with onSnapshot).
//
// Firestore:
//   grade10PaperCategories / term{N}-{slug}
//     { term, title, slug, createdAt }
//   grade10CategoryPapers / term{N}-{slug}-paper-{NN}
//     { term, categoryId, categoryTitle, title, paperNo,
//       questionPdfUrl, questionStoragePath,
//       answerPdfUrl, answerStoragePath,
//       viewAllowed, downloadAllowed, available,
//       createdAt, updatedAt }
//
// Storage:
//   grade10/term{N}/{slug}/paper-{NN}-question.pdf
//   grade10/term{N}/{slug}/paper-{NN}-answer.pdf
// =====================================================

const TERM_NAMES = {
    1: "1st Term",
    2: "2nd Term",
    3: "3rd Term"
};

let selectedCatTerm = "1";
let allCategories = [];
let allCategoryPapers = [];
let categoriesListenerStarted = false;


function escapeHTML(value) {

    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

}


function slugify(text) {

    const slug = String(text || "")
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60);

    return slug || "category";

}


function categoryStoragePrefix(term, slug) {

    return `grade10/term${term}/${slug}`;

}


function paperStoragePath(term, slug, paperNo, kind) {

    return (
        `${categoryStoragePrefix(term, slug)}` +
        `/paper-${paperNo}-${kind}.pdf`
    );

}


function setCategoryStatus(message) {

    const status =
        document.getElementById("categoryStatus");

    if (status) {
        status.textContent = message || "";
    }

}


// =====================================================
// TERM PILLS
// =====================================================

function setupCategoryTermPills() {

    document
        .querySelectorAll(".term-pill")
        .forEach(function (pill) {

            pill.addEventListener("click", function () {

                selectedCatTerm =
                    pill.dataset.catTerm;

                document
                    .querySelectorAll(".term-pill")
                    .forEach(function (p) {
                        p.classList.toggle(
                            "on",
                            p === pill
                        );
                    });

                hideCategoryForm();
                renderCategoryList();

            });

        });

}


// =====================================================
// CATEGORY FORM
// =====================================================

function showCategoryForm() {

    const form =
        document.getElementById("categoryForm");

    if (form) {
        form.hidden = false;
    }

    const input =
        document.getElementById("categoryTitle");

    if (input) {
        input.focus();
    }

    updateCategorySlugPreview();

}


function hideCategoryForm() {

    const form =
        document.getElementById("categoryForm");

    if (form) {
        form.hidden = true;
    }

    const input =
        document.getElementById("categoryTitle");

    if (input) {
        input.value = "";
    }

    setCategoryStatus("");

}


function updateCategorySlugPreview() {

    const input =
        document.getElementById("categoryTitle");

    const preview =
        document.getElementById("categorySlugPreview");

    if (!preview) {
        return;
    }

    const slug = slugify(input ? input.value : "");

    preview.textContent =
        `${categoryStoragePrefix(selectedCatTerm, slug)}/…`;

}


async function saveCategory() {

    const input =
        document.getElementById("categoryTitle");

    const title =
        (input ? input.value : "").trim();

    if (!title) {
        alert("Please enter a category heading.");
        return;
    }

    const slug = slugify(title);
    const id = `term${selectedCatTerm}-${slug}`;

    const saveBtn =
        document.getElementById("saveCategoryBtn");

    try {

        if (saveBtn) {
            saveBtn.disabled = true;
        }

        setCategoryStatus("Saving category…");

        await setDoc(
            doc(db, "grade10PaperCategories", id),
            {
                term: selectedCatTerm,
                title,
                slug,
                createdAt: new Date().toISOString()
            },
            { merge: true }
        );

        setCategoryStatus(
            `✅ Category "${title}" saved for ${TERM_NAMES[selectedCatTerm]}.`
        );

        hideCategoryForm();
        setCategoryStatus("");

    }
    catch (error) {

        console.error(error);
        alert("Could not save the category.\n\n" + error.message);
        setCategoryStatus("❌ Save failed.");

    }
    finally {

        if (saveBtn) {
            saveBtn.disabled = false;
        }

    }

}


// =====================================================
// RENDER CATEGORIES + THEIR PAPERS
// =====================================================

function renderCategoryList() {

    const list =
        document.getElementById("categoryList");

    if (!list) {
        return;
    }

    const categories = allCategories
        .filter(function (c) {
            return String(c.term) === String(selectedCatTerm);
        })
        .sort(function (a, b) {
            return String(a.createdAt || "")
                .localeCompare(String(b.createdAt || ""));
        });

    if (!categories.length) {

        list.innerHTML = `
            <p class="subtitle">
                No categories yet for ${escapeHTML(TERM_NAMES[selectedCatTerm])}.
                Use “+ Add New Category” above.
            </p>
        `;

        return;

    }

    list.innerHTML = "";

    categories.forEach(function (category) {

        const card = document.createElement("div");
        card.className = "cat-card";

        const papers = allCategoryPapers
            .filter(function (p) {
                return p.categoryId === category.id;
            })
            .sort(function (a, b) {
                return Number(a.paperNo || 0) - Number(b.paperNo || 0);
            });

        const nextNo = String(
            (papers.reduce(function (max, p) {
                return Math.max(max, Number(p.paperNo || 0));
            }, 0) + 1)
        ).padStart(2, "0");

        card.innerHTML = `
            <div class="cat-card-head">
                <div>
                    <span class="cat-card-label">${escapeHTML(TERM_NAMES[category.term] || "")} • CATEGORY</span>
                    <h4>${escapeHTML(category.title)}</h4>
                    <p class="naming-rule">Files: <code>${escapeHTML(categoryStoragePrefix(category.term, category.slug))}/paper-NN-question.pdf</code></p>
                </div>
                <button type="button" class="add-paper-btn" data-cat="${escapeHTML(category.id)}">+ Add Paper</button>
            </div>
            <div class="cat-paper-form" data-form-for="${escapeHTML(category.id)}" hidden>
                <label>Paper title
                    <input type="text" class="paper-title-input" placeholder="e.g. Model Paper 01" maxlength="80">
                </label>
                <label>Paper No.
                    <input type="text" class="paper-no-input" value="${nextNo}" maxlength="2" inputmode="numeric">
                </label>
                <label>Question paper PDF
                    <input type="file" class="question-file-input" accept="application/pdf">
                </label>
                <label>Answer PDF <span class="optional">(optional)</span>
                    <input type="file" class="answer-file-input" accept="application/pdf">
                </label>
                <p class="naming-rule">Upload any PDF — it will be saved as:<br>
                    <code class="paper-naming-preview"></code>
                </p>
                <div class="form-actions">
                    <button type="button" class="upload-paper-btn">Upload Paper</button>
                    <button type="button" class="cancel-paper-btn ghost-btn">Cancel</button>
                </div>
                <p class="form-status paper-status"></p>
            </div>
            <div class="cat-paper-list" data-list-for="${escapeHTML(category.id)}"></div>
        `;

        list.appendChild(card);

        const paperListEl = card.querySelector(
            `[data-list-for="${CSS.escape(category.id)}"]`
        );

        if (!papers.length) {
            paperListEl.innerHTML = `
                <p class="subtitle">No papers in this category yet.</p>
            `;
        }

        papers.forEach(function (paper) {
            paperListEl.appendChild(
                createCategoryPaperRow(paper)
            );
        });

        const addBtn = card.querySelector(".add-paper-btn");
        const form = card.querySelector(".cat-paper-form");

        addBtn.addEventListener("click", function () {
            form.hidden = !form.hidden;
            if (!form.hidden) {
                updatePaperNamingPreview(card, category);
            }
        });

        card.querySelector(".cancel-paper-btn")
            .addEventListener("click", function () {
                form.hidden = true;
            });

        card.querySelector(".paper-no-input")
            .addEventListener("input", function () {
                updatePaperNamingPreview(card, category);
            });

        card.querySelector(".upload-paper-btn")
            .addEventListener("click", function () {
                uploadCategoryPaper(card, category);
            });

    });

}


function updatePaperNamingPreview(card, category) {

    const noInput = card.querySelector(".paper-no-input");
    const preview = card.querySelector(".paper-naming-preview");

    if (!preview) {
        return;
    }

    const digits = String(noInput ? noInput.value : "")
        .replace(/\D/g, "");
    const no = digits ? digits.padStart(2, "0").slice(0, 2) : "01";

    preview.textContent =
        paperStoragePath(category.term, category.slug, no, "question") +
        "  •  " +
        paperStoragePath(category.term, category.slug, no, "answer");

}


function createCategoryPaperRow(paper) {

    const row = document.createElement("div");
    row.className = "cat-paper-row";

    const qOk = Boolean(paper.questionPdfUrl);
    const aOk = Boolean(paper.answerPdfUrl);

    row.innerHTML = `
        <div class="cat-paper-info">
            <strong>${escapeHTML(paper.title || ("Paper " + paper.paperNo))}</strong>
            <span class="cat-paper-meta">
                Paper ${escapeHTML(paper.paperNo || "")}
                ${qOk ? " • ✓ Question uploaded" : " • Question missing"}
                ${aOk ? " • ✓ Answer uploaded" : ""}
            </span>
            <span class="naming-rule"><code>${escapeHTML(paper.questionStoragePath || "")}</code></span>
        </div>
        <div class="toggle-row">
            <label><input type="checkbox" data-toggle-field="viewAllowed" ${paper.viewAllowed !== false ? "checked" : ""}> View</label>
            <label><input type="checkbox" data-toggle-field="downloadAllowed" ${paper.downloadAllowed !== false ? "checked" : ""}> Download</label>
            <label><input type="checkbox" data-toggle-field="available" ${paper.available !== false ? "checked" : ""}> Available</label>
        </div>
    `;

    row.querySelectorAll("[data-toggle-field]")
        .forEach(function (box) {

            box.addEventListener("change", async function () {

                try {

                    await updateDoc(
                        doc(db, "grade10CategoryPapers", paper.id),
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

    return row;

}


// =====================================================
// UPLOAD A CATEGORY PAPER
// =====================================================

async function uploadCategoryPaper(card, category) {

    const titleInput = card.querySelector(".paper-title-input");
    const noInput = card.querySelector(".paper-no-input");
    const questionInput = card.querySelector(".question-file-input");
    const answerInput = card.querySelector(".answer-file-input");
    const statusEl = card.querySelector(".paper-status");
    const uploadBtn = card.querySelector(".upload-paper-btn");

    const title = (titleInput ? titleInput.value : "").trim();
    const paperNo = String(noInput ? noInput.value : "")
        .replace(/\D/g, "")
        .padStart(2, "0")
        .slice(0, 2);

    const questionFile =
        questionInput && questionInput.files
            ? questionInput.files[0]
            : null;

    const answerFile =
        answerInput && answerInput.files
            ? answerInput.files[0]
            : null;

    function setStatus(message) {
        if (statusEl) {
            statusEl.textContent = message;
        }
    }

    if (!title) {
        alert("Please enter a paper title.");
        return;
    }

    if (!/^\d{2}$/.test(paperNo)) {
        alert("Please enter a 2-digit paper number (e.g. 01).");
        return;
    }

    if (!questionFile) {
        alert("Please choose the question paper PDF.");
        return;
    }

    if (questionFile.type !== "application/pdf") {
        alert("The question file must be a PDF.");
        return;
    }

    if (answerFile && answerFile.type !== "application/pdf") {
        alert("The answer file must be a PDF.");
        return;
    }

    try {

        if (uploadBtn) {
            uploadBtn.disabled = true;
        }

        setStatus("Uploading question PDF…");

        const questionPath = paperStoragePath(
            category.term, category.slug, paperNo, "question"
        );

        const questionUrl = await uploadOnePdf(
            questionFile, questionPath
        );

        let answerUrl = null;
        let answerPath = null;

        if (answerFile) {

            setStatus("Uploading answer PDF…");

            answerPath = paperStoragePath(
                category.term, category.slug, paperNo, "answer"
            );

            answerUrl = await uploadOnePdf(
                answerFile, answerPath
            );

        }

        setStatus("Saving paper record…");

        const docId =
            `term${category.term}-${category.slug}-paper-${paperNo}`;

        await setDoc(
            doc(db, "grade10CategoryPapers", docId),
            {
                term: String(category.term),
                categoryId: category.id,
                categoryTitle: category.title,
                title,
                paperNo,
                questionPdfUrl: questionUrl,
                questionStoragePath: questionPath,
                answerPdfUrl: answerUrl,
                answerStoragePath: answerPath,
                viewAllowed: true,
                downloadAllowed: true,
                available: true,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            },
            { merge: true }
        );

        setStatus("✅ Paper uploaded — students see it now.");
        alert(`"${title}" uploaded for ${TERM_NAMES[category.term]} — ${category.title}.`);

        if (questionInput) questionInput.value = "";
        if (answerInput) answerInput.value = "";
        if (titleInput) titleInput.value = "";

    }
    catch (error) {

        console.error(error);
        setStatus("❌ Upload failed.");
        alert("Upload failed.\n\n" + error.message);

    }
    finally {

        if (uploadBtn) {
            uploadBtn.disabled = false;
        }

    }

}


async function uploadOnePdf(file, storagePath) {

    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file);
    return await getDownloadURL(storageRef);

}


// =====================================================
// REALTIME LISTENERS
// =====================================================

function startCategoryListeners() {

    if (categoriesListenerStarted) {
        return;
    }

    categoriesListenerStarted = true;

    onSnapshot(
        collection(db, "grade10PaperCategories"),
        function (snapshot) {

            allCategories = snapshot.docs.map(function (d) {
                return { id: d.id, ...d.data() };
            });

            renderCategoryList();

        },
        function (error) {
            console.error("Category listener failed:", error);
        }
    );

    onSnapshot(
        collection(db, "grade10CategoryPapers"),
        function (snapshot) {

            allCategoryPapers = snapshot.docs.map(function (d) {
                return { id: d.id, ...d.data() };
            });

            renderCategoryList();

        },
        function (error) {
            console.error("Category papers listener failed:", error);
        }
    );

}


// =====================================================
// WIRE UP
// =====================================================

setupCategoryTermPills();
startCategoryListeners();

document
    .getElementById("addCategoryBtn")
    ?.addEventListener("click", showCategoryForm);

document
    .getElementById("cancelCategoryBtn")
    ?.addEventListener("click", hideCategoryForm);

document
    .getElementById("saveCategoryBtn")
    ?.addEventListener("click", saveCategory);

document
    .getElementById("categoryTitle")
    ?.addEventListener("input", updateCategorySlugPreview);
