// =====================================================
// FIREBASE IMPORTS
// =====================================================

import {
    db,
    collection,
    getDocs,
    doc,
    setDoc
} from "./firebase.js";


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

const adminUsername =
    sessionStorage.getItem("adminUsername") || "Admin";


if (!adminLoggedIn) {

    window.location.replace(
        "admin-login.html"
    );

}


const isSuperAdmin =
    adminRole === "superadmin" ||
    adminRole === "full";


if (!isSuperAdmin) {

    alert(
        "Access denied. Super Administrator only."
    );

    window.location.replace(
        "admin.html"
    );

}


// =====================================================
// ELEMENTS
// =====================================================

// Support both old and current HTML IDs

const enableAllBtn =
    document.getElementById("enableAll") ||
    document.getElementById("enableAllBtn");


const disableAllBtn =
    document.getElementById("disableAll") ||
    document.getElementById("disableAllBtn");


const saveSettingsBtn =
    document.getElementById("saveSettings") ||
    document.getElementById("saveSettingsBtn");


const changesStatus =
    document.getElementById(
        "changesStatus"
    );


const logoutBtn =
    document.getElementById(
        "logoutBtn"
    );


// =====================================================
// PAPER CONFIGURATION
// =====================================================

const PAPER_CONFIG = {

    grade10: {

        groups: [

            {
                id: "term1",
                title: "1st Term",
                subtitle: "Model Papers",
                type: "model",
                count: 5
            },

            {
                id: "term2",
                title: "2nd Term",
                subtitle: "Model Papers",
                type: "model",
                count: 5
            },

            {
                id: "term3",
                title: "3rd Term",
                subtitle: "Model Papers",
                type: "model",
                count: 5
            }

        ]

    },


    grade11: {

        groups: [

            {
                id: "term1",
                title: "1st Term",
                subtitle: "Top Ranking Papers",
                type: "top-ranking",
                count: 5
            },

            {
                id: "term2",
                title: "2nd Term",
                subtitle: "Top Ranking Papers",
                type: "top-ranking",
                count: 5
            },

            {
                id: "term3",
                title: "3rd Term",
                subtitle: "Top Ranking Papers",
                type: "top-ranking",
                count: 5
            },

            {
                id: "past",
                title: "Past Papers",
                subtitle: "2016 - 2025",
                type: "past",

                years: [
                    2016,
                    2017,
                    2018,
                    2019,
                    2020,
                    2021,
                    2022,
                    2023,
                    2024,
                    2025
                ]

            }

        ]

    }

};


// =====================================================
// STATE
// =====================================================

let paperSettings = {

    grade10: {

        modelPapersEnabled: true,

        pastPapersEnabled: true

    },


    grade11: {},


    al: {

        modelPaperEnabled: true,

        provincePaperEnabled: true,

        modelPaperDashboardEnabled: true,

        provincePaperDashboardEnabled: true

    }

};


let hasUnsavedChanges = false;


// =====================================================
// ADMIN INFORMATION
// =====================================================

const adminUsernameElement =
    document.getElementById(
        "adminUsername"
    );


const adminRoleElement =
    document.getElementById(
        "adminRole"
    );


if (adminUsernameElement) {

    adminUsernameElement.textContent =
        adminUsername;

}


if (adminRoleElement) {

    adminRoleElement.textContent =
        "Super Administrator";

}


// =====================================================
// LOGOUT
// =====================================================

if (logoutBtn) {

    logoutBtn.addEventListener(
        "click",
        function () {

            if (
                !confirm(
                    "Logout from Admin Panel?"
                )
            ) {

                return;

            }


            sessionStorage.removeItem(
                "adminLoggedIn"
            );

            sessionStorage.removeItem(
                "adminRole"
            );

            sessionStorage.removeItem(
                "adminUsername"
            );


            window.location.replace(
                "admin-login.html"
            );

        }
    );

}


// =====================================================
// CHANGE STATUS
// =====================================================

function markChanged() {

    hasUnsavedChanges = true;


    if (changesStatus) {

        changesStatus.textContent =
            "Unsaved changes";

        changesStatus.style.color =
            "#dc2626";

    }

}


