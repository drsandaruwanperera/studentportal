import { db, doc, getDoc, updateDoc } from "./firebase.js";
import { getStudentCohort, isStudentOnboardingComplete } from "./student-onboarding.js?v=al-routing-20261214";
import { normalizePhoneNumber, studentPhone } from "./sms-shared.js?v=1";

const registrationStudentId = document.getElementById("registrationStudentId");
const fullNameInput = document.getElementById("fullName");
const nicNumberInput = document.getElementById("nicNumber");
const phoneNumberInput = document.getElementById("phoneNumber");
const newPasswordInput = document.getElementById("newPassword");
const confirmPasswordInput = document.getElementById("confirmPassword");
const registrationConfirm = document.getElementById("registrationConfirm");
const completeRegistrationBtn = document.getElementById("completeRegistrationBtn");
const registrationMessage = document.getElementById("registrationMessage");
const requirementLength = document.getElementById("requirementLength");
const requirementMatch = document.getElementById("requirementMatch");
const toggleNewPassword = document.getElementById("toggleNewPassword");
const toggleConfirmPassword = document.getElementById("toggleConfirmPassword");

const loggedIn = sessionStorage.getItem("loggedIn") === "true";
const studentId = (sessionStorage.getItem("studentId") || "").trim().toUpperCase();

function showMessage(message, type = "error") {
    if (!registrationMessage) return;
    registrationMessage.textContent = message;
    registrationMessage.className =
        "registration-message " +
        (type === "success" ? "success" : "error");
}

function clearMessage() {
    if (registrationMessage) {
        registrationMessage.textContent = "";
        registrationMessage.className = "registration-message";
    }
}

function setupPasswordToggle(button, input) {
    if (!button || !input) return;

    button.addEventListener("click", () => {
        const visible = input.type === "password";
        input.type = visible ? "text" : "password";
        button.textContent = visible ? "🙈" : "🙊";
        button.setAttribute(
            "aria-label",
            visible ? "Hide password" : "Show password"
        );
    });
}

function updatePasswordRequirements() {
    const password = newPasswordInput?.value || "";
    const confirm = confirmPasswordInput?.value || "";
    const lengthOK = password.length >= 6;
    const matchOK = password.length > 0 && password === confirm;

    if (requirementLength) {
        requirementLength.classList.toggle("valid", lengthOK);
        const icon = requirementLength.querySelector("span");
        if (icon) icon.textContent = lengthOK ? "✓" : "○";
    }

    if (requirementMatch) {
        requirementMatch.classList.toggle("valid", matchOK);
        const icon = requirementMatch.querySelector("span");
        if (icon) icon.textContent = matchOK ? "✓" : "○";
    }
}

function validateName(value) {
    const clean = String(value || "")
        .trim()
        .replace(/\s+/g, " ");

    return clean.length >= 3
        ? { valid: true, value: clean }
        : { valid: false, message: "Please enter your full name." };
}

function validateNIC(value) {
    const clean = String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "");

    if (!clean) {
        return {
            valid: false,
            message: "Please enter your NIC number."
        };
    }

    if (
        !/^\d{9}[VX]$/i.test(clean) &&
        !/^\d{12}$/.test(clean)
    ) {
        return {
            valid: false,
            message: "Please enter a valid NIC number."
        };
    }

    return { valid: true, value: clean };
}

function validatePassword() {
    const password = newPasswordInput?.value || "";
    const confirm = confirmPasswordInput?.value || "";

    if (password.length < 6) {
        return {
            valid: false,
            message: "Password must contain at least 6 characters."
        };
    }

    if (password !== confirm) {
        return {
            valid: false,
            message: "Passwords do not match."
        };
    }

    return { valid: true, value: password };
}

if (!loggedIn || !studentId) {
    window.location.replace("index.html");
}

if (registrationStudentId) {
    registrationStudentId.value = studentId;
}

setupPasswordToggle(toggleNewPassword, newPasswordInput);
setupPasswordToggle(toggleConfirmPassword, confirmPasswordInput);

[newPasswordInput, confirmPasswordInput].forEach(input =>
    input?.addEventListener("input", () => {
        updatePasswordRequirements();
        clearMessage();
    })
);

[fullNameInput, nicNumberInput, phoneNumberInput].forEach(input =>
    input?.addEventListener("input", clearMessage)
);

registrationConfirm?.addEventListener("change", clearMessage);

