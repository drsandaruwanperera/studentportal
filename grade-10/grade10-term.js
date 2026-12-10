// =====================================================
// GRADE 10 TERM PAGE
// FIREBASE CONTROLLED PAPER VISIBILITY
// =====================================================


// =====================================================
// URL PARAMETER
// =====================================================

const params =
    new URLSearchParams(
        window.location.search
    );


const term =
    params.get("term");


// =====================================================
// ELEMENTS
// =====================================================

const termTitle =
    document.getElementById(
        "termTitle"
    );


const paperContainer =
    document.getElementById(
        "paperContainer"
    );


// =====================================================
// TERM NAMES
// =====================================================

const termNames = {

    "1": "1st Term",

    "2": "2nd Term",

    "3": "3rd Term"

};


// =====================================================
// VALIDATE TERM
// =====================================================

if (
    !["1", "2", "3"].includes(term)
) {

    alert(
        "Invalid term."
    );


    window.location.replace(
        "grade10-model-papers.html"
    );


    throw new Error(
        "Invalid term: " + term
    );

}


// =====================================================
// TITLE
// =====================================================

if (termTitle) {

    termTitle.textContent =
        `📚 Grade 10 - ${termNames[term]}`;

}


// =====================================================
// PAPER DATA
// =====================================================

const PAPERS = [

    {
        number: "01",
        title: "Model Paper - 01"
    },

    {
        number: "02",
        title: "Model Paper - 02"
    },

    {
        number: "03",
        title: "Model Paper - 03"
    },

    {
        number: "04",
        title: "Model Paper - 04"
    },

    {
        number: "05",
        title: "Model Paper - 05"
    }

];


// =====================================================
// FIREBASE
// =====================================================

let db;
let doc;
let getDoc;
let collection;
let onSnapshot;
let query;
let where;


// =====================================================
// LOAD FIREBASE MODULE
// =====================================================

async function loadFirebase() {

    try {

        const firebase =
            await import(
                "../firebase.js"
            );


        db =
            firebase.db;


        doc =
            firebase.doc;


        getDoc =
            firebase.getDoc;


        collection =
            firebase.collection;


        onSnapshot =
            firebase.onSnapshot;


        query =
            firebase.query;


        where =
            firebase.where;


        if (
            !db ||
            !doc ||
            !getDoc ||
            !collection ||
            !onSnapshot ||
            !query ||
            !where
        ) {

            throw new Error(
                "Firebase functions are missing from firebase.js"
            );

        }

    }
    catch (error) {

        console.error(
            "Firebase import error:",
            error
        );


        throw error;

    }

}


// =====================================================
// GET GRADE 10 SETTINGS
// =====================================================
//
// IMPORTANT:
// Admin saves:
//
// paperSettings / grade10
//
// NOT:
//
// paperSettings / settings
//
// =====================================================

async function getGrade10Settings() {

    const settingsRef =
        doc(
            db,
            "paperSettings",
            "grade10"
        );


    const snapshot =
        await getDoc(
            settingsRef
        );


    if (
        !snapshot.exists()
    ) {

        console.warn(
            "paperSettings/grade10 does not exist."
        );


        return {};

    }


    const settings =
        snapshot.data() || {};


    console.log(
        "Grade 10 Firebase settings:",
        settings
    );


    return settings;

}


// =====================================================
// CHECK PAPER ENABLED
// =====================================================
//
// Admin field example:
//
// grade10_term1_01
// grade10_term1_02
// grade10_term1_03
//
// =====================================================

function isPaperEnabled(
    settings,
    paperNumber
) {

    const fieldName =
        `grade10_term${term}_${paperNumber}`;


    console.log(
        "Checking:",
        fieldName,
        "=>",
        settings[fieldName]
    );


    // -------------------------------------------------
    // FIELD DOES NOT EXIST
    // -------------------------------------------------
    //
    // For safety, existing papers remain visible
    // until a setting has actually been saved.
    //

    if (
        !Object.prototype.hasOwnProperty.call(
            settings,
            fieldName
        )
    ) {

        return true;

    }


    // -------------------------------------------------
    // BOOLEAN
    // -------------------------------------------------

    return (
        settings[fieldName] === true
    );

}


