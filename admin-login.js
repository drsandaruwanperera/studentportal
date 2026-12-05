import {
    db,
    doc,
    getDoc,
    collection,
    getDocs,
    query,
    where,
    limit,
    auth,
    signInWithEmailAndPassword,
    signOut
} from "./firebase.js";


// =====================================================
// ELEMENTS
// =====================================================

const loginBtn =
    document.getElementById("loginBtn");

const usernameInput =
    document.getElementById("username");

const passwordInput =
    document.getElementById("password");

const msg =
    document.getElementById("msg");


// =====================================================
// MESSAGE
// =====================================================

function showMessage(message, type = "error") {

    if (!msg) return;

    msg.textContent = message;

    msg.style.color =
        type === "success"
            ? "#16a34a"
            : "#dc2626";
}


// =====================================================
// NORMALIZE ROLE
// =====================================================

function normalizeRole(role) {

    const value =
        String(role || "")
            .trim()
            .toLowerCase()
            .replace(/[\s_-]+/g, "");

    // Your Firebase uses role = "full"
    if (
        value === "full" ||
        value === "superadmin" ||
        value === "superadministrator"
    ) {

        return "superadmin";
    }

    // Your Firebase limited admin
    return "limited";
}


// =====================================================
// FIND ADMIN
// =====================================================

async function findAdmin(username) {

    // -------------------------------------------------
    // FIRST: try document ID
    // -------------------------------------------------

    try {

        const adminRef =
            doc(
                db,
                "admins",
                username
            );

        const adminSnap =
            await getDoc(adminRef);

        if (adminSnap.exists()) {

            return {
                id: adminSnap.id,
                data: adminSnap.data()
            };
        }

    }
    catch (error) {

        console.warn(
            "Document ID lookup error:",
            error
        );
    }


    // -------------------------------------------------
    // SECOND: search username field
    // -------------------------------------------------

    try {

        const adminsRef =
            collection(
                db,
                "admins"
            );

        const adminQuery =
            query(
                adminsRef,
                where(
                    "username",
                    "==",
                    username
                ),
                limit(1)
            );

        const snapshot =
            await getDocs(adminQuery);

        if (!snapshot.empty) {

            const adminDoc =
                snapshot.docs[0];

            return {
                id: adminDoc.id,
                data: adminDoc.data()
            };
        }

    }
    catch (error) {

        console.error(
            "Username query error:",
            error
        );

        throw error;
    }


    return null;
}


// =====================================================
// LOGIN
// =====================================================