// =====================================================
// CLEAR CHANGE STATUS
// =====================================================

function clearChanged() {

    hasUnsavedChanges = false;


    if (changesStatus) {

        changesStatus.textContent =
            "No unsaved changes";

        changesStatus.style.color =
            "";

    }

}


// =====================================================
// FIELD NAME
// =====================================================

function getFieldName(
    category,
    group,
    number
) {

    return (
        category +
        "_" +
        group +
        "_" +
        String(number).padStart(
            2,
            "0"
        )
    );

}


// =====================================================
// GET PAPER VALUE
// =====================================================

function getPaperValue(
    category,
    field
) {

    return (
        paperSettings?.[
            category
        ]?.[field] === true
    );

}


// =====================================================
// SET PAPER VALUE
// =====================================================

function setPaperValue(
    category,
    field,
    value
) {

    if (
        !paperSettings[
            category
        ]
    ) {

        paperSettings[
            category
        ] = {};

    }


    paperSettings[
        category
    ][field] = value;

}


// =====================================================
// CREATE PAPER ITEM
// =====================================================

function createPaperItem(
    category,
    group,
    number,
    label
) {

    const field =
        getFieldName(
            category,
            group.id,
            number
        );


    const enabled =
        getPaperValue(
            category,
            field
        );


    const item =
        document.createElement(
            "div"
        );


    item.className =
        "paper-item";


    item.dataset.category =
        category;


    item.dataset.field =
        field;


    item.innerHTML = `

        <div class="paper-info">

            <div class="paper-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
            </div>

            <div class="paper-details">

                <strong>
                    ${label}
                </strong>

                <span
                    class="paper-status ${
                        enabled
                            ? "active"
                            : "disabled"
                    }"
                >
                    ${
                        enabled
                            ? "Available to students"
                            : "Currently disabled"
                    }
                </span>

            </div>

        </div>


        <div class="paper-actions">

            <label class="switch">

                <input
                    type="checkbox"
                    class="paper-checkbox"
                    ${enabled ? "checked" : ""}
                >

                <span class="slider"></span>

            </label>

        </div>

    `;


    const checkbox =
        item.querySelector(
            ".paper-checkbox"
        );


    checkbox.addEventListener(
        "change",
        function () {

            setPaperValue(
                category,
                field,
                checkbox.checked
            );


            const status =
                item.querySelector(
                    ".paper-status"
                );


            if (status) {

                status.textContent =
                    checkbox.checked
                        ? "Available to students"
                        : "Currently disabled";


                status.classList.toggle(
                    "active",
                    checkbox.checked
                );


                status.classList.toggle(
                    "disabled",
                    !checkbox.checked
                );

            }


            markChanged();

        }
    );


    return item;

}


// =====================================================
// CREATE GROUP
// =====================================================