// =====================================================
// CREATE PAPER CARD
// =====================================================

function createPaperCard(
    paper
) {

    const card =
        document.createElement(
            "div"
        );


    card.className =
        "paper-card";


    const settingId =
        `grade10_term${term}_${paper.number}`;


    card.dataset.settingId =
        settingId;


    card.innerHTML = `

        <div class="paper-icon">
            📘
        </div>

        <h2>
            ${escapeHTML(
                paper.title
            )}
        </h2>

        <p>
            Part A & Part B
        </p>

    `;


    card.addEventListener(
        "click",
        function () {

            window.location.href =
                `grade10-model-paper.html` +
                `?term=${encodeURIComponent(term)}` +
                `&paper=${encodeURIComponent(
                    paper.number
                )}`;

        }
    );


    return card;

}


// =====================================================
// ESCAPE HTML
// =====================================================

function escapeHTML(
    value
) {

    return String(
        value
    )

        .replace(
            /&/g,
            "&amp;"
        )

        .replace(
            /</g,
            "&lt;"
        )

        .replace(
            />/g,
            "&gt;"
        )

        .replace(
            /"/g,
            "&quot;"
        )

        .replace(
            /'/g,
            "&#039;"
        );

}


// =====================================================
// SHOW LOADING
// =====================================================

function showLoading() {

    if (!paperContainer) {
        return;
    }


    paperContainer.innerHTML = `

        <div
            style="
                grid-column:1/-1;
                background:#ffffff;
                padding:50px 25px;
                border-radius:20px;
                text-align:center;
                box-shadow:0 10px 30px rgba(0,0,0,.08);
            "
        >

            <div
                style="
                    font-size:40px;
                    margin-bottom:12px;
                "
            >
                ⏳
            </div>

            <h2>
                Loading Papers...
            </h2>

        </div>

    `;

}


// =====================================================
// SHOW NO PAPERS
// =====================================================

function showNoPapers() {

    if (!paperContainer) {
        return;
    }


    paperContainer.innerHTML = `

        <div
            style="
                grid-column:1/-1;
                background:#ffffff;
                padding:50px 25px;
                border-radius:20px;
                text-align:center;
                box-shadow:0 10px 30px rgba(0,0,0,.08);
            "
        >

            <div
                style="
                    font-size:50px;
                    margin-bottom:15px;
                "
            >
                🔒
            </div>

            <h2>
                No Papers Available
            </h2>

            <p
                style="
                    color:#64748b;
                    margin-bottom:20px;
                "
            >
                No model papers are currently
                available for this term.
            </p>

            <button
                type="button"
                id="backToTermsBtn"
                style="
                    border:0;
                    padding:12px 24px;
                    border-radius:10px;
                    background:#6d35f2;
                    color:white;
                    font-weight:600;
                    cursor:pointer;
                "
            >
                ← Back
            </button>

        </div>

    `;


    const backButton =
        document.getElementById(
            "backToTermsBtn"
        );


    if (backButton) {

        backButton.addEventListener(
            "click",
            function () {

                window.location.href =
                    "grade10-model-papers.html";

            }
        );

    }

}


// =====================================================
// SHOW ERROR
// =====================================================

function showError(
    error
) {

    console.error(
        "Grade 10 Term Error:",
        error
    );


    if (!paperContainer) {
        return;
    }


    paperContainer.innerHTML = `

        <div
            style="
                grid-column:1/-1;
                background:#ffffff;
                padding:45px 25px;
                border-radius:20px;
                text-align:center;
                box-shadow:0 10px 30px rgba(0,0,0,.08);
            "
        >

            <div
                style="
                    font-size:45px;
                    margin-bottom:15px;
                "
            >
                ⚠️
            </div>

            <h2>
                Unable to Load Papers
            </h2>

            <p
                style="
                    color:#64748b;
                    line-height:1.6;
                    max-width:650px;
                    margin:10px auto 20px;
                    word-break:break-word;
                "
            >
                ${escapeHTML(
                    error?.message ||
                    String(error)
                )}
            </p>

            <button
                type="button"
                id="retryPaperBtn"
                style="
                    border:0;
                    padding:12px 24px;
                    border-radius:10px;
                    background:#6d35f2;
                    color:white;
                    font-weight:600;
                    cursor:pointer;
                "
            >
                🔄 Try Again
            </button>

        </div>

    `;


    const retryButton =
        document.getElementById(
            "retryPaperBtn"
        );


    if (retryButton) {

        retryButton.addEventListener(
            "click",
            function () {

                window.location.reload();

            }
        );

    }

}


