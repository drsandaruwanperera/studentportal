/* =====================================================
   STUDENT NAVIGATION CONFIG — single source of truth

   The Admin -> Settings -> Navigation Buttons list is rendered
   from STUDENT_NAV_ITEMS below. To add a future navigation
   button:
   1. Add one { id, label } item here (use locked: true only
      for a button students must never lose).
   2. Add the button/link with data-nav-id="<same id>" to the
      desktop sidebar AND mobile bottom bar copies.
   3. Bump the ?v= version on the student-nav-visibility.js
      script tags and on the student-nav-config.js imports in
      student-nav-visibility.js / admin-nav-visibility.js.
   No Admin page edit is needed: the new item appears in the
   Admin toggle list automatically.

   Visibility is stored at Firestore appSettings/navVisibility
   as { buttons: { home: true, study: true, ... } }.
   Safe first state: an absent doc/field means VISIBLE; only an
   explicit false hides a button. Locked items are always
   visible, even if the stored map says false.
   ===================================================== */

export const STUDENT_NAV_ITEMS = Object.freeze([
  Object.freeze({ id: "home", label: "Home", locked: true, lockedNote: "Always shown so students can get back to their dashboard." }),
  Object.freeze({ id: "study", label: "Study" }),
  Object.freeze({ id: "fees", label: "Fees" }),
  Object.freeze({ id: "results", label: "Results" }),
  Object.freeze({ id: "activity", label: "Activity" }),
  Object.freeze({ id: "profile", label: "Profile", locked: true, lockedNote: "Always shown so students can reach sign-out." })
]);

export const NAV_VISIBILITY_COLLECTION = "appSettings";
export const NAV_VISIBILITY_DOC_ID = "navVisibility";

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function navVisibilityMapFromData(data, items = STUDENT_NAV_ITEMS) {
  const source = data && typeof data === "object"
    ? (data.buttons && typeof data.buttons === "object" ? data.buttons : data)
    : {};
  const map = {};
  items.forEach((item) => {
    map[item.id] = item.locked === true ? true : source[item.id] !== false;
  });
  return map;
}

export function isStudentNavItemVisible(item, visibilityMap) {
  if (!item) return true;
  if (item.locked === true) return true;
  return !visibilityMap || visibilityMap[item.id] !== false;
}

export function applyStudentNavVisibility(root, visibilityMap, items = STUDENT_NAV_ITEMS) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  const byId = new Map(items.map((item) => [item.id, item]));
  root.querySelectorAll("[data-nav-id]").forEach((element) => {
    const item = byId.get(element.getAttribute("data-nav-id"));
    if (!item) return; // Unknown/future markup fails open until it is added to the config.
    const visible = isStudentNavItemVisible(item, visibilityMap);
    element.hidden = !visible;
    if (element.style) element.style.display = visible ? "" : "none";
    if (visible) element.removeAttribute("aria-hidden");
    else element.setAttribute("aria-hidden", "true");
  });
}

export function buildNavVisibilityDocument(visibilityMap, items = STUDENT_NAV_ITEMS, updatedBy = "Admin", updatedAt = Date.now()) {
  const buttons = {};
  items.forEach((item) => {
    buttons[item.id] = isStudentNavItemVisible(item, visibilityMap);
  });
  return {
    buttons,
    updatedAt,
    updatedBy: String(updatedBy || "Admin")
  };
}

export function navigationToggleRowsHtml(items = STUDENT_NAV_ITEMS, visibilityMap = null) {
  const map = visibilityMap || navVisibilityMapFromData(null, items);
  return items.map((item) => {
    const locked = item.locked === true;
    const note = locked
      ? (item.lockedNote || "Always shown.")
      : "Shown in the student sidebar and bottom bar.";
    return [
      '<label class="nav-visibility-row" data-nav-visibility-row="' + escapeHtml(item.id) + '">',
      '  <span class="nav-visibility-copy"><strong>' + escapeHtml(item.label) + "</strong><small>" + escapeHtml(note) + "</small></span>",
      '  <span class="nav-visibility-control">',
      '    <span class="nav-visibility-state" data-nav-visibility-state aria-live="polite"></span>',
      '    <input type="checkbox" data-nav-visibility-toggle="' + escapeHtml(item.id) + '"' +
        (isStudentNavItemVisible(item, map) ? " checked" : "") +
        (locked ? ' disabled data-nav-visibility-locked="true"' : " disabled") +
        ' aria-label="Show ' + escapeHtml(item.label) + ' navigation button">',
      "  </span>",
      "</label>"
    ].join("\n");
  }).join("\n");
}