function createGroup(
    category,
    group
) {

    const wrapper =
        document.createElement(
            "div"
        );


    wrapper.className =
        "paper-group";


    // -------------------------------------------------
    // HEADER
    // -------------------------------------------------

    const header =
        document.createElement(
            "div"
        );


    header.className =
        "paper-group-header";


    header.innerHTML = `

        <div>

            <span class="paper-group-label">
                ${group.title}
            </span>

            <h3>
                ${group.subtitle}
            </h3>

        </div>


        <button
            type="button"
            class="group-toggle"
        >
            Expand
        </button>

    `;


    wrapper.appendChild(
        header
    );


    // -------------------------------------------------
    // LIST
    // -------------------------------------------------

    const list =
        document.createElement(
            "div"
        );


    list.className =
        "paper-group-list";


    list.style.display =
        "none";


    // -------------------------------------------------
    // MODEL / TOP RANKING
    // -------------------------------------------------

    if (group.count) {

        for (
            let i = 1;
            i <= group.count;
            i++
        ) {

            let label;


            if (
                group.type ===
                "top-ranking"
            ) {

                label =
                    `Top Ranking ${String(i).padStart(2, "0")}`;

            }
            else {

                label =
                    `Model Paper ${String(i).padStart(2, "0")}`;

            }


            list.appendChild(
                createPaperItem(
                    category,
                    group,
                    i,
                    label
                )
            );

        }

    }


    // -------------------------------------------------
    // PAST PAPERS
    // -------------------------------------------------

    if (group.years) {

        group.years.forEach(
            function (
                year,
                index
            ) {

                list.appendChild(
                    createPaperItem(
                        category,
                        group,
                        index + 1,
                        `Past Paper ${year}`
                    )
                );

            }
        );

    }


    wrapper.appendChild(
        list
    );


    // -------------------------------------------------
    // EXPAND / COLLAPSE
    // -------------------------------------------------

    const toggle =
        header.querySelector(
            ".group-toggle"
        );


    toggle.addEventListener(
        "click",
        function () {

            const isHidden =
                list.style.display ===
                "none";


            if (isHidden) {

                list.style.display =
                    "block";

                toggle.textContent =
                    "Collapse";

            }
            else {

                list.style.display =
                    "none";

                toggle.textContent =
                    "Expand";

            }

        }
    );


    return wrapper;

}


// =====================================================
// RENDER CATEGORY
// =====================================================

function renderCategory(
    category
) {

    const config =
        PAPER_CONFIG[
            category
        ];


    if (!config) {

        return;

    }


    const container =
        document.getElementById(
            category === "grade10"
                ? "grade10PaperList"
                : "grade11PaperList"
        );


    if (!container) {

        return;

    }


    container.innerHTML =
        "";


    config.groups.forEach(
        function (group) {

            container.appendChild(
                createGroup(
                    category,
                    group
                )
            );

        }
    );

}


// =====================================================
// GRADE 10 DASHBOARD CONTROLS
// =====================================================
// The Grade 10 dashboard controls are STATIC HTML now
// (#grade10DashboardControls inside the Grade 10 card).
// This only syncs the two toggles with Firestore state
// and wires their change listeners once — it never
// rebuilds the block, so re-rendering the paper list
// (renderCategory clears #grade10PaperList) can no
// longer wipe the controls, and there are no inline
// light-theme styles any more (paper-settings.css owns
// the LMT styling).
// =====================================================

function createGrade10DashboardControls() {

    const modelToggle =
        document.getElementById(
            "grade10ModelDashboardToggle"
        );


    const pastToggle =
        document.getElementById(
            "grade10PastDashboardToggle"
        );


    if (modelToggle) {

        modelToggle.checked =
            paperSettings.grade10.modelPapersEnabled === true;


        if (!modelToggle.dataset.wired) {

            modelToggle.dataset.wired =
                "true";


            modelToggle.addEventListener(
                "change",
                function () {

                    paperSettings.grade10.modelPapersEnabled =
                        modelToggle.checked;

                    markChanged();

                }
            );

        }

    }


    if (pastToggle) {

        pastToggle.checked =
            paperSettings.grade10.pastPapersEnabled === true;


        if (!pastToggle.dataset.wired) {

            pastToggle.dataset.wired =
                "true";


            pastToggle.addEventListener(
                "change",
                function () {

                    paperSettings.grade10.pastPapersEnabled =
                        pastToggle.checked;

                    markChanged();

                }
            );

        }

    }

}


// =====================================================
// // A/L PAPER MANAGEMENT
// =====================================================
// The A/L controls are STATIC HTML now — one set in the
// A/L 2027 card and a mirror set in the A/L 2028 card,
// both wired to the SAME paperSettings.al fields (the
// Firestore paperSettings/al doc has no 2027/2028
// split). Nothing is generated here any more: the old
// version appended a second set of controls with
// DUPLICATE ids (alModelPaperToggle etc.) inside
// #alPaperList, so getElementById only ever found the
// static ones and the generated copies were dead.
// This is now just a sync call, kept as a function so
// the existing Enable All / Disable All / load call
// sites keep working unchanged.
// =====================================================

function createALManagement() {

    setupALControls();

}


