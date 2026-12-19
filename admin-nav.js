/* =====================================================
   SHARED ADMIN NAVIGATION  (admin-nav.js?v=5)
   Renders the LMT admin sidebar into <div id="admin-nav">.
   Standalone: no dependency on admin.js or session.js,
   and it NEVER redirects anyone — per-page scripts own
   the auth redirects. Reads sessionStorage adminUsername
   / adminRole only to show the signed-in admin and to
   hide superadmin-only items from limited admins
   (role logic mirrors admin.js).
===================================================== */
(function () {
    "use strict";

    var mount = document.getElementById("admin-nav");
    if (!mount) {
        return;
    }

    /* ---------- Session / role (mirrors admin.js) ---------- */

    var adminUsername = sessionStorage.getItem("adminUsername") || "Admin";

    var storedRole = String(sessionStorage.getItem("adminRole") || "limited")
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, "");

    // full / superadmin = SUPER ADMIN, anything else = limited
    var isSuperAdmin = storedRole === "superadmin" || storedRole === "full";

    var roleLabel = isSuperAdmin ? "Super Administrator" : "Administrator";

    /* ---------- Current page ---------- */

    var section = (document.body && document.body.getAttribute("data-admin-section")) || "";

    var currentFile = window.location.pathname
        .split("/")
        .pop()
        .toLowerCase()
        .split("?")[0]
        .split("#")[0];

    var currentHash = window.location.hash || "";

    /* ---------- Icons (Lucide-style stroke SVG, same as the student dashboards) ---------- */

    function icon(paths) {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
            'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true">' + paths + "</svg>";
    }

    var ICONS = {
        dashboard: icon('<path d="m3 10.5 9-8 9 8"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>'),
        students: icon('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
        user: icon('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>'),
        upload: icon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>'),
        results: icon('<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>'),
        papers: icon('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M8 6h8"/>'),
        book: icon('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'),
        sliders: icon('<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M2 14h4"/><path d="M10 8h4"/><path d="M18 16h4"/>'),
        layout: icon('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'),
        lock: icon('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
        megaphone: icon('<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>'),
        announce: icon('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>'),
        smartphone: icon('<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>'),
        chart: icon('<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-8"/><path d="M22 20H2"/>'),
        clipboard: icon('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>'),
        download: icon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>'),
        wrench: icon('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>'),
        settings: icon('<circle cx="12" cy="12" r="3"/><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>'),
        palette: icon('<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>'),
        logout: icon('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>'),
        wallet: icon('<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>'),
        exam: icon('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>'),
        sms: icon('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
        chevron: icon('<path d="m6 9 6 6 6-6"/>')
    };

    /* ---------- Nav model ---------- */

    // superadmin: true = hidden from limited admins (mirrors the old
    // sidebars, where every item except Dashboard / Students was
    // marked superadmin-only). Student Deletion is deliberately NOT
    // in this nav — it lives on students.html for super admins only.
    var NAV = [
        { section: "dashboard", label: "Dashboard", href: "admin.html", icon: "dashboard", superadmin: true },
        {
            section: "students", label: "Students", href: "students.html", icon: "students",
            children: [
                { label: "All Students", href: "students.html", icon: "user" },
                { label: "Import Students", href: "import-students.html", icon: "upload", superadmin: true },
                { label: "Grade 11 Past Student Records", href: "grade11-past-student-records.html", icon: "clipboard", superadmin: true }
            ]
        },
        { section: "fees", label: "Fees", href: "admin-fees.html", icon: "wallet", superadmin: true },
        { section: "exam", label: "Exam", href: "admin-exam.html", icon: "exam", superadmin: true },
        { section: "sms", label: "SMS", href: "admin-sms.html", icon: "sms", superadmin: true },
        { section: "results", label: "Results", href: "admin-results.html", icon: "results", superadmin: true },
        {
            section: "papers", label: "Papers", href: "paper-management.html", icon: "papers", superadmin: true,
            children: [
                { label: "Paper Management", href: "paper-management.html", icon: "book" },
                { label: "Program Publishing", href: "admin-program-control.html", icon: "sliders" },
                { label: "Dashboard Study Control", href: "admin-study-control.html", icon: "layout" },
                { label: "Monthly Paper Access", href: "monthly-access-admin.html", icon: "lock" }
            ]
        },
        {
            section: "notices", label: "Notices", href: "pop-notices.html", icon: "megaphone", superadmin: true,
            children: [
                { label: "Pop Notices", href: "pop-notices.html", icon: "megaphone" },
                { label: "Announcements", href: "admin-announcements.html", icon: "announce" },
                { label: "App Install Popup", href: "pop-notices.html#app-install", icon: "smartphone" }
            ]
        },
        {
            section: "reports", label: "Reports", href: "reports.html", icon: "chart", superadmin: true,
            children: [
                { label: "Reports", href: "reports.html", icon: "chart" },
                { label: "1st Onboarding Report", href: "onboarding-report.html", icon: "clipboard" },
                { label: "Installed App Report", href: "app-installs.html", icon: "download" }
            ]
        },
        { section: "maintenance", label: "Maintenance", href: "admin-maintenance.html", icon: "wrench", superadmin: true },
        {
            section: "settings", label: "Settings", href: "theme-scheduler.html", icon: "settings", superadmin: true,
            children: [
                { label: "Theme & Seasons", href: "theme-scheduler.html", icon: "palette" }
            ]
        }
    ];

    /* ---------- Helpers ---------- */

    function fileOf(href) {
        return href.split("#")[0].split("?")[0].toLowerCase();
    }

    function isActiveHref(href) {
        if (fileOf(href) !== currentFile) {
            return false;
        }
        // pop-notices.html#app-install is active only on that anchor.
        if (href.indexOf("#") !== -1) {
            return href.slice(href.indexOf("#")) === currentHash;
        }
        // Plain pop-notices.html is NOT active on the #app-install anchor.
        if (currentFile === "pop-notices.html" && currentHash === "#app-install") {
            return false;
        }
        return true;
    }

    function escAttr(value) {
        return String(value).replace(/"/g, "&quot;");
    }

    /* ---------- Build ---------- */

    var html = "";
    html += '<aside class="admin-nav-sidebar" aria-label="Admin navigation">';

    // Brand
    html += '<div class="admin-nav-brand">';
    html += '<div class="admin-nav-logo"><img src="icons/dr-sandaruwan-lms-app.svg?v=1" alt="Dr. Sandaruwan LMS logo"></div>';
    html += '<div class="admin-nav-brand-text">';
    html += '<span class="admin-nav-brand-name">Dr. Sandaruwan LMS</span>';
    html += '<span class="admin-nav-brand-sub">ADMINISTRATION</span>';
    html += "</div></div>";

    // Nav
    html += '<nav class="admin-nav">';

    NAV.forEach(function (item) {
        if (item.superadmin && !isSuperAdmin) {
            return;
        }

        var isSectionActive = section === item.section;
        var children = (item.children || []).filter(function (child) {
            return isSuperAdmin || !child.superadmin;
        });

        var childActive = children.some(function (child) {
            return isActiveHref(child.href);
        });

        var parentActive = isSectionActive && (!item.children || !childActive);
        var parentClass = "admin-nav-item" + (parentActive ? " active" : "") +
            (item.superadmin ? " superadmin-only" : "");

        if (!item.children) {
            html += '<a href="' + escAttr(item.href) + '" class="' + parentClass + '"' +
                (parentActive ? ' aria-current="page"' : "") + ">" +
                '<span class="admin-nav-icon">' + ICONS[item.icon] + "</span>" +
                '<span class="admin-nav-label">' + item.label + "</span></a>";
            return;
        }

        // Group: parent row links to the landing page, chevron expands/collapses.
        var expanded = isSectionActive;
        html += '<div class="admin-nav-group' + (expanded ? "" : " collapsed") + '">';
        html += '<div class="admin-nav-row">';
        html += '<a href="' + escAttr(item.href) + '" class="' + parentClass + '"' +
            (parentActive ? ' aria-current="page"' : "") + ">" +
            '<span class="admin-nav-icon">' + ICONS[item.icon] + "</span>" +
            '<span class="admin-nav-label">' + item.label + "</span></a>";
        html += '<button type="button" class="admin-nav-chevron" aria-expanded="' +
            (expanded ? "true" : "false") + '" aria-label="Expand ' + escAttr(item.label) + '">' +
            ICONS.chevron + "</button>";
        html += "</div>";
        html += '<div class="admin-nav-children">';
        children.forEach(function (child) {
            var active = isActiveHref(child.href);
            html += '<a href="' + escAttr(child.href) + '" class="admin-nav-item admin-nav-child' +
                (active ? " active" : "") +
                (child.superadmin ? " superadmin-only" : "") + '"' +
                (active ? ' aria-current="page"' : "") + ">" +
                '<span class="admin-nav-icon">' + ICONS[child.icon] + "</span>" +
                '<span class="admin-nav-label">' + child.label + "</span></a>";
        });
        html += "</div></div>";
    });

    html += "</nav>";

    // Signed-in admin + sign out
    var initial = (adminUsername || "A").trim().charAt(0).toUpperCase() || "A";
    html += '<div class="admin-nav-bottom">';
    html += '<div class="admin-nav-user">';
    html += '<div class="admin-nav-avatar" aria-hidden="true">' + initial + "</div>";
    html += '<div class="admin-nav-user-info">';
    html += '<strong id="adminUsername"></strong>';
    html += '<span id="adminRole"></span>';
    html += "</div></div>";
    html += '<button type="button" id="adminNavLogoutBtn" class="admin-nav-logout">' +
        ICONS.logout + '<span class="admin-nav-label">Sign Out</span></button>';
    html += "</div>";

    html += "</aside>";

    mount.innerHTML = html;

    // Username / role via textContent (never interpolated into HTML).
    var nameEl = document.getElementById("adminUsername");
    if (nameEl) {
        nameEl.textContent = adminUsername;
    }
    var roleEl = document.getElementById("adminRole");
    if (roleEl) {
        roleEl.textContent = roleLabel;
    }

    /* ---------- Group expand / collapse ---------- */

    var chevrons = mount.querySelectorAll(".admin-nav-chevron");
    Array.prototype.forEach.call(chevrons, function (btn) {
        btn.addEventListener("click", function () {
            var group = btn.closest(".admin-nav-group");
            if (!group) {
                return;
            }
            var collapsed = group.classList.toggle("collapsed");
            btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
        });
    });

    /* ---------- Sign out (mirrors admin.js: confirm, clear, admin-login.html) ---------- */

    var logoutBtn = document.getElementById("adminNavLogoutBtn");
    if (logoutBtn) {
        logoutBtn.addEventListener("click", function () {
            if (!window.confirm("Logout from Admin Panel?")) {
                return;
            }
            sessionStorage.removeItem("adminLoggedIn");
            sessionStorage.removeItem("adminRole");
            sessionStorage.removeItem("adminUsername");
            window.location.replace("admin-login.html");
        });
    }
})();
