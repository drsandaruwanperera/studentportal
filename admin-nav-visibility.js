/* Admin -> Settings -> Navigation Buttons.
   The toggle list is rendered from STUDENT_NAV_ITEMS in
   student-nav-config.js, so a future button added to that
   config appears here automatically. Saves the full buttons
   map to Firestore appSettings/navVisibility (merge), the
   same appSettings pattern as feesComingSoon. */
import {
  NAV_VISIBILITY_COLLECTION,
  NAV_VISIBILITY_DOC_ID,
  STUDENT_NAV_ITEMS,
  buildNavVisibilityDocument,
  navVisibilityMapFromData,
  navigationToggleRowsHtml
} from "./student-nav-config.js?v=1";
import { db, doc, onSnapshot, setDoc } from "./firebase.js";

const list = document.getElementById("navigationButtonsList");
const status = document.getElementById("navigationButtonsStatus");

if (list && status) {
  const role = String(sessionStorage.getItem("adminRole") || "")
    .trim().toLowerCase().replace(/[\s_-]+/g, "");
  const loggedIn = sessionStorage.getItem("adminLoggedIn") === "true";
  const superAdmin = loggedIn && (role === "full" || role === "superadmin");
  const adminUsername = sessionStorage.getItem("adminUsername") || "Admin";
  const settingRef = doc(db, NAV_VISIBILITY_COLLECTION, NAV_VISIBILITY_DOC_ID);

  let loaded = false;
  let currentMap = navVisibilityMapFromData(null);
  const savingIds = new Set();

  list.innerHTML = navigationToggleRowsHtml(STUDENT_NAV_ITEMS, currentMap);

  function setStatus(text, isError) {
    status.textContent = text || "";
    status.classList.toggle("error", Boolean(isError));
    status.setAttribute("role", isError ? "alert" : "status");
  }

  function rowState(id, text, kind) {
    const row = list.querySelector('[data-nav-visibility-row="' + id + '"]');
    const state = row ? row.querySelector("[data-nav-visibility-state]") : null;
    if (!state) return;
    state.textContent = text || "";
    state.className = "nav-visibility-state" + (kind ? " " + kind : "");
  }

  function syncControls() {
    STUDENT_NAV_ITEMS.forEach((item) => {
      const toggle = list.querySelector('[data-nav-visibility-toggle="' + item.id + '"]');
      if (!toggle) return;
      toggle.checked = currentMap[item.id] !== false;
      toggle.disabled = !loaded || item.locked === true || savingIds.has(item.id);
    });
  }

  async function saveVisibility(item, visible) {
    if (!loaded || item.locked === true || savingIds.has(item.id)) return;
    const previousMap = { ...currentMap };
    currentMap = { ...currentMap, [item.id]: visible };
    savingIds.add(item.id);
    syncControls();
    rowState(item.id, "Saving…", "");
    setStatus("Saving live setting…", false);
    try {
      await setDoc(
        settingRef,
        buildNavVisibilityDocument(currentMap, STUDENT_NAV_ITEMS, adminUsername, Date.now()),
        { merge: true }
      );
      rowState(item.id, "✓ Saved", "saved");
      setStatus(
        "Saved: " + item.label + " is now " + (visible ? "shown" : "hidden") +
          " in the student navigation.",
        false
      );
      window.setTimeout(() => {
        if (!savingIds.has(item.id)) rowState(item.id, "", "");
      }, 1800);
    } catch (error) {
      console.error("Could not save navigation visibility setting", error);
      currentMap = previousMap;
      rowState(item.id, "⚠ Retry", "error");
      setStatus("Save failed. Check Firestore permissions and try again.", true);
    } finally {
      savingIds.delete(item.id);
      syncControls();
    }
  }

  STUDENT_NAV_ITEMS.forEach((item) => {
    const toggle = list.querySelector('[data-nav-visibility-toggle="' + item.id + '"]');
    if (!toggle) return;
    toggle.addEventListener("change", () => {
      void saveVisibility(item, toggle.checked);
    });
  });

  if (!superAdmin) {
    loaded = false;
    syncControls();
    setStatus("Superadmin only.", true);
  } else {
    syncControls();
    onSnapshot(
      settingRef,
      (snapshot) => {
        const nextMap = navVisibilityMapFromData(snapshot.exists() ? snapshot.data() : null);
        savingIds.forEach((id) => { nextMap[id] = currentMap[id]; });
        currentMap = nextMap;
        loaded = true;
        syncControls();
        if (!savingIds.size) {
          setStatus("Live setting loaded. Changes apply to students immediately.", false);
        }
      },
      (error) => {
        console.error("Could not load navigation visibility setting", error);
        loaded = false;
        syncControls();
        setStatus(
          "Could not load live setting. Students keep seeing all navigation buttons. Check Firestore permissions.",
          true
        );
      }
    );
  }
}
