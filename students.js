// =====================================================
// STUDENT MANAGEMENT SYSTEM
// =====================================================

import {
    db,
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    onSnapshot
} from "./firebase.js";

import {
    resolveStudentCohort
} from "./student-cohort.js?v=al-routing-20261214";

import {
    normalizePhoneNumber,
    studentPhone
} from "./sms-shared.js?v=1";


// =====================================================
// ADMIN SESSION
// =====================================================

const adminLoggedIn =
    sessionStorage.getItem(
        "adminLoggedIn"
    ) === "true";


const adminRole =
    (
        sessionStorage.getItem(
            "adminRole"
        ) || ""
    )
        .trim()
        .toLowerCase()
        .replace(
            /[\s_-]+/g,
            ""
        );


const adminUsername =
    sessionStorage.getItem(
        "adminUsername"
    ) ||
    "Admin";


if (!adminLoggedIn) {

    window.location.replace(
        "admin-login.html"
    );

}


// =====================================================
// ELEMENTS
// =====================================================

const studentTable =
    document.getElementById(
        "studentTable"
    );


const searchInput =
    document.getElementById(
        "search"
    );


const typeFilter =
    document.getElementById(
        "typeFilter"
    );


const statusFilter =
    document.getElementById(
        "statusFilter"
    );


// =====================================================
// ADD STUDENT
// =====================================================

const addStudentBtn =
    document.getElementById(
        "addStudentBtn"
    );


const addModal =
    document.getElementById(
        "addModal"
    );


const closeAdd =
    document.getElementById(
        "closeAdd"
    );


const cancelAdd =
    document.getElementById(
        "cancelAdd"
    );


const saveNewStudent =
    document.getElementById(
        "saveNewStudent"
    );


const newStudentGrade =
    document.getElementById(
        "newStudentGrade"
    );


const newStudentId =
    document.getElementById(
        "newStudentId"
    );


const newStudentPassword =
    document.getElementById(
        "newStudentPassword"
    );


const newMustChange =
    document.getElementById(
        "newMustChange"
    );


const alSeriesSection =
    document.getElementById(
        "alSeriesSection"
    );


const alSeriesButtons =
    document.querySelectorAll(
        ".al-series-btn"
    );


const studentIdHelp =
    document.getElementById(
        "studentIdHelp"
    );


// =====================================================
// EDIT STUDENT
// =====================================================

const editModal =
    document.getElementById(
        "editModal"
    );


const closeEdit =
    document.getElementById(
        "closeEdit"
    );


const closeEditBottom =
    document.getElementById(
        "closeEditBottom"
    );


const editStudentId =
    document.getElementById(
        "editStudentId"
    );


const editPassword =
    document.getElementById(
        "editPassword"
    );


const editPhoneNumber =
    document.getElementById(
        "editPhoneNumber"
    );


const editMustChange =
    document.getElementById(
        "editMustChange"
    );


const updateStudentBtn =
    document.getElementById(
        "updateStudent"
    );


const deleteStudentBtn =
    document.getElementById(
        "deleteStudent"
    );


const resetPasswordBtn =
    document.getElementById(
        "resetPasswordBtn"
    );


// =====================================================
// PAPER CONTROLS
// =====================================================

const selectAllPapers =
    document.getElementById(
        "selectAllPapers"
    );


const removeAllPapers =
    document.getElementById(
        "removeAllPapers"
    );


const resetViewed =
    document.getElementById(
        "resetViewed"
    );


// =====================================================
// LOGOUT
// =====================================================

const logoutBtn =
    document.getElementById(
        "logoutBtn"
    );


// =====================================================
// SETTINGS
// =====================================================

const TOTAL_PAPERS = 13;


// =====================================================
// DATA
// =====================================================

let allStudents = [];

let selectedStudentId = "";

let selectedALSeries = "";


// =====================================================
// PAPER FIELD
// =====================================================

function getPaperField(
    number
) {

    return (
        "paper" +
        String(
            number
        ).padStart(
            2,
            "0"
        )
    );

}


function getPaperViewedField(
    number
) {

    return (
        getPaperField(
            number
        ) +
        "Viewed"
    );

}


function getPaperPagesField(
    number
) {

    return (
        getPaperField(
            number
        ) +
        "Pages"
    );

}


// =====================================================
// STUDENT COHORT SECTIONS
// =====================================================

// Section assignment uses the same shared resolver as student
// login routing. Do not add a second cohort rule here: the
// explicit A/L 2028 numeric list, Grade 10/11 ID ranges,
// A27/A28 series and five-digit fallback must stay in sync
// with where each student is sent after signing in.
const COHORT_SECTIONS = [
    {
        key: "grade10",
        label: "Grade 10",
        emptyText:
            "No active Grade 10 students."
    },
    {
        key: "grade11",
        label: "Grade 11",
        emptyText:
            "No active Grade 11 students yet. " +
            "The new batch will appear here."
    },
    {
        key: "al2027",
        label: "A/L 2027",
        emptyText:
            "No active A/L 2027 students."
    },
    {
        key: "al2028",
        label: "A/L 2028",
        emptyText:
            "No active A/L 2028 students."
    },
    {
        key: "other",
        label: "Other / Unassigned",
        emptyText:
            "No unassigned students."
    }
];


function getStudentCohort(
    student
) {

    const resolved =
        resolveStudentCohort(
            student?.id,
            student?.data || {}
        );


    const isMainCohort =
        COHORT_SECTIONS.some(
            section =>
                section.key === resolved.key &&
                section.key !== "other"
        );


    const key =
        isMainCohort
            ? resolved.key
            : "other";


    const section =
        COHORT_SECTIONS.find(
            item =>
                item.key === key
        );


    let label =
        section.label;


    if (
        key === "other"
    ) {

        if (
            resolved.type === "al" &&
            resolved.alYear
        ) {

            label =
                "A/L " +
                resolved.alYear;

        }
        else if (
            resolved.type === "al"
        ) {

            label =
                "A/L — Year Not Set";

        }
        else {

            label =
                "Unassigned";

        }

    }


    return {
        ...resolved,
        key,
        section,
        label
    };

}


function getStudentCohortKey(
    student
) {

    return getStudentCohort(
        student
    ).key;

}


function getStudentTypeClass(
    cohortKey
) {

    if (
        cohortKey === "grade10"
    ) {

        return "grade10";

    }


    if (
        cohortKey === "grade11"
    ) {

        return "grade11";

    }


    if (
        cohortKey === "other"
    ) {

        return "other";

    }


    return "al";

}


function countStudentsByCohort(
    students
) {

    const counts =
        Object.fromEntries(
            COHORT_SECTIONS.map(
                section => [
                    section.key,
                    0
                ]
            )
        );


    students.forEach(
        student => {

            counts[
                getStudentCohortKey(
                    student
                )
            ]++;

        }
    );


    return counts;

}


