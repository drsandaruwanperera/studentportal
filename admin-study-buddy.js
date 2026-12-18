/* Admin -> Settings -> Study Buddy AI.
   Toggle + daily question limit saved to appSettings/studyBuddy
   (merge), the same appSettings pattern as navVisibility and
   examComingSoon. Default OFF: absent doc or enabled !== true
   means students see no change. Superadmin only. */
import {
  db, doc, onSnapshot, setDoc,
  collection, query, where, getDocs
} from "./firebase.js";

const card = document.getElementById("studyBuddyCard");

if (card) {
  const role = String(sessionStorage.getItem("adminRole") || "")
    .trim().toLowerCase().replace(/[\s_-]+/g, "");
  const loggedIn = sessionStorage.getItem("adminLoggedIn") === "true";
  const superAdmin = loggedIn && (role === "full" || role === "superadmin");
  const adminUsername = sessionStorage.getItem("adminUsername") || "Admin";

  const toggle = document.getElementById("studyBuddyToggle");
  const limitInput = document.getElementById("studyBuddyDailyLimit");
  const limitSaveBtn = document.getElementById("studyBuddyLimitSaveBtn");
  const status = document.getElementById("studyBuddyStatus");
  const usageEl = document.getElementById("studyBuddyUsageToday");

  if (!superAdmin) {
    card.hidden = true;
  } else {
    const settingRef = doc(db, "appSettings", "studyBuddy");
    let current = { enabled: false, dailyLimit: 30 };
    let saving = false;

    function setStatus(text, isError) {
      status.textContent = text || "";
      status.classList.toggle("error", Boolean(isError));
      status.setAttribute("role", isError ? "alert" : "status");
    }

    function syncControls() {
      toggle.checked = current.enabled === true;
      toggle.disabled = saving;
      if (document.activeElement !== limitInput) {
        limitInput.value = String(current.dailyLimit || 30);
      }
      limitInput.disabled = saving;
      limitSaveBtn.disabled = saving;
    }

    async function save(patch, label) {
      saving = true;
      syncControls();
      setStatus("Saving...");
      try {
        await setDoc(settingRef, {
          ...patch,
          updatedAt: Date.now(),
          updatedBy: adminUsername
        }, { merge: true });
        current = { ...current, ...patch };
        setStatus("✓ Saved — " + label);
      } catch (err) {
        console.error("Study Buddy setting save failed", err);
        setStatus("⚠ Could not save. Check your connection and try again.", true);
      } finally {
        saving = false;
        syncControls();
      }
    }

    toggle.addEventListener("change", () => {
      const next = toggle.checked;
      save({ enabled: next },
        next ? "Study Buddy AI is ON for students."
             : "Study Buddy AI is OFF. Students see no change.");
    });

    limitSaveBtn.addEventListener("click", () => {
      const value = Math.floor(Number(limitInput.value));
      if (!Number.isFinite(value) || value < 1 || value > 500) {
        setStatus("⚠ Daily limit must be a whole number between 1 and 500.", true);
        syncControls();
        return;
      }
      save({ dailyLimit: value }, "Daily limit is now " + value + " questions per student.");
    });

    onSnapshot(settingRef, (snap) => {
      const data = snap.exists() ? snap.data() : null;
      current = {
        enabled: Boolean(data && data.enabled === true),
        dailyLimit: Number(data && data.dailyLimit) > 0
          ? Math.floor(Number(data.dailyLimit)) : 30
      };
      syncControls();
      if (!saving) {
        setStatus(current.enabled
          ? "Study Buddy AI is ON. Students can open the chat from Study Buddy."
          : "Study Buddy AI is OFF (default). Turn it on only after the Cloud Function is deployed — see the setup guide.");
      }
    }, (err) => {
      console.error("Study Buddy setting read failed", err);
      setStatus("⚠ Could not read the live setting.", true);
    });

    // Questions asked today (best effort — needs studyBuddyUsage read
    // access in Firestore rules; the chat itself works without it
    // because the Cloud Function uses the Admin SDK).
    (async () => {
      try {
        const shifted = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
        const today = shifted.toISOString().slice(0, 10);
        const snap = await getDocs(query(
          collection(db, "studyBuddyUsage"),
          where("date", "==", today)
        ));
        let total = 0;
        snap.forEach((docSnap) => {
          total += Number(docSnap.data().count) || 0;
        });
        usageEl.textContent = String(total);
      } catch (err) {
        usageEl.textContent = "—";
        usageEl.title = "Publish the updated Firestore rules to see usage here.";
      }
    })();
  }
}