// =====================================================
// // SETUP A/L CONTROLS
// =====================================================
// Wires every A/L toggle by its data-al-field attribute
// (field name in the paperSettings/al doc). Both A/L
// cards carry the same four fields, so flipping a
// switch in the A/L 2027 card updates the A/L 2028
// card too, and vice versa. Listeners attach once
// (dataset.wired guard) because Enable All / Disable
// All re-run this on every click.
// =====================================================

function setupALControls() {

    if (!paperSettings.al) {

        paperSettings.al = {

            modelPaperEnabled: true,

            provincePaperEnabled: true,

            modelPaperDashboardEnabled: true,

            provincePaperDashboardEnabled: true

        };

    }


    syncALToggleStates();


    document
        .querySelectorAll(
            "[data-al-field]"
        )
        .forEach(
            function (toggle) {

                if (toggle.dataset.wired) {

                    return;

                }


                toggle.dataset.wired =
                    "true";


                toggle.addEventListener(
                    "change",
                    function () {

                        paperSettings.al[
                            toggle.dataset.alField
                        ] = toggle.checked;


                        syncALToggleStates();

                        syncALStatus();

                        markChanged();

                    }
                );

            }
        );


    syncALStatus();

}


// =====================================================
// SYNC A/L TOGGLE STATES
// =====================================================

function syncALToggleStates() {

    document
        .querySelectorAll(
            "[data-al-field]"
        )
        .forEach(
            function (toggle) {

                toggle.checked =
                    paperSettings.al[
                        toggle.dataset.alField
                    ] !== false;

            }
        );

}


// =====================================================
// SYNC A/L STATUS LABELS
// =====================================================

function syncALStatus() {

    const pairs = [

        [
            "alModelPaperStatus",
            "modelPaperEnabled"
        ],

        [
            "alProvincePaperStatus",
            "provincePaperEnabled"
        ],

        [
            "al2028ModelPaperStatus",
            "modelPaperEnabled"
        ],

        [
            "al2028ProvincePaperStatus",
            "provincePaperEnabled"
        ]

    ];


    pairs.forEach(
        function (pair) {

            const status =
                document.getElementById(
                    pair[0]
                );


            if (!status) {

                return;

            }


            const enabled =
                paperSettings.al[
                    pair[1]
                ] !== false;


            status.textContent =
                enabled
                    ? "Available to students"
                    : "Currently disabled";


            status.classList.toggle(
                "active",
                enabled
            );


            status.classList.toggle(
                "disabled",
                !enabled
            );

        }
    );

}


// =====================================================
// SECTION EXPAND / COLLAPSE
// =====================================================
// The section-toggle buttons in the HTML were never
// wired up. Collapse/expand just that card's body.
// =====================================================

function setupSectionToggles() {

    document
        .querySelectorAll(
            "[data-section-toggle]"
        )
        .forEach(
            function (btn) {

                if (btn.dataset.wired) {

                    return;

                }


                btn.dataset.wired =
                    "true";


                btn.addEventListener(
                    "click",
                    function () {

                        const section =
                            btn.closest(
                                ".paper-section"
                            );


                        const body =
                            section
                                ? section.querySelector(
                                    ".paper-section-body"
                                )
                                : null;


                        if (!body) {

                            return;

                        }


                        const collapsed =
                            body.classList.toggle(
                                "collapsed"
                            );


                        btn.textContent =
                            collapsed
                                ? "Expand"
                                : "Collapse";

                    }
                );

            }
        );

}


// =====================================================
// // LOAD FIREBASE SETTINGS
// =====================================================

