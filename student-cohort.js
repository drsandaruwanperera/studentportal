// Shared student cohort routing.
//
// The A/L 2028 numeric cohort is an explicit ID list (IDs only). Those IDs
// are sparse across a wide numeric range, so a range rule would incorrectly
// capture students from the other five-digit set. Every other five-digit ID
// outside the Grade 11 (26xxx) and Grade 10 (27xxx) ranges belongs to the
// A/L 2027 cohort.

export const AL_2028_NUMERIC_STUDENT_IDS = new Set(
    "11074 11094 12705 13959 14069 14319 14334 14368 14369 14421 14723 14800 15189 15483 15508 15585 15690 15854 15960 16365 16889 16890 16891 16892 16895 16896 16898 16899 16900 16902 16903 16906 16907 16908 16909 16910 16913 16914 16915 16920 16923 16924 16941 16947 16966 16967 16975 16978 16979 16980 16986 16987 16988 16991 16995 17038 17039 17052 17054 17064 17071 17080 17093 17125 17172 17187 17188 17190 17191 17197 17205 17206 17207 17208 17209 17210 17212 17213 17218 17220 17225 17226 17240 17241 17242 17243 17244 17246 17247 17249 17254 17256 17269 17279 17280 17287 17288 17296 17306 17307 17317 17326 17327 17364 17366 17368 17386 17387 17427 17450".split(/\s+/)
);

// Earlier numeric A/L IDs. The two IDs that also appear in the A/L 2028 list
// are resolved as A/L 2028 first below.
export const AL_LEGACY_NUMERIC_STUDENT_IDS = new Set(
    "5118 9928 10008 10077 10093 12596 12651 12704 12705 12721 12758 13272 13821 14042 14043 14230 15130 15290 15324 15831 15995 16008 16010 16012 16013 16014 16016 16021 16022 16025 16030 16031 16044 16045 16046 16048 16049 16050 16052 16054 16059 16067 16068 16074 16081 16084 16106 16118 16124 16147 16157 16251 16294 16299 16335 16341 16343 16354 16356 16365 16370 16373 16375 16389 16390 16398 16399 16400 16418 16464 16501 16505 16529 16584 16585 16586 16737 16867 16938 16954 17065 17284 17415 17416".split(/\s+/)
);

export function normalizeStudentId(studentId) {
    return String(studentId || "")
        .trim()
        .replace(/\s+/g, "")
        .toUpperCase();
}

function cohort(type, alYear = "") {
    const dashboardPath =
        type === "grade10" ? "./grade-10/dashboard.html?v=lmt-20261129" :
        type === "grade11" ? "./grade-11/dashboard.html?v=lmt-20261129" :
        type === "al" && alYear === "2027" ? "./al-2027/dashboard.html?v=lmt-20261129" :
        type === "al" && alYear === "2028" ? "./al-2028/dashboard.html?v=lmt-20261129" :
        "";

    return {
        type,
        alYear,
        key: type === "al" && alYear ? "al" + alYear : type,
        dashboardPath
    };
}

function normalizeCategory(value) {
    return String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, "");
}

/**
 * Resolve a student's cohort from their ID first, then Firestore/session
 * category fields for non-standard IDs.
 *
 * Precedence:
 *   1. Explicit A/L 2028 numeric ID list
 *   2. 26xxx Grade 11, 27xxx Grade 10
 *   3. A27/27C -> A/L 2027, A28/28C/28N -> A/L 2028
 *   4. Legacy numeric A/L IDs -> A/L 2027
 *   5. Every other five-digit ID -> A/L 2027
 *   6. Firestore/session studentType, category, grade and alYear fields
 *
 * A/L 2029 IDs are recognised as A/L, but have no dashboard yet; callers must
 * show a clear message instead of redirecting when dashboardPath is empty.
 */
export function resolveStudentCohort(studentId, data = {}) {
    const id = normalizeStudentId(studentId);

    if (AL_2028_NUMERIC_STUDENT_IDS.has(id)) {
        return cohort("al", "2028");
    }

    if (/^\d{5}$/.test(id)) {
        const number = Number(id);
        if (number >= 26000 && number <= 26999) return cohort("grade11");
        if (number >= 27000 && number <= 27999) return cohort("grade10");
    }

    if (/^A27\d{3}$/.test(id) || /^27C\d{5}$/.test(id)) {
        return cohort("al", "2027");
    }
    if (/^A28\d{3}$/.test(id) || /^28[CN]\d{5}$/.test(id)) {
        return cohort("al", "2028");
    }
    if (/^A29\d{3}$/.test(id) || /^29[CN]\d{5}$/.test(id)) {
        return cohort("al", "2029");
    }

    if (AL_LEGACY_NUMERIC_STUDENT_IDS.has(id)) {
        return cohort("al", "2027");
    }

    if (/^\d{5}$/.test(id)) {
        return cohort("al", "2027");
    }

    const values = [
        data?.studentType,
        data?.studentCategory,
        data?.category,
        data?.grade,
        data?.studentGrade
    ].map(normalizeCategory).filter(Boolean);

    for (const value of values) {
        if (value === "grade10" || value === "10" || value.includes("grade10")) {
            return cohort("grade10");
        }
        if (value === "grade11" || value === "11" || value.includes("grade11")) {
            return cohort("grade11");
        }
        if (
            value === "al" ||
            value === "alevel" ||
            value === "advanced" ||
            value === "advancedlevel" ||
            value.includes("advancedlevel")
        ) {
            const explicitYear = Number(data?.alYear);
            return cohort(
                "al",
                [2027, 2028, 2029].includes(explicitYear) ? String(explicitYear) : ""
            );
        }
    }

    return cohort("unknown");
}