// =====================================================
// RENDER PAPERS
// =====================================================

async function renderPapers() {

    try {

        if (!paperContainer) {

            throw new Error(
                "paperContainer was not found."
            );

        }


        showLoading();


        // -------------------------------------------------
        // LOAD FIREBASE
        // -------------------------------------------------

        await loadFirebase();


        // -------------------------------------------------
        // LOAD SETTINGS
        // -------------------------------------------------

        const settings =
            await getGrade10Settings();


        // -------------------------------------------------
        // CLEAR
        // -------------------------------------------------

        paperContainer.innerHTML =
            "";


        let visibleCount =
            0;


        // -------------------------------------------------
        // CREATE ONLY ENABLED PAPERS
        // -------------------------------------------------

        PAPERS.forEach(
            paper => {

                const enabled =
                    isPaperEnabled(
                        settings,
                        paper.number
                    );


                console.log(
                    `${paper.title}:`,
                    enabled
                        ? "VISIBLE"
                        : "HIDDEN"
                );


                if (!enabled) {

                    return;

                }


                const card =
                    createPaperCard(
                        paper
                    );


                paperContainer.appendChild(
                    card
                );


                visibleCount++;

            }
        );


        // -------------------------------------------------
        // NO PAPERS
        // -------------------------------------------------

        if (
            visibleCount === 0
        ) {

            showNoPapers();

        }


        // -------------------------------------------------
        // ADMIN-ADDED CATEGORY PAPERS (REALTIME)
        // -------------------------------------------------

        startCategoryPapersListener(visibleCount);


        console.log(
            "================================"
        );

        console.log(
            "GRADE 10 TERM:",
            termNames[term]
        );

        console.log(
            "VISIBLE PAPERS:",
            visibleCount
        );

        console.log(
            "================================"
        );

    }
    catch (error) {

        showError(
            error
        );

    }

}




// =====================================================
// ADMIN-ADDED CATEGORY PAPERS (REALTIME)
// =====================================================
// Papers the admin adds under a term category
// (grade10PaperCategories / grade10CategoryPapers) are
// rendered here under their category heading, in
// addition to the 5 static model papers above. A paper
// is hidden when available === false or
// viewAllowed === false. View opens the uploaded PDF;
// Download appears only when downloadAllowed !== false.
// =====================================================

let categoryPapersWrap = null;
let categoryListenerStarted = false;
let staticPaperCount = 0;


function injectCategoryPaperStyles() {

    if (document.getElementById("catPaperStyles")) {
        return;
    }

    const style = document.createElement("style");

    style.id = "catPaperStyles";

    style.textContent = `
        #categoryPapersWrap { grid-column: 1 / -1; display: contents; }
        .cat-group-title { grid-column: 1 / -1; margin: 26px 0 4px; font-size: 19px; font-weight: 800; color: #f4f6ff; }
        .cat-group-title span { display: block; margin-bottom: 4px; font-size: 12px; font-weight: 800; letter-spacing: .08em; color: #a6ff2e; text-transform: uppercase; }
        .cat-paper-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
        .cat-paper-actions .mini-btn { border: 0; border-radius: 999px; padding: 9px 16px; font: inherit; font-size: 13px; font-weight: 800; cursor: pointer; color: #060708; background: #a6ff2e; }
        .cat-paper-actions .mini-btn.ghost { color: #f4f6ff; background: rgba(244, 246, 255, 0.12); border: 1px solid rgba(244, 246, 255, 0.25); }
        .cat-paper-actions .mini-dl { display: inline-flex; align-items: center; border-radius: 999px; padding: 9px 16px; font-size: 13px; font-weight: 800; text-decoration: none; color: #a6ff2e; background: transparent; border: 1px solid rgba(166, 255, 46, 0.55); }
    `;

    document.head.appendChild(style);

}