async function loadSettings() {

    try {

        console.log(
            "📚 Loading paper settings..."
        );


        const snapshot =
            await getDocs(
                collection(
                    db,
                    "paperSettings"
                )
            );


        paperSettings = {

            grade10: {

                modelPapersEnabled: true,

                pastPapersEnabled: true

            },

            grade11: {},

            al: {

                modelPaperEnabled: true,

                provincePaperEnabled: true,

                modelPaperDashboardEnabled: true,

                provincePaperDashboardEnabled: true

            }

        };


        snapshot.forEach(
            function (paperDoc) {

                const id =
                    paperDoc.id
                        .toLowerCase();


                const data =
                    paperDoc.data();


                // -----------------------------------------
                // GRADE 10
                // -----------------------------------------

                if (
                    id === "grade10"
                ) {

                    paperSettings.grade10 = {

                        ...data,

                        modelPapersEnabled:
                            data.modelPapersEnabled !== false,

                        pastPapersEnabled:
                            data.pastPapersEnabled !== false

                    };

                }


                // -----------------------------------------
                // GRADE 11
                // -----------------------------------------

                if (
                    id === "grade11"
                ) {

                    paperSettings.grade11 =
                        data;

                }


                // -----------------------------------------
                // A/L
                // -----------------------------------------

                if (
                    id === "al"
                ) {

                    paperSettings.al = {

                        ...data,

                        modelPaperEnabled:
                            data.modelPaperEnabled !== false,

                        provincePaperEnabled:
                            data.provincePaperEnabled !== false,

                        modelPaperDashboardEnabled:
                            data.modelPaperDashboardEnabled !== false,

                        provincePaperDashboardEnabled:
                            data.provincePaperDashboardEnabled !== false

                    };

                }

            }
        );


        console.log(
            "✅ Firebase settings:",
            paperSettings
        );


        // =================================================
        // RENDER EXISTING GRADE 10
        // =================================================

        renderCategory(
            "grade10"
        );


        // =================================================
        // RENDER EXISTING GRADE 11
        // =================================================

        renderCategory(
            "grade11"
        );


        // =================================================
        // GRADE 10 CONTROLS
        // =================================================

        createGrade10DashboardControls();


        // =================================================
        // A/L CONTROLS
        // =================================================

        createALManagement();


        clearChanged();


        console.log(
            "✅ Paper management loaded successfully."
        );

    }
    catch (error) {

        console.error(
            "❌ Paper settings load error:",
            error
        );


        alert(
            "Failed to load paper settings.\n\n" +
            error.message
        );

    }

}


// =====================================================
// GET ALL PAPER FIELDS
// =====================================================

function getAllPaperFields() {

    const fields = [];


    Object.keys(
        PAPER_CONFIG
    ).forEach(
        function (category) {

            PAPER_CONFIG[
                category
            ].groups.forEach(
                function (group) {

                    if (group.count) {

                        for (
                            let i = 1;
                            i <= group.count;
                            i++
                        ) {

                            fields.push({

                                category:
                                    category,

                                field:
                                    getFieldName(
                                        category,
                                        group.id,
                                        i
                                    )

                            });

                        }

                    }


                    if (group.years) {

                        group.years.forEach(
                            function (
                                year,
                                index
                            ) {

                                fields.push({

                                    category:
                                        category,

                                    field:
                                        getFieldName(
                                            category,
                                            group.id,
                                            index + 1
                                        )

                                });

                            }
                        );

                    }

                }
            );

        }
    );


    return fields;

}


// =====================================================
// ENABLE ALL
// =====================================================

if (enableAllBtn) {

    enableAllBtn.addEventListener(
        "click",
        function () {

            getAllPaperFields().forEach(
                function (item) {

                    setPaperValue(
                        item.category,
                        item.field,
                        true
                    );

                }
            );


            // Grade 10

            paperSettings.grade10.modelPapersEnabled =
                true;

            paperSettings.grade10.pastPapersEnabled =
                true;


            // Grade 11 remains existing fields,
            // all generated paper fields already ON.


            // A/L

            paperSettings.al.modelPaperEnabled =
                true;

            paperSettings.al.provincePaperEnabled =
                true;

            paperSettings.al.modelPaperDashboardEnabled =
                true;

            paperSettings.al.provincePaperDashboardEnabled =
                true;


            renderCategory(
                "grade10"
            );


            renderCategory(
                "grade11"
            );


            createGrade10DashboardControls();


            createALManagement();


            markChanged();

        }
    );

}


// =====================================================
// DISABLE ALL
// =====================================================