async function login() {

    const username =
        usernameInput
            ? usernameInput.value.trim()
            : "";

    const password =
        passwordInput
            ? passwordInput.value.trim()
            : "";


    // -------------------------------------------------
    // VALIDATION
    // -------------------------------------------------

    if (!username) {

        showMessage(
            "Please enter username."
        );

        usernameInput?.focus();

        return;
    }


    if (!password) {

        showMessage(
            "Please enter password."
        );

        passwordInput?.focus();

        return;
    }


    // -------------------------------------------------
    // BUTTON
    // -------------------------------------------------

    if (loginBtn) {

        loginBtn.disabled = true;

        loginBtn.innerHTML =
            `
            <span>Signing In...</span>
            `;
    }


    showMessage("");


    try {

        console.log(
            "================================"
        );

        console.log(
            "ADMIN LOGIN"
        );

        console.log(
            "Username:",
            username
        );


        // -------------------------------------------------
        // FIND ADMIN
        // -------------------------------------------------

        const admin =
            await findAdmin(
                username
            );


        if (!admin) {

            console.error(
                "Admin document not found."
            );

            showMessage(
                "Invalid username or password."
            );

            return;
        }


        const data =
            admin.data;


        console.log(
            "Admin document:",
            admin.id
        );

        console.log(
            "Database username:",
            data.username
        );

        console.log(
            "Database role:",
            data.role
        );


        // -------------------------------------------------
        // USERNAME
        // -------------------------------------------------

        const databaseUsername =
            String(
                data.username ||
                ""
            )
            .trim()
            .toLowerCase();


        if (
            databaseUsername !==
            username.toLowerCase()
        ) {

            showMessage(
                "Invalid username or password."
            );

            return;
        }


        // -------------------------------------------------
        // PASSWORD
        // -------------------------------------------------

        const databasePassword =
            String(
                data.password ||
                ""
            )
            .trim();


        if (
            databasePassword !==
            password
        ) {

            console.error(
                "Password mismatch."
            );

            showMessage(
                "Invalid username or password."
            );

            return;
        }


        // -------------------------------------------------
        // ROLE
        // -------------------------------------------------

        const normalizedRole =
            normalizeRole(
                data.role
            );


        console.log(
            "Normalized role:",
            normalizedRole
        );


        // -------------------------------------------------
        // FIREBASE AUTH SIGN-IN
        // -------------------------------------------------
        // The Firestore password check above only proves the
        // password. The live Firestore rules only allow admin
        // writes (Maintenance, Announcements, Pop Notices,
        // Paper Settings, Results) when the request is
        // authenticated with a Firebase Auth user whose
        // custom claim `admin` is true. Without this sign-in
        // every admin write fails with permission-denied.

        const authEmail =
            String(
                data.authEmail ||
                ""
            )
            .trim() ||
            username.toLowerCase() +
            "@drsandaruwanperera.lk";


        let authUser;

        try {

            const credential =
                await signInWithEmailAndPassword(
                    auth,
                    authEmail,
                    password
                );

            authUser =
                credential.user;

        }
        catch (authError) {

            console.error(
                "Firebase Auth sign-in failed:",
                authError
            );

            if (
                authError &&
                (
                    authError.code ===
                    "auth/user-not-found" ||
                    authError.code ===
                    "auth/invalid-credential" ||
                    authError.code ===
                    "auth/wrong-password"
                )
            ) {

                showMessage(
                    "Firebase Authentication account not found, or its password does not match. Create the Auth user with this email and the SAME password as the admin login, and set the admin claim."
                );
            }
            else if (
                authError &&
                authError.code ===
                "auth/too-many-requests"
            ) {

                showMessage(
                    "Too many sign-in attempts. Wait a few minutes and try again."
                );
            }
            else if (
                authError &&
                authError.code ===
                "auth/network-request-failed"
            ) {

                showMessage(
                    "Network error while signing in to Firebase. Check your connection and try again."
                );
            }
            else {

                showMessage(
                    "Firebase Authentication sign-in failed (" +
                    (
                        authError.code ||
                        authError.message ||
                        "unknown error"
                    ) +
                    "). The admin Auth account / admin claim may not be set up yet."
                );
            }

            return;
        }


        // -------------------------------------------------
        // VERIFY THE ADMIN CLAIM
        // -------------------------------------------------
        // The claim is read from the fresh ID token, so it is
        // set at sign-in time. If it is missing, sign straight
        // back out: letting the session continue would only
        // fail later on every save with permission-denied.

        let tokenResult;

        try {

            tokenResult =
                await authUser.getIdTokenResult();
        }
        catch (tokenError) {

            console.error(
                "Could not verify admin claim:",
                tokenError
            );

            await signOut(auth).catch(
                () => { }
            );

            showMessage(
                "Could not verify the admin claim on the Firebase account. Check your connection and try again."
            );

            return;
        }

        if (
            !tokenResult ||
            tokenResult.claims.admin !== true
        ) {

            console.error(
                "Firebase Auth user has no admin claim."
            );

            await signOut(auth).catch(
                () => { }
            );

            showMessage(
                "Signed in to Firebase Authentication, but the admin claim is not set on this account. Set the custom claim { admin: true } on this Auth user and try again."
            );

            return;
        }


        // -------------------------------------------------
        // SAVE SESSION
        // -------------------------------------------------

        sessionStorage.setItem(
            "adminLoggedIn",
            "true"
        );

        sessionStorage.setItem(
            "adminUsername",
            username
        );

        sessionStorage.setItem(
            "adminRole",
            normalizedRole
        );


        // -------------------------------------------------
        // SUCCESS
        // -------------------------------------------------

        console.log(
            "LOGIN SUCCESS"
        );

        console.log(
            "Username:",
            username
        );

        console.log(
            "Role:",
            normalizedRole
        );

        console.log(
            "Super Admin:",
            normalizedRole === "superadmin"
        );

        console.log(
            "================================"
        );


        showMessage(
            "Login successful. Redirecting...",
            "success"
        );


        // -------------------------------------------------
        // REDIRECT
        // -------------------------------------------------

        setTimeout(
            () => {

                window.location.replace(
                    "admin.html"
                );

            },
            300
        );

    }
    catch (error) {

        console.error(
            "ADMIN LOGIN ERROR:",
            error
        );


        showMessage(
            "Login failed: " +
            error.message
        );

    }
    finally {

        if (loginBtn) {

            loginBtn.disabled = false;

            loginBtn.innerHTML =
                `
                <span>Sign In</span>
                <span>→</span>
                `;
        }
    }
}


// =====================================================
// LOGIN BUTTON
// =====================================================

if (loginBtn) {

    loginBtn.addEventListener(
        "click",
        login
    );
}


// =====================================================
// ENTER KEY
// =====================================================

[
    usernameInput,
    passwordInput
].forEach(
    input => {

        if (!input) return;

        input.addEventListener(
            "keydown",
            event => {

                if (
                    event.key === "Enter"
                ) {

                    event.preventDefault();

                    login();
                }
            }
        );
    }
);


// =====================================================
// CLEAR MESSAGE
// =====================================================

if (usernameInput) {

    usernameInput.addEventListener(
        "input",
        () => {

            if (msg) {
                msg.textContent = "";
            }
        }
    );
}


if (passwordInput) {

    passwordInput.addEventListener(
        "input",
        () => {

            if (msg) {
                msg.textContent = "";
            }
        }
    );
}


// =====================================================
// START
// =====================================================

console.log(
    "✅ Admin Login JS Loaded"
);