// =====================================================
// STUDENT NAME
// =====================================================

function getStudentName(
    data
) {

    return (
        data?.fullName ||
        data?.name ||
        data?.studentName ||
        data?.displayName ||
        "Not Registered"
    );

}


// =====================================================
// ACTIVE STATUS
// =====================================================

function isStudentActive(
    data
) {

    const lastActive =
        Number(
            data?.lastActiveAt ||
            0
        );


    if (!lastActive) {

        return false;

    }


    const difference =
        Date.now() -
        lastActive;


    return (
        difference >= 0 &&
        difference <= 90000
    );

}


// =====================================================
// REGISTRATION STATUS
// =====================================================

function getRegistrationStatus(
    data
) {

    if (
        data?.profileCompleted === true &&
        data?.registrationCompleted === true
    ) {

        return "Registered";

    }


    if (
        data?.mustChangePassword === true
    ) {

        return "Pending";

    }


    return "Active";

}


// =====================================================
// VIEWED COUNT
// =====================================================

function getViewedCount(
    data
) {

    let count = 0;


    for (
        let i = 1;
        i <= TOTAL_PAPERS;
        i++
    ) {

        if (
            data?.[
                getPaperViewedField(
                    i
                )
            ] === true
        ) {

            count++;

        }

    }


    return count;

}


// =====================================================
// ESCAPE HTML
// =====================================================