function createCategoryPaperCard(paper) {

    const card = document.createElement("div");
    card.className = "paper-card";

    const title =
        paper.title || ("Paper " + (paper.paperNo || ""));

    const safeTitle = escapeHTML(title);

    const fileName = String(title)
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "paper";

    card.innerHTML = `

        <div class="paper-icon">
            📘
        </div>

        <h2>
            ${safeTitle}
        </h2>

        <p>
            ${escapeHTML(paper.categoryTitle || "Paper category")} • Question paper
        </p>

        <div class="cat-paper-actions">
            <button type="button" class="mini-btn view-q">View Paper →</button>
            ${paper.answerPdfUrl
                ? `<button type="button" class="mini-btn ghost view-a">View Answers →</button>`
                : ""}
            ${paper.downloadAllowed !== false && paper.questionPdfUrl
                ? `<a class="mini-dl" href="${escapeHTML(paper.questionPdfUrl)}" download="${escapeHTML(fileName)}.pdf">↓ Download</a>`
                : ""}
        </div>

    `;

    const viewQ = card.querySelector(".view-q");

    if (viewQ) {
        viewQ.addEventListener("click", function () {
            window.open(paper.questionPdfUrl, "_blank", "noopener,noreferrer");
        });
    }

    const viewA = card.querySelector(".view-a");

    if (viewA && paper.answerPdfUrl) {
        viewA.addEventListener("click", function () {
            window.open(paper.answerPdfUrl, "_blank", "noopener,noreferrer");
        });
    }

    return card;

}


function renderCategoryPapers(papers) {

    if (!categoryPapersWrap) {
        return;
    }

    const visible = papers.filter(function (p) {
        return (
            p.available !== false &&
            p.viewAllowed !== false &&
            p.questionPdfUrl
        );
    });

    categoryPapersWrap.innerHTML = "";

    if (!visible.length) {

        // No dynamic papers: if the static list is also empty,
        // make sure the empty state is showing.
        if (
            staticPaperCount === 0 &&
            !document.getElementById("backToTermsBtn")
        ) {

            showNoPapers();

            // showNoPapers wipes the container — re-attach the wrap.
            paperContainer.appendChild(categoryPapersWrap);

        }

        return;

    }

    // Dynamic papers exist — drop the static empty state if showing.
    const emptyBackBtn =
        document.getElementById("backToTermsBtn");

    if (emptyBackBtn && emptyBackBtn.parentElement) {
        emptyBackBtn.parentElement.remove();
    }

    visible.sort(function (a, b) {
        return String(a.categoryTitle || "")
            .localeCompare(String(b.categoryTitle || "")) ||
            Number(a.paperNo || 0) - Number(b.paperNo || 0);
    });

    const groups = {};
    const order = [];

    visible.forEach(function (p) {

        const key =
            p.categoryId || p.categoryTitle || "other";

        if (!groups[key]) {
            groups[key] = [];
            order.push(key);
        }

        groups[key].push(p);

    });

    order.forEach(function (key) {

        const items = groups[key];

        const heading = document.createElement("h2");
        heading.className = "cat-group-title";
        heading.innerHTML =
            `<span>Paper category</span>` +
            escapeHTML(items[0].categoryTitle || "Papers");

        categoryPapersWrap.appendChild(heading);

        items.forEach(function (p) {
            categoryPapersWrap.appendChild(
                createCategoryPaperCard(p)
            );
        });

    });

}


function startCategoryPapersListener(staticCount) {

    staticPaperCount = staticCount;

    if (categoryListenerStarted) {
        return;
    }

    categoryListenerStarted = true;

    injectCategoryPaperStyles();

    if (!categoryPapersWrap) {

        categoryPapersWrap = document.createElement("div");
        categoryPapersWrap.id = "categoryPapersWrap";
        paperContainer.appendChild(categoryPapersWrap);

    }

    const papersQuery = query(
        collection(db, "grade10CategoryPapers"),
        where("term", "==", term)
    );

    onSnapshot(
        papersQuery,
        function (snapshot) {
            renderCategoryPapers(
                snapshot.docs.map(function (d) {
                    return { id: d.id, ...d.data() };
                })
            );
        },
        function (error) {
            console.error(
                "Category papers listener failed:",
                error
            );
        }
    );

}

// =====================================================
// START
// =====================================================

renderPapers();