if (disableAllBtn) {

    disableAllBtn.addEventListener(
        "click",
        function () {

            if (
                !confirm(
                    "Disable all Grade 10, Grade 11 and A/L papers and dashboard buttons?"
                )
            ) {

                return;

            }


            getAllPaperFields().forEach(
                function (item) {

                    setPaperValue(
                        item.category,
                        item.field,
                        false
                    );

                }
            );


            // Grade 10

            paperSettings.grade10.modelPapersEnabled =
                false;

            paperSettings.grade10.pastPapersEnabled =
                false;


            // A/L

            paperSettings.al.modelPaperEnabled =
                false;

            paperSettings.al.provincePaperEnabled =
                false;

            paperSettings.al.modelPaperDashboardEnabled =
                false;

            paperSettings.al.provincePaperDashboardEnabled =
                false;


            renderCategory(
                "grade10"
            );


            renderCategory(
                "grade11"
            );


            createGrade10DashboardControls();


            createALManagement();


            markChanged();

        }
    );

}


// =====================================================
// SAVE SETTINGS
// =====================================================

if (saveSettingsBtn) {

    saveSettingsBtn.addEventListener(
        "click",
        async function () {

            if (!hasUnsavedChanges) {

                alert(
                    "There are no changes to save."
                );

                return;

            }


            saveSettingsBtn.disabled =
                true;


            const originalHtml =
                saveSettingsBtn.innerHTML;


            saveSettingsBtn.textContent =
                "Saving...";


            try {

                // -----------------------------------------
                // SAVE GRADE 10
                // -----------------------------------------

                await setDoc(
                    doc(
                        db,
                        "paperSettings",
                        "grade10"
                    ),
                    paperSettings.grade10
                );


                // -----------------------------------------
                // SAVE GRADE 11
                // -----------------------------------------

                await setDoc(
                    doc(
                        db,
                        "paperSettings",
                        "grade11"
                    ),
                    paperSettings.grade11
                );


                // -----------------------------------------
                // SAVE A/L
                // -----------------------------------------

                await setDoc(
                    doc(
                        db,
                        "paperSettings",
                        "al"
                    ),
                    paperSettings.al
                );


                clearChanged();


                console.log(
                    "✅ Grade 10 saved:",
                    paperSettings.grade10
                );


                console.log(
                    "✅ Grade 11 saved:",
                    paperSettings.grade11
                );


                console.log(
                    "✅ A/L saved:",
                    paperSettings.al
                );


                alert(
                    "Paper settings saved successfully."
                );

            }
            catch (error) {

                console.error(
                    "❌ Save error:",
                    error
                );


                alert(
                    "Failed to save settings.\n\n" +
                    error.message
                );

            }
            finally {

                saveSettingsBtn.disabled =
                    false;


                saveSettingsBtn.innerHTML =
                    originalHtml ||
                    "Save Changes";

            }

        }
    );

}
else {

    console.error(
        "❌ Save button not found. Expected #saveSettings."
    );

}


// =====================================================
// UNSAVED CHANGES WARNING
// =====================================================

window.addEventListener(
    "beforeunload",
    function (event) {

        if (
            !hasUnsavedChanges
        ) {

            return;

        }


        event.preventDefault();

        event.returnValue =
            "";

    }
);


// =====================================================
// INITIAL LOAD
// =====================================================

setupSectionToggles();

loadSettings();


// =====================================================
// CONSOLE
// =====================================================

console.log(
    "===================================="
);

console.log(
    "📚 PAPER MANAGEMENT"
);

console.log(
    "Admin:",
    adminUsername
);

console.log(
    "Role:",
    adminRole
);

console.log(
    "Grade 10: ACTIVE"
);

console.log(
    "Grade 11: ACTIVE"
);

console.log(
    "A/L: ACTIVE"
);

console.log(
    "A/L Model Paper: ACTIVE"
);

console.log(
    "A/L Province Paper: ACTIVE"
);

console.log(
    "Firebase Save: ACTIVE"
);

console.log(
    "===================================="
);