function escapeHTML(
    value
) {

    return String(
        value ?? ""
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
// PASSWORD HTML
// =====================================================

function getPasswordHTML(
    password
) {

    const safePassword =
        escapeHTML(
            password ||
            ""
        );


    return `

        <div
            class="password-cell"
            style="
                display:flex;
                align-items:center;
                gap:6px;
            "
        >

            <span
                class="student-password"
                style="
                    min-width:75px;
                    letter-spacing:2px;
                "
            >
                ••••••••
            </span>


            <button
                type="button"
                class="password-view-btn"
                data-password="${safePassword}"
                data-visible="false"
                title="View password"
                style="
                    border:0;
                    background:transparent;
                    cursor:pointer;
                    font-size:16px;
                    padding:3px 6px;
                "
            >
                👁️
            </button>

        </div>

    `;

}


// =====================================================
// LOAD STUDENTS
// =====================================================

async function loadStudents() {

    try {

        const snapshot =
            await getDocs(
                collection(
                    db,
                    "students"
                )
            );


        allStudents = [];


        snapshot.forEach(
            studentDoc => {

                // Archived past-batch records live in Admin ->
                // Grade 11 Past Student Records, not the active list.
                if (studentDoc.data()?.archived === true) return;

                allStudents.push({

                    id:
                        studentDoc.id,

                    data:
                        studentDoc.data()

                });

            }
        );


        sortStudents();

        renderStudents();

        updateCounts();

    }

    catch (error) {

        console.error(
            "Student loading error:",
            error
        );


        if (
            studentTable
        ) {

            studentTable.innerHTML = `

                <tr>

                    <td
                        colspan="6"
                        style="
                            text-align:center;
                            padding:30px;
                            color:#dc2626;
                        "
                    >

                        Unable to load students.

                    </td>

                </tr>

            `;

        }

    }

}


// =====================================================
// SORT STUDENTS
// =====================================================

function sortStudents() {

    allStudents.sort(
        (
            a,
            b
        ) => {

            return String(
                a.id
            ).localeCompare(
                String(
                    b.id
                ),
                undefined,
                {
                    numeric: true
                }
            );

        }
    );

}


// =====================================================
// FILTER
// =====================================================

function getFilteredStudents() {

    const search =
        (
            searchInput?.value ||
            ""
        )
            .trim()
            .toLowerCase();


    const type =
        (
            typeFilter?.value ||
            "all"
        )
            .trim()
            .toLowerCase();


    const status =
        (
            statusFilter?.value ||
            "all"
        )
            .trim()
            .toLowerCase();


    return allStudents.filter(
        student => {

            const data =
                student.data;


            const cohort =
                getStudentCohort(
                    student
                );


            const name =
                getStudentName(
                    data
                );


            const searchable =
                (
                    student.id +
                    " " +
                    name +
                    " " +
                    cohort.label +
                    " " +
                    cohort.key +
                    " " +
                    (
                        data?.studentType ||
                        ""
                    )
                )
                    .toLowerCase();


            const matchesSearch =
                !search ||
                searchable.includes(
                    search
                );


            const matchesType =
                type === "all" ||
                cohort.key === type;


            const active =
                isStudentActive(
                    data
                );


            const matchesStatus =
                status === "all" ||
                (status === "active" && active) ||
                (status === "offline" && !active) ||
                (status === "locked" && data?.accountLocked === true);


            return (
                matchesSearch &&
                matchesType &&
                matchesStatus
            );

        }
    );

}


// =====================================================
// RENDER STUDENTS
// =====================================================

function renderStudents() {

    if (
        !studentTable
    ) {

        return;

    }


    const students =
        getFilteredStudents();


    const selectedCohort =
        (
            typeFilter?.value ||
            "all"
        )
            .trim()
            .toLowerCase();


    const totalCounts =
        countStudentsByCohort(
            allStudents
        );


    const visibleCounts =
        countStudentsByCohort(
            students
        );


    const groupedStudents =
        Object.fromEntries(
            COHORT_SECTIONS.map(
                section => [
                    section.key,
                    []
                ]
            )
        );


    students.forEach(
        student => {

            groupedStudents[
                getStudentCohortKey(
                    student
                )
            ].push(
                student
            );

        }
    );


    // The four main cohorts always stay visible, including
    // Grade 11 at zero while the new batch is pending. The
    // Other section appears only when an active student
    // cannot be assigned to a main cohort, or when it is
    // explicitly selected in the cohort filter.
    const sectionsToRender =
        COHORT_SECTIONS.filter(
            section => {

                if (
                    selectedCohort !== "all"
                ) {

                    return (
                        section.key ===
                        selectedCohort
                    );

                }


                return (
                    section.key !== "other" ||
                    totalCounts.other > 0
                );

            }
        );


    studentTable.innerHTML =
        sectionsToRender
            .map(
                section => {

                    const sectionStudents =
                        groupedStudents[
                            section.key
                        ];


                    const visibleCount =
                        visibleCounts[
                            section.key
                        ];


                    const totalCount =
                        totalCounts[
                            section.key
                        ];


                    const countText =
                        visibleCount === totalCount
                            ? (
                                visibleCount +
                                (
                                    visibleCount === 1
                                        ? " student"
                                        : " students"
                                )
                            )
                            : (
                                visibleCount +
                                " of " +
                                totalCount +
                                " students"
                            );


                    const emptyText =
                        totalCount === 0
                            ? section.emptyText
                            : (
                                "No students match the " +
                                "current search or filters."
                            );


                    const rows =
                        sectionStudents.length > 0
                            ? sectionStudents
                                .map(
                                    student =>
                                        renderStudentRow(
                                            student
                                        )
                                )
                                .join("")
                            : `
                                <tr class="cohort-empty-row">
                                    <td colspan="6">
                                        ${escapeHTML(
                                            emptyText
                                        )}
                                    </td>
                                </tr>
                            `;


                    return `
                        <tr
                            class="cohort-section-row"
                            data-cohort-section="${escapeHTML(
                                section.key
                            )}"
                        >
                            <td colspan="6">
                                <div class="cohort-section-heading">
                                    <span class="cohort-section-title">
                                        ${escapeHTML(
                                            section.label
                                        )}
                                    </span>
                                    <span class="cohort-section-count">
                                        ${escapeHTML(
                                            countText
                                        )}
                                    </span>
                                </div>
                            </td>
                        </tr>
                        ${rows}
                    `;

                }
            )
            .join("");

}


// =====================================================
// RENDER ROW
// =====================================================

function renderStudentRow(
    student
) {

    const data =
        student.data;


    const cohort =
        getStudentCohort(
            student
        );


    const typeLabel =
        cohort.label;


    const typeClass =
        getStudentTypeClass(
            cohort.key
        );


const active =
        isStudentActive(
            data
        );


    const status =
        getRegistrationStatus(
            data
        );


    const statusClass =
        status
            .toLowerCase()
            .replace(
                /\s+/g,
                "-"
            );


    return `

        <tr>

            <td>

                <strong>
                    ${escapeHTML(
                        student.id
                    )}
                </strong>

            </td>


            <td>

                ${escapeHTML(
                    getStudentName(
                        data
                    )
                )}

            </td>


            <td>

                <span
                    class="student-type-badge ${typeClass}"
                >

                    ${escapeHTML(
                        typeLabel
                    )}

                </span>

            </td><td>

                ${data?.accountLocked === true
                    ? '<span class="account-locked-badge">🔒 LOCKED</span>'
                    : '<span class="registration-badge ${statusClass}">' + escapeHTML(status) + '</span>'
                }


                <br>


                <small>

                    ${
                        active
                            ? "● Online"
                            : "● Offline"
                    }

                </small>

            </td>


            <td>

                ${getPasswordHTML(
                    data?.password
                )}

            </td>


            <td>

                <div
                    class="student-actions"
                >

                    <button
                        type="button"
                        class="action-btn edit-btn"
                        data-action="edit"
                        data-id="${escapeHTML(
                            student.id
                        )}"
                    >

                        ✏️ Edit

                    </button>

                    ${data?.accountLocked === true ? `
                    <button
                        type="button"
                        class="action-btn release-lock-btn"
                        data-action="release-lock"
                        data-id="${escapeHTML(student.id)}"
                    >
                        🔓 Release Lock
                    </button>` : ""}

                    ${Number(data?.recoveryPasswordResetCount || 0) >= 2 ? `
                    <button
                        type="button"
                        class="action-btn release-lock-btn"
                        data-action="release-recovery-limit"
                        data-id="${escapeHTML(student.id)}"
                    >
                        🔑 Release Recovery Limit
                    </button>` : ""}



                    <button
                        type="button"
                        class="action-btn delete-btn"
                        data-action="delete"
                        data-id="${escapeHTML(
                            student.id
                        )}"
                    >

                        🗑️ Delete

                    </button>

                </div>

            </td>

        </tr>

    `;

}


// =====================================================
// TABLE ACTIONS
// =====================================================

if (
    studentTable
) {

    studentTable.addEventListener(
        "click",
        event => {

            // =========================================
            // PASSWORD VIEW
            // =========================================

            const passwordButton =
                event.target.closest(
                    ".password-view-btn"
                );


            if (
                passwordButton
            ) {

                const row =
                    passwordButton.closest(
                        "tr"
                    );


                const passwordSpan =
                    row?.querySelector(
                        ".student-password"
                    );


                const password =
                    passwordButton.dataset.password ||
                    "";


                const visible =
                    passwordButton.dataset.visible ===
                    "true";


                if (
                    passwordSpan
                ) {

                    if (
                        visible
                    ) {

                        passwordSpan.textContent =
                            "••••••••";

                        passwordButton.textContent =
                            "👁️";

                        passwordButton.dataset.visible =
                            "false";

                    }
                    else {

                        passwordSpan.textContent =
                            password ||
                            "(empty)";

                        passwordButton.textContent =
                            "🙈";

                        passwordButton.dataset.visible =
                            "true";

                    }

                }


                return;

            }


            // =========================================
            // ACTION BUTTON
            // =========================================

            const actionButton =
                event.target.closest(
                    "button[data-action]"
                );


            if (
                !actionButton
            ) {

                return;

            }


            const id =
                actionButton.dataset.id;


            const action =
                actionButton.dataset.action;


            if (action === "release-lock") {
                releaseStudentAccountLock(id);
                return;
            }

            if (action === "release-recovery-limit") {
                releaseStudentRecoveryResetLimit(id);
                return;
            }


            if (
                action === "edit"
            ) {

                openEditModal(
                    id
                );

            }


            if (
                action === "delete"
            ) {

                deleteStudent(
                    id
                );

            }

        }
    );

}


// =====================================================
// SEARCH
// =====================================================

if (
    searchInput
) {

    searchInput.addEventListener(
        "input",
        renderStudents
    );

}


if (
    typeFilter
) {

    typeFilter.addEventListener(
        "change",
        renderStudents
    );

}


if (
    statusFilter
) {

    statusFilter.addEventListener(
        "change",
        renderStudents
    );

}


// =====================================================
// OPEN ADD MODAL
// =====================================================

function openAddModal() {

    clearAddForm();


    if (
        addModal
    ) {

        addModal.classList.add(
            "show"
        );


        addModal.style.display =
            "flex";

    }

}


if (
    addStudentBtn
) {

    addStudentBtn.addEventListener(
        "click",
        openAddModal
    );

}


// =====================================================
// CLOSE ADD MODAL
// =====================================================

function closeAddModal() {

    if (
        addModal
    ) {

        addModal.classList.remove(
            "show"
        );


        addModal.style.display =
            "none";

    }


    clearAddForm();

}


if (
    closeAdd
) {

    closeAdd.addEventListener(
        "click",
        closeAddModal
    );

}


if (
    cancelAdd
) {

    cancelAdd.addEventListener(
        "click",
        closeAddModal
    );

}


if (
    addModal
) {

    addModal.addEventListener(
        "click",
        event => {

            if (
                event.target ===
                addModal
            ) {

                closeAddModal();

            }

        }
    );

}


// =====================================================
// CLEAR ADD FORM
// =====================================================

function clearAddForm() {

    selectedALSeries =
        "";


    if (
        newStudentGrade
    ) {

        newStudentGrade.textContent =
            "";

    }


    if (
        newStudentId
    ) {

        newStudentId.value =
            "";


        // IMPORTANT:
        // Student ID must ALWAYS be editable

        newStudentId.readOnly =
            false;


        newStudentId.disabled =
            false;


        newStudentId.removeAttribute(
            "readonly"
        );


        newStudentId.removeAttribute(
            "disabled"
        );


        newStudentId.placeholder =
            "Select category first";


        newStudentId.style.background =
            "";


        newStudentId.style.fontWeight =
            "";

    }


    if (
        newStudentPassword
    ) {

        newStudentPassword.value =
            "";

    }


    if (
        newMustChange
    ) {

        newMustChange.checked =
            true;

    }


    if (
        alSeriesSection
    ) {

        alSeriesSection.style.display =
            "none";

    }


    if (
        studentIdHelp
    ) {

        studentIdHelp.textContent =
            "Select a student category first.";

    }


    alSeriesButtons.forEach(
        button => {

            button.classList.remove(
                "selected",
                "active"
            );

        }
    );


    document
        .querySelectorAll(
            "#addModal .category-btn"
        )
        .forEach(
            button => {

                button.classList.remove(
                    "selected",
                    "active"
                );

            }
        );

}


// =====================================================
// CATEGORY SELECTION
// =====================================================

document
    .querySelectorAll(
        "#addModal .category-btn"
    )
    .forEach(
        button => {

            button.addEventListener(
                "click",
                () => {

                    const type =
                        button.dataset.type;


                    document
                        .querySelectorAll(
                            "#addModal .category-btn"
                        )
                        .forEach(
                            item => {

                                item.classList.remove(
                                    "selected",
                                    "active"
                                );

                            }
                        );


                    button.classList.add(
                        "selected"
                    );


                    // =================================
                    // A/L
                    // =================================

                    if (
                        type === "al"
                    ) {

                        selectedALSeries =
                            "";


                        if (
                            alSeriesSection
                        ) {

                            alSeriesSection.style.display =
                                "block";

                        }


                        if (
                            newStudentId
                        ) {

                            newStudentId.value =
                                "";


                            // IMPORTANT
                            // ENABLE MANUAL TYPING

                            newStudentId.readOnly =
                                false;


                            newStudentId.disabled =
                                false;


                            newStudentId.removeAttribute(
                                "readonly"
                            );


                            newStudentId.removeAttribute(
                                "disabled"
                            );


                            newStudentId.placeholder =
                                "Enter A/L Student ID";


                            newStudentId.style.background =
                                "";


                            newStudentId.style.fontWeight =
                                "";

                        }


                        if (
                            studentIdHelp
                        ) {

                            studentIdHelp.textContent =
                                "Select A27000, A28000, A29000 or 27C series, then enter the Student ID manually.";

                        }


                        if (
                            newStudentGrade
                        ) {

                            newStudentGrade.textContent =
                                "Selected: A/L";

                        }

                    }


                    // =================================
                    // GRADE 10
                    // =================================

                    if (
                        type === "grade10"
                    ) {

                        selectedALSeries =
                            "";


                        if (
                            alSeriesSection
                        ) {

                            alSeriesSection.style.display =
                                "none";

                        }


                        if (
                            newStudentId
                        ) {

                            newStudentId.value =
                                "";


                            newStudentId.readOnly =
                                false;


                            newStudentId.disabled =
                                false;


                            newStudentId.removeAttribute(
                                "readonly"
                            );


                            newStudentId.removeAttribute(
                                "disabled"
                            );


                            newStudentId.placeholder =
                                "Enter Grade 10 Student ID";


                            newStudentId.style.background =
                                "";


                            newStudentId.style.fontWeight =
                                "";

                        }


                        if (
                            studentIdHelp
                        ) {

                            studentIdHelp.textContent =
                                "Enter Grade 10 Student ID manually. Range: 27000–27999.";

                        }


                        if (
                            newStudentGrade
                        ) {

                            newStudentGrade.textContent =
                                "Selected: Grade 10";

                        }

                    }


                    // =================================
                    // GRADE 11
                    // =================================

                    if (
                        type === "grade11"
                    ) {

                        selectedALSeries =
                            "";


                        if (
                            alSeriesSection
                        ) {

                            alSeriesSection.style.display =
                                "none";

                        }


                        if (
                            newStudentId
                        ) {

                            newStudentId.value =
                                "";


                            newStudentId.readOnly =
                                false;


                            newStudentId.disabled =
                                false;


                            newStudentId.removeAttribute(
                                "readonly"
                            );


                            newStudentId.removeAttribute(
                                "disabled"
                            );


                            newStudentId.placeholder =
                                "Enter Grade 11 Student ID";


                            newStudentId.style.background =
                                "";


                            newStudentId.style.fontWeight =
                                "";

                        }


                        if (
                            studentIdHelp
                        ) {

                            studentIdHelp.textContent =
                                "Enter Grade 11 Student ID manually. Range: 26000–26999.";

                        }


                        if (
                            newStudentGrade
                        ) {

                            newStudentGrade.textContent =
                                "Selected: Grade 11";

                        }

                    }

                }
            );

        }
    );


// =====================================================
// A/L SERIES SELECTION
// =====================================================

alSeriesButtons.forEach(
    button => {

        button.addEventListener(
            "click",
            () => {

                const series =
                    String(
                        button.dataset.series ||
                        ""
                    )
                        .trim();


                selectedALSeries =
                    series;


                alSeriesButtons.forEach(
                    item => {

                        item.classList.remove(
                            "selected",
                            "active"
                        );

                    }
                );


                button.classList.add(
                    "selected"
                );


                // =====================================
                // IMPORTANT:
                // STUDENT ID IS MANUAL
                // =====================================

                if (
                    newStudentId
                ) {

                    newStudentId.readOnly =
                        false;


                    newStudentId.disabled =
                        false;


                    newStudentId.removeAttribute(
                        "readonly"
                    );


                    newStudentId.removeAttribute(
                        "disabled"
                    );


                    newStudentId.placeholder =
                        "Enter A/L Student ID";


                    // Do NOT automatically insert ID

                    newStudentId.focus();

                }


                // =====================================
                // HELP TEXT
                // =====================================

                if (
                    studentIdHelp
                ) {

                    const seriesName =
                        series === "27000"
                            ? "A/L 2027 (A27000 / 27C)"
                            : series === "28000"
                                ? "A28000"
                                : series === "29000"
                                    ? "A29000"
                                    : "27C";


                    studentIdHelp.textContent =
                        "Selected " +
                        seriesName +
                        " series. Enter the Student ID manually.";

                }

            }
        );

    }
);


// =====================================================
// VALIDATE A/L SERIES
// =====================================================

function validateALSeries(studentId, selectedSeries) {
    const id = String(studentId || "").trim().toUpperCase();
    if (selectedSeries === "27000") return /^A27\d{3}$/.test(id) || /^27C\d{5}$/.test(id);
    // 28C and 28N admission IDs are members of the A28000 / A/L 2028 group.
    if (selectedSeries === "28000") return /^A28\d{3}$/.test(id) || /^28[CN]\d{5}$/.test(id);
    if (!/^A\d{5}$/.test(id)) return false;
    const number = Number(id.substring(1));
    if (selectedSeries === "27000") return number >= 27000 && number <= 27999;
    if (selectedSeries === "29000") return number >= 29000 && number <= 29999;
    return false;
}


// =====================================================
// SAVE NEW STUDENT
// =====================================================

if (
    saveNewStudent
) {

    saveNewStudent.addEventListener(
        "click",
        async () => {

            // =========================================
            // CATEGORY
            // =========================================

            const selectedCategory =
                document.querySelector(
                    "#addModal .category-btn.selected"
                );


            const type =
                selectedCategory?.dataset.type ||
                "";


            // =========================================
            // MANUAL STUDENT ID
            // =========================================

            const id =
                newStudentId?.value
                    ?.trim()
                    .toUpperCase() ||
                "";


            // =========================================
            // PASSWORD
            // =========================================

            const password =
                newStudentPassword?.value
                    ?.trim() ||
                "";


            const mustChange =
                newMustChange?.checked ||
                true;


            // =========================================
            // CATEGORY
            // =========================================

            if (
                !type
            ) {

                alert(
                    "Please select a student category."
                );

                return;

            }


            // =========================================
            // ID
            // =========================================

            if (
                !id
            ) {

                alert(
                    "Please enter Student ID."
                );


                newStudentId?.focus();


                return;

            }


            // =========================================
            // PASSWORD
            // =========================================

            if (
                !password
            ) {

                alert(
                    "Please enter Password."
                );


                newStudentPassword?.focus();


                return;

            }


            if (
                password.length < 4
            ) {

                alert(
                    "Password must contain at least 4 characters."
                );


                return;

            }


            // =========================================
            // A/L
            // =========================================

            if (
                type === "al"
            ) {

                if (
                    !selectedALSeries
                ) {

                    alert(
                        "Please select A27000, A28000 (including 28C/28N), or A29000."
                    );


                    return;

                }


                if (
                    !validateALSeries(
                        id,
                        selectedALSeries
                    )
                ) {

                    const seriesName =
                        selectedALSeries === "27000"
                            ? "A27000"
                            : selectedALSeries === "28000"
                                ? "A28000"
                                : selectedALSeries === "29000"
                                    ? "A29000"
                                    : "27C";


                    alert(

                        "Invalid Student ID.\n\n" +

                        "Selected series: " +
                        seriesName +

                        "\n\n" +

                        "Please enter a valid Student ID in the selected series."

                    );


                    newStudentId?.focus();


                    return;

                }

            }


            // =========================================
            // GRADE 10
            // =========================================

            if (
                type === "grade10"
            ) {

                if (
                    !/^\d{5}$/.test(id)
                ) {

                    alert(
                        "Grade 10 Student ID must contain 5 digits."
                    );


                    return;

                }


                const number =
                    Number(id);


                if (
                    number < 27000 ||
                    number > 27999
                ) {

                    alert(
                        "Grade 10 Student ID must be between 27000 and 27999."
                    );


                    return;

                }

            }


            // =========================================
            // GRADE 11
            // =========================================

            if (
                type === "grade11"
            ) {

                if (
                    !/^\d{5}$/.test(id)
                ) {

                    alert(
                        "Grade 11 Student ID must contain 5 digits."
                    );


                    return;

                }


                const number =
                    Number(id);


                if (
                    number < 26000 ||
                    number > 26999
                ) {

                    alert(
                        "Grade 11 Student ID must be between 26000 and 26999."
                    );


                    return;

                }

            }


            // =========================================
            // DISABLE SAVE
            // =========================================

            saveNewStudent.disabled =
                true;


            saveNewStudent.textContent =
                "Saving...";


            try {

                // =====================================
                // FIRESTORE REFERENCE
                // =====================================

                const studentRef =
                    doc(
                        db,
                        "students",
                        id
                    );


                const existing =
                    await getDoc(
                        studentRef
                    );


                if (
                    existing.exists()
                ) {

                    alert(
                        "This Student ID already exists."
                    );


                    return;

                }


                // =====================================
                // BASE DATA
                // =====================================

                const studentData = {

                    admissionNumber:
                        id,

                    password:
                        password,

                    // IMPORTANT
                    // New students must go
                    // through onboarding

                    mustChangePassword:
                        true,

                    profileCompleted:
                        false,

                    registrationCompleted:
                        false,

                    studentType:
                        type,

                    fullName:
                        "",

                    name:
                        "",

                    studentName:
                        "",

                    nicNumber:
                        "",

                    createdAt:
                        Date.now(),

                    lastActiveAt:
                        0

                };


                // =====================================
                // GRADE
                // =====================================

                if (
                    type === "grade10"
                ) {

                    studentData.grade =
                        10;

                }
                else if (
                    type === "grade11"
                ) {

                    studentData.grade =
                        11;

                }
                else {

                    studentData.grade =
                        null;

                }


                // =====================================
                // PAPERS
                // =====================================

                for (
                    let i = 1;
                    i <= TOTAL_PAPERS;
                    i++
                ) {

                    const paper =
                        getPaperField(
                            i
                        );


                    studentData[
                        paper
                    ] =
                        false;


                    studentData[
                        getPaperViewedField(
                            i
                        )
                    ] =
                        false;


                    studentData[
                        getPaperPagesField(
                            i
                        )
                    ] =
                        10;

                }


                // =====================================
                // SAVE
                // =====================================

                await setDoc(
                    studentRef,
                    studentData
                );


                // =====================================
                // SUCCESS
                // =====================================

                alert(

                    "Student created successfully.\n\n" +

                    "Student ID: " +
                    id +

                    "\n\n" +

                    "The student must complete registration on first login."

                );


                closeAddModal();


                await loadStudents();

            }

            catch (
                error
            ) {

                console.error(
                    "Add student error:",
                    error
                );


                alert(

                    "Failed to create student.\n\n" +

                    error.message

                );

            }

            finally {

                saveNewStudent.disabled =
                    false;


                saveNewStudent.textContent =
                    "💾 Save Student";

            }

        }
    );

}



// =====================================================
// BULK ADD A/L STUDENTS (28C / 28N ADMISSION IDs)
// Credentials are entered directly in the admin UI.
// =====================================================
const bulkALStudentBtn = document.getElementById("bulkALStudentBtn");
const bulkALModal = document.getElementById("bulkALModal");
const closeBulkAL = document.getElementById("closeBulkAL");
const cancelBulkAL = document.getElementById("cancelBulkAL");
const saveBulkAL = document.getElementById("saveBulkAL");
const bulkALCredentials = document.getElementById("bulkALCredentials");
const bulkStudentDashboard = document.getElementById("bulkStudentDashboard");
const bulkALStatus = document.getElementById("bulkALStatus");
const bulkALMustChange = document.getElementById("bulkALMustChange");

function closeBulkALModal() {
  if (bulkALModal) bulkALModal.classList.remove("show");
}
function openBulkALModal() {
  if (bulkALStatus) bulkALStatus.textContent = "";
  if (bulkALModal) bulkALModal.classList.add("show");
}
bulkALStudentBtn?.addEventListener("click", openBulkALModal);
closeBulkAL?.addEventListener("click", closeBulkALModal);
cancelBulkAL?.addEventListener("click", closeBulkALModal);

saveBulkAL?.addEventListener("click", async () => {
  const target = bulkStudentDashboard?.value || "al2028";
  const lines = String(bulkALCredentials?.value || "").split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (!lines.length) {
    bulkALStatus.textContent = "Paste the student IDs and passwords first.";
    return;
  }

  const al2028NumericIds = new Set("11074 11094 12705 13959 14069 14319 14334 14368 14369 14421 14723 14800 15189 15483 15508 15585 15690 15854 15960 16365 16889 16890 16891 16892 16895 16896 16898 16899 16900 16902 16903 16906 16907 16908 16909 16910 16913 16914 16915 16920 16923 16924 16941 16947 16966 16967 16975 16978 16979 16980 16986 16987 16988 16991 16995 17038 17039 17052 17054 17064 17071 17080 17093 17125 17172 17187 17188 17190 17191 17197 17205 17206 17207 17208 17209 17210 17212 17213 17218 17220 17225 17226 17240 17241 17242 17243 17244 17246 17247 17249 17254 17256 17269 17279 17280 17287 17288 17296 17306 17307 17317 17326 17327 17364 17366 17368 17386 17387 17427 17450".split(/\s+/));
  const records = [];
  const errors = [];
  const seen = new Set();
  lines.forEach((line, index) => {
    const parts = line.includes("\t") ? line.split("\t") : line.split(",");
    const id = String(parts.shift() || "").trim().toUpperCase().replace(/\s+/g, "");
    const password = parts.join(line.includes("\t") ? "\t" : ",").trim();
    let valid = false;
    if (target === "grade10") valid = /^\d+$/.test(id) && Number(id) >= 27000 && Number(id) <= 27999;
    if (target === "grade11") valid = /^\d+$/.test(id) && Number(id) >= 26000 && Number(id) <= 26999;
    if (target === "al2027") valid = /^A27\d{3}$/.test(id) || /^27C\d{5}$/.test(id);
    if (target === "al2028") valid = /^A28\d{3}$/.test(id) || /^28[CN]\d{5}$/.test(id) || al2028NumericIds.has(id);
    if (!valid) {
      errors.push("Line " + (index + 1) + ": ID " + (id || "(blank)") + " does not match the selected dashboard.");
    } else if (!password || password.length < 4) {
      errors.push("Line " + (index + 1) + ": password missing or shorter than 4 characters for " + id + ".");
    } else if (seen.has(id)) {
      // Keep the first valid occurrence and ignore later duplicate rows.
      return;
    } else {
      seen.add(id);
      records.push({ id, password });
    }
  });

  if (errors.length) {
    bulkALStatus.textContent = "Please fix these lines before importing:\n" + errors.join("\n");
    return;
  }

  const studentType = target === "grade10" ? "grade10" : target === "grade11" ? "grade11" : "al";
  const alYear = target === "al2027" ? 2027 : target === "al2028" ? 2028 : null;
  saveBulkAL.disabled = true;
  saveBulkAL.textContent = "Adding...";
  bulkALStatus.textContent = "Checking existing accounts and adding " + records.length + " students to the selected dashboard...";
  let added = 0, skipped = 0, failed = [];
  try {
    for (const record of records) {
      try {
        const ref = doc(db, "students", record.id);
        const existing = await getDoc(ref);
        if (existing.exists()) {
          skipped++;
          continue;
        }
        const studentData = {
          admissionNumber: record.id,
          password: record.password,
          mustChangePassword: true,
          profileCompleted: false,
          registrationCompleted: studentType === "al",
          studentType,
          grade: studentType === "al" ? "AL" : Number(target === "grade10" ? 10 : 11),
          fullName: "",
          name: "",
          studentName: "",
          nicNumber: "",
          createdAt: Date.now(),
          lastActiveAt: 0
        };
        if (alYear) studentData.alYear = alYear;
        for (let n = 1; n <= TOTAL_PAPERS; n++) {
          studentData[getPaperField(n)] = false;
          studentData[getPaperViewedField(n)] = false;
          studentData[getPaperPagesField(n)] = 10;
        }
        await setDoc(ref, studentData);
        added++;
      } catch (err) {
        console.error("Bulk student create failed:", record.id, err);
        failed.push(record.id + ": " + (err?.message || "write failed"));
      }
    }
    await loadStudents();
    bulkALStatus.textContent =
      "Import complete.\nDashboard: " + (target === "grade10" ? "Grade 10" : target === "grade11" ? "Grade 11" : "A/L " + alYear) +
      "\nAdded: " + added +
      "\nSkipped (already existed): " + skipped +
      "\nFailed: " + failed.length +
      (failed.length ? "\n" + failed.join("\n") : "");
    if (!failed.length) bulkALCredentials.value = "";
  } finally {
    saveBulkAL.disabled = false;
    saveBulkAL.textContent = "Add Students";
  }
});

// =====================================================
// RELEASE STUDENT ACCOUNT LOCK
// =====================================================

async function releaseStudentAccountLock(studentId) {
    const student = allStudents.find(item => item.id === studentId);
    if (!student || student.data?.accountLocked !== true) return;

    const displayName = getStudentName(student.data);
    const confirmed = window.confirm(
        "Release the login lock for this student?\n\n" +
        displayName + " (" + studentId + ")\n\n" +
        "This will reset the failed password-attempt counter."
    );
    if (!confirmed) return;

    try {
        await updateDoc(doc(db, "students", studentId), {
            failedLoginAttempts: 0,
            accountLocked: false,
            accountLockedAt: null,
            accountUnlockedAt: Date.now(),
            accountUnlockedBy: adminUsername
        });
        alert("Account lock released for " + studentId + ".");
        await loadStudents();
    } catch (error) {
        console.error("Account lock release failed:", error);
        alert("Could not release account lock.\n\n" + (error?.message || "Unknown error"));
    }
}


// =====================================================
// RELEASE STUDENT RECOVERY RESET LIMIT
// =====================================================

async function releaseStudentRecoveryResetLimit(studentId) {
    const student = allStudents.find(item => item.id === studentId);
    if (!student || Number(student.data?.recoveryPasswordResetCount || 0) < 2) return;

    const displayName = getStudentName(student.data);
    const confirmed = window.confirm(
        "Release the monthly Recovery Code password-reset limit?\n\n" +
        displayName + " (" + studentId + ")\\n\\n" +
        "This will allow the student to use the Recovery Code reset flow again."
    );
    if (!confirmed) return;

    try {
        await updateDoc(doc(db, "students", studentId), {
            recoveryPasswordResetCount: 0,
            recoveryPasswordResetMonth: "",
            recoveryPasswordResetLimitReleasedAt: Date.now(),
            recoveryPasswordResetLimitReleasedBy: adminUsername
        });
        alert("Recovery password-reset limit released for " + studentId + ".");
        await loadStudents();
    } catch (error) {
        console.error("Recovery reset limit release failed:", error);
        alert("Could not release the Recovery Code reset limit.\n\n" + (error?.message || "Unknown error"));
    }
}


// =====================================================
// EDIT MODAL
// =====================================================

function openEditModal(
    studentId
) {

    const student =
        allStudents.find(
            item =>
                item.id ===
                studentId
        );


    if (
        !student
    ) {

        return;

    }


    selectedStudentId =
        studentId;


    const data =
        student.data;


    if (
        editStudentId
    ) {

        if (
            "value" in editStudentId
        ) {

            editStudentId.value =
                studentId;

        }
        else {

            editStudentId.textContent =
                studentId;

        }

    }


    if (
        editPassword
    ) {

        editPassword.value =
            "";

    }


    if (
        editPhoneNumber
    ) {

        editPhoneNumber.value =
            studentPhone(data);

    }


    if (
        editMustChange
    ) {

        editMustChange.checked =
            data?.mustChangePassword ===
            true;

    }


    // =============================================
    // PAPER ACCESS
    // =============================================

    for (
        let i = 1;
        i <= TOTAL_PAPERS;
        i++
    ) {

        const checkbox =
            document.getElementById(
                getPaperField(
                    i
                )
            );


        if (
            checkbox
        ) {

            checkbox.checked =
                data?.[
                    getPaperField(
                        i
                    )
                ] === true;

        }

    }


    if (
        resetViewed
    ) {

        resetViewed.dataset.pendingReset =
            "false";

    }


    if (
        editModal
    ) {

        editModal.classList.add(
            "show"
        );


        editModal.style.display =
            "flex";

    }

}


// =====================================================
// CLOSE EDIT
// =====================================================

function closeEditModal() {

    if (
        editModal
    ) {

        editModal.classList.remove(
            "show"
        );


        editModal.style.display =
            "none";

    }


    selectedStudentId =
        "";

}


if (
    closeEdit
) {

    closeEdit.addEventListener(
        "click",
        closeEditModal
    );

}


if (
    closeEditBottom
) {

    closeEditBottom.addEventListener(
        "click",
        closeEditModal
    );

}


if (
    editModal
) {

    editModal.addEventListener(
        "click",
        event => {

            if (
                event.target ===
                editModal
            ) {

                closeEditModal();

            }

        }
    );

}


// =====================================================
// UPDATE STUDENT
// =====================================================

if (
    updateStudentBtn
) {

    updateStudentBtn.addEventListener(
        "click",
        async () => {

            if (
                !selectedStudentId
            ) {

                alert(
                    "No student selected."
                );


                return;

            }


            const password =
                editPassword
                    ?.value
                    ?.trim() ||
                "";


            const mustChange =
                editMustChange
                    ?.checked ||
                false;


            const phoneRaw =
                editPhoneNumber
                    ?.value
                    ?.trim() ||
                "";


            const phoneNumber =
                phoneRaw
                    ? normalizePhoneNumber(phoneRaw)
                    : "";


            if (
                phoneRaw &&
                !phoneNumber
            ) {

                alert(
                    "Enter a valid Sri Lanka mobile number (e.g. 0771234567), or leave it blank."
                );

                return;

            }


            updateStudentBtn.disabled =
                true;


            updateStudentBtn.textContent =
                "Saving...";


            try {

                const studentRef =
                    doc(
                        db,
                        "students",
                        selectedStudentId
                    );


                const snapshot =
                    await getDoc(
                        studentRef
                    );


                if (
                    !snapshot.exists()
                ) {

                    alert(
                        "Student account was not found."
                    );


                    return;

                }


                const updateData = {

                    mustChangePassword:
                        mustChange,

                    phoneNumber:
                        phoneNumber

                };


                if (
                    password
                ) {

                    if (
                        password.length < 4
                    ) {

                        alert(
                            "Password must contain at least 4 characters."
                        );


                        return;

                    }


                    updateData.password =
                        password;

                }


                // =====================================
                // PAPER ACCESS
                // =====================================

                for (
                    let i = 1;
                    i <= TOTAL_PAPERS;
                    i++
                ) {

                    const paper =
                        getPaperField(
                            i
                        );


                    const checkbox =
                        document.getElementById(
                            paper
                        );


                    if (
                        checkbox
                    ) {

                        updateData[
                            paper
                        ] =
                            checkbox.checked;

                    }

                }


                // =====================================
                // RESET VIEWED
                // =====================================

                if (
                    resetViewed &&
                    resetViewed.dataset.pendingReset ===
                    "true"
                ) {

                    for (
                        let i = 1;
                        i <= TOTAL_PAPERS;
                        i++
                    ) {

                        updateData[
                            getPaperViewedField(
                                i
                            )
                        ] =
                            false;

                    }


                    resetViewed.dataset.pendingReset =
                        "false";

                }


                await updateDoc(
                    studentRef,
                    updateData
                );


                alert(
                    "Student updated successfully."
                );


                closeEditModal();


                await loadStudents();

            }

            catch (
                error
            ) {

                console.error(
                    "Update student error:",
                    error
                );


                alert(

                    "Failed to update student.\n\n" +

                    error.message

                );

            }

            finally {

                updateStudentBtn.disabled =
                    false;


                updateStudentBtn.textContent =
                    "💾 Save Changes";

            }

        }
    );

}


// =====================================================
// DELETE STUDENT
// =====================================================

async function deleteStudent(
    studentId
) {

    // ================================================
    // DELETE PASSWORD
    // ================================================

    const DELETE_PASSWORD =
        "Nimeth";


    const student =
        allStudents.find(
            item =>
                item.id ===
                studentId
        );


    if (
        !student
    ) {

        alert(
            "Student account was not found."
        );


        return;

    }


    // ================================================
    // ASK PASSWORD
    // ================================================

    const enteredPassword =
        prompt(
            "Enter delete password:"
        );


    if (
        enteredPassword ===
        null
    ) {

        return;

    }


    if (
        enteredPassword !==
        DELETE_PASSWORD
    ) {

        alert(
            "Incorrect delete password."
        );


        return;

    }


    // ================================================
    // CONFIRM
    // ================================================

    const studentName =
        getStudentName(
            student.data
        );


    const displayName =
        studentName ===
        "Not Registered"

            ? studentId

            : studentName +
              " (" +
              studentId +
              ")";


    const confirmed =
        confirm(

            "Are you sure you want to delete this student?\n\n" +

            displayName +

            "\n\n" +

            "This action cannot be undone."

        );


    if (
        !confirmed
    ) {

        return;

    }


    // ================================================
    // DELETE
    // ================================================

    try {

        const studentRef =
            doc(
                db,
                "students",
                studentId
            );


        await deleteDoc(
            studentRef
        );


        alert(
            "Student deleted successfully."
        );


        closeEditModal();


        await loadStudents();

    }

    catch (
        error
    ) {

        console.error(
            "Delete student error:",
            error
        );


        alert(

            "Failed to delete student.\n\n" +

            error.message

        );

    }

}


// =====================================================
// DELETE FROM EDIT
// =====================================================

if (
    deleteStudentBtn
) {

    deleteStudentBtn.addEventListener(
        "click",
        async () => {

            if (
                selectedStudentId
            ) {

                await deleteStudent(
                    selectedStudentId
                );

            }

        }
    );

}


// =====================================================
// RANDOM PASSWORD
// =====================================================

function generatePassword() {

    const chars =
        "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";


    let password =
        "";


    for (
        let i = 0;
        i < 8;
        i++
    ) {

        password +=
            chars[
                Math.floor(
                    Math.random() *
                    chars.length
                )
            ];

    }


    return password;

}


// =====================================================
// RESET PASSWORD
// =====================================================

if (
    resetPasswordBtn
) {

    resetPasswordBtn.addEventListener(
        "click",
        () => {

            if (
                editPassword
            ) {

                editPassword.value =
                    generatePassword();

            }


            if (
                editMustChange
            ) {

                editMustChange.checked =
                    true;

            }

        }
    );

}


// =====================================================
// SELECT ALL PAPERS
// =====================================================

if (
    selectAllPapers
) {

    selectAllPapers.addEventListener(
        "click",
        () => {

            for (
                let i = 1;
                i <= TOTAL_PAPERS;
                i++
            ) {

                const checkbox =
                    document.getElementById(
                        getPaperField(
                            i
                        )
                    );


                if (
                    checkbox
                ) {

                    checkbox.checked =
                        true;

                }

            }

        }
    );

}


// =====================================================
// REMOVE ALL PAPERS
// =====================================================

if (
    removeAllPapers
) {

    removeAllPapers.addEventListener(
        "click",
        () => {

            for (
                let i = 1;
                i <= TOTAL_PAPERS;
                i++
            ) {

                const checkbox =
                    document.getElementById(
                        getPaperField(
                            i
                        )
                    );


                if (
                    checkbox
                ) {

                    checkbox.checked =
                        false;

                }

            }

        }
    );

}


// =====================================================
// RESET VIEWED
// =====================================================

if (
    resetViewed
) {

    resetViewed.addEventListener(
        "click",
        () => {

            if (
                !selectedStudentId
            ) {

                alert(
                    "Please select a student first."
                );


                return;

            }


            const confirmed =
                confirm(
                    "Reset all paper viewed status for this student?"
                );


            if (
                !confirmed
            ) {

                return;

            }


            resetViewed.dataset.pendingReset =
                "true";


            alert(
                "Viewed status will be reset when you save."
            );

        }
    );

}


// =====================================================
// COUNTS
// =====================================================

function updateCounts() {

    const counts =
        countStudentsByCohort(
            allStudents
        );


    let active =
        0;


    allStudents.forEach(
        student => {

            if (
                isStudentActive(
                    student.data
                )
            ) {

                active++;

            }

        }
    );


    const totalElement =
        document.getElementById(
            "totalStudents"
        );


    const grade10Element =
        document.getElementById(
            "grade10Students"
        );


    const grade11Element =
        document.getElementById(
            "grade11Students"
        );


    const al2027Element =
        document.getElementById(
            "al2027Students"
        );


    const al2028Element =
        document.getElementById(
            "al2028Students"
        );


    const activeElement =
        document.getElementById(
            "activeStudents"
        );


    if (
        totalElement
    ) {

        totalElement.textContent =
            allStudents.length;

    }


    if (
        grade10Element
    ) {

        grade10Element.textContent =
            counts.grade10;

    }


    if (
        grade11Element
    ) {

        grade11Element.textContent =
            counts.grade11;

    }


    if (
        al2027Element
    ) {

        al2027Element.textContent =
            counts.al2027;

    }


    if (
        al2028Element
    ) {

        al2028Element.textContent =
            counts.al2028;

    }


    if (
        activeElement
    ) {

        activeElement.textContent =
            active;

    }

}


// =====================================================
// LOGOUT
// =====================================================

if (
    logoutBtn
) {

    logoutBtn.addEventListener(
        "click",
        () => {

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
// REALTIME FIRESTORE
// =====================================================

function startRealtimeUpdates() {

    try {

        onSnapshot(

            collection(
                db,
                "students"
            ),

            snapshot => {

                allStudents = [];


                snapshot.forEach(
                    studentDoc => {

                        // Archived past-batch records live in Admin ->
                        // Grade 11 Past Student Records, not the active list.
                        if (studentDoc.data()?.archived === true) return;

                        allStudents.push({

                            id:
                                studentDoc.id,

                            data:
                                studentDoc.data()

                        });

                    }
                );


                sortStudents();

                renderStudents();

                updateCounts();

            },

            error => {

                console.error(
                    "Realtime update error:",
                    error
                );

            }

        );

    }

    catch (
        error
    ) {

        console.error(
            "Realtime listener error:",
            error
        );

    }

}


// =====================================================
// REFRESH STATUS
// =====================================================

setInterval(
    () => {

        renderStudents();

        updateCounts();

    },
    30000
);


// =====================================================
// START
// =====================================================

console.log(
    "========================================"
);

console.log(
    "STUDENT MANAGEMENT SYSTEM"
);

console.log(
    "========================================"
);

console.log(
    "A/L Student ID: MANUAL"
);

console.log(
    "A/L Series: A27000"
);

console.log(
    "A/L Series: A28000"
);

console.log(
    "A/L Series: A29000"
);

console.log(
    "Grade 10 ID: MANUAL"
);

console.log(
    "Grade 11 ID: MANUAL"
);

console.log(
    "Password View: ACTIVE"
);

console.log(
    "Edit: ACTIVE"
);

console.log(
    "Delete Password: ACTIVE"
);

console.log(
    "First Login Onboarding: ACTIVE"
);

console.log(
    "Realtime Firestore: ACTIVE"
);

console.log(
    "========================================"
);


loadStudents();

startRealtimeUpdates();
