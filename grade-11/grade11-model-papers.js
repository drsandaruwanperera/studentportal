// =====================================================
// GRADE 11 TOP RANKING - TERM SELECTION
// =====================================================

import {
    db,
    doc,
    getDoc
} from "../firebase.js";


// =====================================================
// FIREBASE SETTINGS
// =====================================================

const SETTINGS_DOCUMENT =
    "grade11";


// =====================================================
// TERM CONFIGURATION
// =====================================================

const TERM_CONFIG = [

    {
        id: "term1",

        title:
            "1st Term",

        subtitle:
            "Grade 11 TOP Ranking Papers",

        url:
            "grade11-term1.html",

        fields: [

            "grade11_term1_01",
            "grade11_term1_02",
            "grade11_term1_03",
            "grade11_term1_04",
            "grade11_term1_05"

        ]

    },


    {
        id: "term2",

        title:
            "2nd Term",

        subtitle:
            "Grade 11 TOP Ranking Papers",

        url:
            "grade11-term2.html",

        fields: [

            "grade11_term2_01",
            "grade11_term2_02",
            "grade11_term2_03",
            "grade11_term2_04",
            "grade11_term2_05"

        ]

    },


    {
        id: "term3",

        title:
            "3rd Term",

        subtitle:
            "Grade 11 TOP Ranking Papers",

        url:
            "grade11-term3.html",

        fields: [

            "grade11_term3_01",
            "grade11_term3_02",
            "grade11_term3_03",
            "grade11_term3_04",
            "grade11_term3_05"

        ]

    }

];


// =====================================================
// ELEMENT
// =====================================================

const termGrid =
    document.getElementById(
        "termGrid"
    );


// =====================================================
// CHECK ANY ENABLED
// =====================================================

function hasEnabledPaper(
    settings,
    fields
) {

    return fields.some(
        function(field) {

            return (
                settings[field] === true
            );

        }
    );

}


// =====================================================
// CREATE TERM CARD
// =====================================================

function createTermCard(
    term
) {

    const card =
        document.createElement(
            "a"
        );


    card.className =
        "study-card term-card";


    card.href =
        term.url;


    card.innerHTML = `

        <span class="ic">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
        </span>

        <h3>
            ${term.title}
        </h3>

        <p>
            ${term.subtitle}
        </p>

        <span class="go">
            Open papers →
        </span>

    `;


    return card;

}


// =====================================================
// LOAD FIREBASE SETTINGS
// =====================================================

async function loadTermVisibility() {

    if (
        !termGrid
    ) {

        console.error(
            "termGrid not found."
        );

        return;

    }


    // -------------------------------------------------
    // Loading message
    // -------------------------------------------------

    termGrid.innerHTML = `

        <div class="term-loading">
            Loading TOP Ranking Papers...
        </div>

    `;


    try {

        // -------------------------------------------------
        // GET GRADE 11 SETTINGS
        // -------------------------------------------------

        const settingsRef =
            doc(
                db,
                "paperSettings",
                SETTINGS_DOCUMENT
            );


        const snapshot =
            await getDoc(
                settingsRef
            );


        // -------------------------------------------------
        // NO DOCUMENT
        // -------------------------------------------------

        if (
            !snapshot.exists()
        ) {

            console.warn(
                "Grade 11 paper settings not found."
            );


            termGrid.innerHTML = `

                <div class="empty-card">
                    <span class="e-ic"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>
                    <h3>No TOP Ranking Papers Available</h3>
                    <p>Please check again later.</p>
                </div>

            `;


            return;

        }


        const settings =
            snapshot.data();


        console.log(
            "Grade 11 Settings:",
            settings
        );


        // -------------------------------------------------
        // CLEAR GRID
        // -------------------------------------------------

        termGrid.innerHTML =
            "";


        let visibleTerms =
            0;


        // -------------------------------------------------
        // CREATE ONLY ENABLED TERMS
        // -------------------------------------------------

        TERM_CONFIG.forEach(
            function(term) {

                const enabled =
                    hasEnabledPaper(
                        settings,
                        term.fields
                    );


                console.log(
                    term.title,
                    enabled
                        ? "VISIBLE"
                        : "HIDDEN"
                );


                if (
                    !enabled
                ) {

                    return;

                }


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


        // -------------------------------------------------
        // NOTHING AVAILABLE
        // -------------------------------------------------

        if (
            visibleTerms === 0
        ) {

            termGrid.innerHTML = `

                <div class="empty-card">
                    <span class="e-ic"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>
                    <h3>No TOP Ranking Papers Available</h3>
                    <p>Please check again later.</p>
                </div>

            `;

        }


    }
    catch (error) {

        console.error(
            "Failed to load Grade 11 paper settings:",
            error
        );


        termGrid.innerHTML = `

            <div class="term-loading" style="color: #f87171;">
                Failed to load paper availability.
            </div>

        `;

    }

}


// =====================================================
// INITIALIZE
// =====================================================

loadTermVisibility();


// =====================================================
// CONSOLE
// =====================================================

console.log(
    "===================================="
);

console.log(
    "GRADE 11 TOP RANKING"
);

console.log(
    "Dynamic term visibility active."
);

console.log(
    "===================================="
);
