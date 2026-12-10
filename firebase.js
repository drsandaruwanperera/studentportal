// =====================================================
// FIREBASE APP
// =====================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-app.js";

import { getAuth, reauthenticateWithCredential, EmailAuthProvider, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";

import {
    getFirestore,
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    query,
    where,
    limit,
    writeBatch,
    runTransaction
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

import {
    getStorage
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-storage.js";

const firebaseConfig = {
    apiKey: "AIzaSyAKbrx_tt4SXi1obmDIvqUVi2VmcXCs0_8",
    authDomain: "answersheet2026.firebaseapp.com",
    projectId: "answersheet2026",
    storageBucket: "answersheet2026.firebasestorage.app",
    messagingSenderId: "953495846284",
    appId: "1:953495846284:web:0f1f9def812a5cbef16aa9"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const storage = getStorage(app);

export {
    app,
    db,
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    query,
    where,
    limit,
    writeBatch,
    runTransaction,
    auth,
    storage,
    reauthenticateWithCredential,
    EmailAuthProvider,
    signInWithEmailAndPassword,
    signOut
};

if (
    window.location.pathname.endsWith("/dashboard.html") ||
    window.location.pathname.endsWith("dashboard.html")
) {
    import("./dashboard-enhancements.js?v=7").catch((error) => {
        console.error("Dashboard enhancement module failed to load:", error);
    });

    import("./dashboard-paper-count-fix.js?v=1").catch((error) => {
        console.error("Dashboard paper count fix failed to load:", error);
    });

}