async function loadStudent() {
    try {
        const snap = await getDoc(doc(db, "students", studentId));

        if (!snap.exists()) {
            alert("Student account could not be found.");
            window.location.replace("index.html");
            return;
        }

        const data = snap.data();

        const cohort = getStudentCohort(data, studentId);
        if (!cohort.dashboardPath) {
            showMessage("We could not identify your student category. Please contact the System Administrator.");
            return;
        }

        if (isStudentOnboardingComplete(data)) {
            sessionStorage.setItem("studentType", cohort.type);
            if (cohort.alYear) sessionStorage.setItem("alYear", cohort.alYear);
            else sessionStorage.removeItem("alYear");
            window.location.replace(cohort.dashboardPath);
            return;
        }

        if (fullNameInput) {
            fullNameInput.value =
                data?.fullName ||
                data?.name ||
                data?.studentName ||
                "";
        }

        if (nicNumberInput && data?.nicNumber) {
            nicNumberInput.value = String(data.nicNumber);
        }

        if (phoneNumberInput) {
            phoneNumberInput.value = studentPhone(data);
        }
    } catch (error) {
        console.error("Load registration error:", error);
        showMessage(
            "Unable to load your registration details. Please try again."
        );
    }
}

async function completeRegistration() {
    if (!loggedIn || !studentId) {
        return window.location.replace("index.html");
    }

    try {
        const studentRef = doc(db, "students", studentId);
        const snap = await getDoc(studentRef);

        if (!snap.exists()) {
            return showMessage("Student account not found.");
        }

        const data = snap.data();

        const cohort = getStudentCohort(data, studentId);
        const studentType = cohort.type;
        if (!cohort.dashboardPath) {
            return showMessage("We could not identify your student category. Please contact the System Administrator.");
        }

        const name = validateName(fullNameInput?.value);
        if (!name.valid) {
            showMessage(name.message);
            fullNameInput?.focus();
            return;
        }

        const nic = validateNIC(nicNumberInput?.value);
        if (!nic.valid) {
            showMessage(nic.message);
            nicNumberInput?.focus();
            return;
        }

        const phoneNumber = normalizePhoneNumber(phoneNumberInput?.value);
        if (!phoneNumber) {
            showMessage("Please enter a valid Sri Lanka mobile number (e.g. 0771234567) for SMS updates.");
            phoneNumberInput?.focus();
            return;
        }

        const password = validatePassword();
        if (!password.valid) {
            showMessage(password.message);
            newPasswordInput?.focus();
            return;
        }

        if (!registrationConfirm?.checked) {
            return showMessage(
                "Please confirm that the information provided is accurate."
            );
        }

        if (completeRegistrationBtn) {
            completeRegistrationBtn.disabled = true;
            completeRegistrationBtn.innerHTML =
                "<span>Completing Registration...</span>";
        }

        showMessage("Saving your registration...", "success");

        await updateDoc(studentRef, {
            fullName: name.value,
            name: name.value,
            studentName: name.value,
            nicNumber: nic.value,
            phoneNumber,
            password: password.value,
            mustChangePassword: false,
            profileCompleted: true,
            registrationCompleted: true,
            lastActiveAt: Date.now(),
            registrationCompletedAt: Date.now(),
            studentType,
            category: studentType === "al" ? "A/L" : studentType === "grade10" ? "Grade 10" : "Grade 11",
            studentCategory: studentType === "al" ? "A/L" : studentType === "grade10" ? "Grade 10" : "Grade 11",
            grade: studentType === "al" ? "AL" : studentType === "grade10" ? 10 : 11,
            ...(cohort.alYear ? { alYear: Number(cohort.alYear) } : {}),
            onboardingCompleted: true,
            firstLoginCompleted: true
        });

        sessionStorage.setItem("studentName", name.value);
        sessionStorage.setItem("studentType", studentType);
        if (cohort.alYear) sessionStorage.setItem("alYear", cohort.alYear);
        else sessionStorage.removeItem("alYear");
        sessionStorage.setItem("studentGrade", studentType === "al" ? "Advanced Level" : studentType === "grade10" ? "Grade 10" : "Grade 11");
        sessionStorage.setItem("studentNIC", nic.value);
        sessionStorage.setItem("loggedIn", "true");
        sessionStorage.setItem("studentId", studentId);

        showMessage(
            "Student onboarding completed successfully. Redirecting...",
            "success"
        );

        setTimeout(() => {
            window.location.replace(cohort.dashboardPath);
        }, 800);
    } catch (error) {
        console.error("Registration error:", error);
        showMessage(
            error?.message ||
            "Unable to complete registration. Please try again."
        );
    } finally {
        if (completeRegistrationBtn) {
            completeRegistrationBtn.disabled = false;
            completeRegistrationBtn.innerHTML =
                "<span>Complete Registration</span><span>→</span>";
        }
    }
}

completeRegistrationBtn?.addEventListener("click", completeRegistration);

[fullNameInput, nicNumberInput, newPasswordInput, confirmPasswordInput].forEach(
    input =>
        input?.addEventListener("keydown", e => {
            if (e.key === "Enter") {
                e.preventDefault();
                completeRegistration();
            }
        })
);

if (loggedIn && studentId) {
    loadStudent();
}
