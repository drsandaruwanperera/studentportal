import {
    db,
    doc,
    getDoc
} from "../firebase.js";


// =====================================================
// ELEMENT
// =====================================================

const termGrid =
    document.getElementById("termGrid");


// =====================================================
// TERM DATA
// =====================================================

const TERMS = [

    {
        number: "1",
        title: "1st Term",
        description: "Grade 10 Model Papers"
    },

    {
        number: "2",
        title: "2nd Term",
        description: "Grade 10 Model Papers"
    },

    {
        number: "3",
        title: "3rd Term",
        description: "Grade 10 Model Papers"
    }

];


// =====================================================
// ERROR DISPLAY
// =====================================================

function showError(error) {

    console.error(
        "Grade 10 Model Papers Error:",
        error
    );


    if (!termGrid) {
        return;
    }


    const message =
        error?.message ||
        String(error) ||
        "Unknown error";


    termGrid.innerHTML = `

        <div
            class="empty-card"
            style="grid-column:1/-1;margin:0;"
        >

            <div class="e-ic">
                ${BOOK_ICON}
            </div>


            <h3>
                Unable to Load Model Papers
            </h3>


            <p>
                ${escapeHTML(message)}
            </p>


            <button
                type="button"
                id="retryBtn"
                class="btn-lime"
                style="margin-top:16px;"
            >
                Try Again
            </button>

        </div>

    `;


    const retryBtn =
        document.getElementById(
            "retryBtn"
        );


    if (retryBtn) {

        retryBtn.addEventListener(
            "click",
            () => {

                window.location.reload();

            }
        );

    }

}


// =====================================================
// ESCAPE HTML
// =====================================================

function escapeHTML(value) {

    return String(value)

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
// GET PAPER SETTINGS
// =====================================================

async function getPaperSettings() {

    console.log(
        "Reading Firestore settings..."
    );


    const settingsRef =
        doc(
            db,
            "paperSettings",
            "settings"
        );


    const snapshot =
        await getDoc(
            settingsRef
        );


    if (
        !snapshot.exists()
    ) {

        console.warn(
            "paperSettings/settings does not exist."
        );


        return {};

    }


    const settings =
        snapshot.data() || {};


    console.log(
        "Firestore settings:",
        settings
    );


    return settings;

}


// =====================================================
// CHECK TERM STATUS
// =====================================================

function isTermEnabled(
    settings,
    termNumber
) {

    const settingId =
        `grade10_term${termNumber}_enabled`;


    console.log(
        "Checking term:",
        settingId,
        "=>",
        settings[settingId]
    );


    // =============================================
    // NO SETTING = ENABLED
    // =============================================

    if (
        !Object.prototype.hasOwnProperty.call(
            settings,
            settingId
        )
    ) {

        return true;

    }


    return (
        settings[settingId] === true
    );

}


// =====================================================
// CARD ICON (SVG, matching the LMT page design)
// =====================================================

const BOOK_ICON =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';


// =====================================================
// CREATE TERM CARD
// =====================================================

function createTermCard(term) {

    const card =
        document.createElement(
            "a"
        );


    card.className =
        "study-card term-card";


    card.href =
        `grade10-term.html?term=${encodeURIComponent(
            term.number
        )}`;


    card.innerHTML = `

        <span class="ic">
            ${BOOK_ICON}
        </span>


        <h3>
            ${escapeHTML(
                term.title
            )}
        </h3>


        <p>
            ${escapeHTML(
                term.description
            )}
        </p>


        <span class="go">
            Open papers
            <span aria-hidden="true">→</span>
        </span>

    `;


    return card;

}


// =====================================================
// NO TERMS
// =====================================================

function showNoTerms() {

    termGrid.innerHTML = `

        <div
            class="empty-card"
            style="grid-column:1/-1;margin:0;"
        >

            <div class="e-ic">
                ${BOOK_ICON}
            </div>


            <h3>
                No Model Papers Available
            </h3>


            <p>
                Model papers are currently unavailable.
            </p>

        </div>

    `;

}


// =====================================================
// LOAD TERMS
// =====================================================

async function loadTerms() {

    try {

        console.log(
            "======================================"
        );

        console.log(
            "GRADE 10 MODEL PAPERS"
        );

        console.log(
            "Starting..."
        );

        console.log(
            "======================================"
        );


        // =============================================
        // CHECK HTML ELEMENT
        // =============================================

        if (!termGrid) {

            throw new Error(
                "termGrid was not found in grade10-model-papers.html"
            );

        }


        // =============================================
        // LOADING
        // =============================================

        termGrid.innerHTML = `

            <div class="term-loading">
                Loading...
            </div>

        `;


        // =============================================
        // GET SETTINGS
        // =============================================

        const settings =
            await getPaperSettings();


        // =============================================
        // CLEAR
        // =============================================

        termGrid.innerHTML =
            "";


        let visibleTerms =
            0;


        // =============================================
        // BUILD TERMS
        // =============================================

        TERMS.forEach(
            term => {

                const enabled =
                    isTermEnabled(
                        settings,
                        term.number
                    );


                console.log(
                    term.title,
                    enabled
                        ? "ACTIVE"
                        : "DISABLED"
                );


                // =====================================
                // HIDE DISABLED TERM
                // =====================================

                if (!enabled) {

                    return;

                }


                // =====================================
                // SHOW ACTIVE TERM
                // =====================================

                const card =
                    createTermCard(
                        term
                    );


                termGrid.appendChild(
                    card
                );


                visibleTerms++;

            }
        );


        // =============================================
        // NO ACTIVE TERMS
        // =============================================

        if (
            visibleTerms === 0
        ) {

            showNoTerms();

        }


        console.log(
            "Visible terms:",
            visibleTerms
        );


        console.log(
            "Grade 10 Model Papers loaded successfully."
        );

    }

    catch (error) {

        showError(
            error
        );

    }

}


// =====================================================
// START
// =====================================================

loadTerms();
