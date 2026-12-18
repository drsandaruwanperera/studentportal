/* Student navigation visibility (app + web use the same pages).
   Reads appSettings/navVisibility in realtime and hides any
   [data-nav-id] button the superadmin turned off, in both the
   desktop sidebar and the mobile bottom bar. Fail-open: an
   absent setting or a read failure shows every button. */
import {
  NAV_VISIBILITY_COLLECTION,
  NAV_VISIBILITY_DOC_ID,
  applyStudentNavVisibility,
  navVisibilityMapFromData
} from "./student-nav-config.js?v=2";
import { db, doc, onSnapshot } from "./firebase.js";

let currentMap = navVisibilityMapFromData(null);

function apply() {
  applyStudentNavVisibility(document, currentMap);
}

apply();

onSnapshot(
  doc(db, NAV_VISIBILITY_COLLECTION, NAV_VISIBILITY_DOC_ID),
  (snapshot) => {
    currentMap = navVisibilityMapFromData(snapshot.exists() ? snapshot.data() : null);
    apply();
  },
  (error) => {
    console.error("Navigation visibility setting load failed", error);
    currentMap = navVisibilityMapFromData(null);
    apply();
  }
);

/* If a future page adds a nav button after load, apply the
   current setting to it as soon as it enters the DOM. */
if (typeof MutationObserver === "function" && document.body) {
  const observer = new MutationObserver((mutations) => {
    const hasNavButton = mutations.some((mutation) =>
      Array.from(mutation.addedNodes || []).some((node) =>
        node && node.nodeType === 1 &&
        (node.matches?.("[data-nav-id]") || node.querySelector?.("[data-nav-id]"))
      )
    );
    if (hasNavButton) apply();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
