// =====================================================
// A/L 2028 — ADMIN-UPLOADED PAPERS (STUDENT SIDE)
// =====================================================
// Renders papers the admin uploads from
// al2028-paper-upload.html (Firestore collection
// al2028Papers) into the A/L 2028 list page that loads
// this module. Realtime: any admin change (new paper,
// View / Download toggle) updates the list immediately.
//
// Mount (set by the list page):
//   <div class="papers" id="al2028DynamicPapers"
//        data-section="theory">
//   <section class="paper-list" id="al2028DynamicPapers"
//        data-section="smart-book">
//   <section class="paper-list" id="al2028DynamicPapers"
//        data-section="school-paper">
//
// A paper is hidden when viewAllowed === false or
// published === false. Download appears only when
// downloadAllowed === true. Theory papers open in the
// protected viewer (theory-paper-viewer.html?url=...);
// Smart Book / School Paper answers open the uploaded
// PDF directly in a new tab.
// =====================================================

import {
    db,
    collection,
    onSnapshot,
    query,
    where
} from "../../firebase.js";


const mount =
    document.getElementById("al2028DynamicPapers");


if (mount) {

    const section = mount.dataset.section || "";

    const BOOK_ICON = '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';


    function escapeHTML(value) {

        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");

    }


    function fileNameFor(title) {

        return String(title || "paper")
            .replace(/[^a-zA-Z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 60) || "paper";

    }


    function injectStyles() {

        if (document.getElementById("al2028DynStyles")) {
            return;
        }

        const style = document.createElement("style");

        style.id = "al2028DynStyles";

        style.textContent = `
            #al2028DynamicPapers .dyn-download { display: inline-flex; align-items: center; border-radius: 999px; padding: 9px 16px; font-size: 12px; font-weight: 800; text-decoration: none; color: #a6ff2e; background: transparent; border: 1px solid rgba(166,255,46,.55); }
            #al2028DynamicPapers .paper .download { display: inline-flex; align-items: center; border-radius: 999px; padding: 9px 16px; font-size: 12px; font-weight: 800; text-decoration: none; color: #a6ff2e; background: transparent; border: 1px solid rgba(166,255,46,.55); }
            #al2028DynamicPapers .dyn-paper { display: grid; gap: 8px; }
            #al2028DynamicPapers .dyn-paper .dyn-download { justify-self: start; }
        `;

        document.head.appendChild(style);

    }


    function createTheoryCard(item) {

        const no = String(item.paperNo || "").padStart(2, "0");
        const title = item.title || ("Paper " + no);

        const article = document.createElement("article");
        article.className = "paper";

        article.innerHTML = `
            <div class="number">${escapeHTML(no)}</div>
            <div class="info">
                <div class="kicker">THEORY EXAMINATION</div>
                <h3>${escapeHTML(title)}</h3>
                <p>Uploaded answer PDF for Theory Examination ${escapeHTML(title)}.</p>
            </div>
            <a class="open" href="theory-paper-viewer.html?url=${encodeURIComponent(item.pdfUrl)}&title=${encodeURIComponent(title)}">Open ${escapeHTML(title)} →</a>
            ${item.downloadAllowed === true
                ? `<a class="download" href="${escapeHTML(item.pdfUrl)}" download="${escapeHTML(fileNameFor(title))}.pdf">↓ Download</a>`
                : ""}
        `;

        return article;

    }


    function createListCard(item) {

        const no = String(item.paperNo || "").padStart(2, "0");
        const title = item.title || ("Paper No. " + no);

        const sectionLabel = section === "smart-book"
            ? "Smart Book Answers"
            : "School Paper Answers";

        const wrap = document.createElement("div");
        wrap.className = "dyn-paper";

        wrap.innerHTML = `
            <a class="paper-card" href="${escapeHTML(item.pdfUrl)}" target="_blank" rel="noopener noreferrer">
                <span class="paper-icon" aria-hidden="true">${BOOK_ICON}</span>
                <span>
                    <h2>${escapeHTML(title)}</h2>
                    <p>Answer PDF · ${escapeHTML(sectionLabel)} — opens in a new tab</p>
                    <span class="open-link">Open Answers →</span>
                </span>
                <span class="tag">AVAILABLE</span>
            </a>
            ${item.downloadAllowed === true
                ? `<a class="dyn-download" href="${escapeHTML(item.pdfUrl)}" download="${escapeHTML(fileNameFor(title))}.pdf">↓ Download</a>`
                : ""}
        `;

        return wrap;

    }


    // Theory page shows a "N PAPERS" count — include uploads.
    // The static count is captured once; later renders must not
    // add the dynamic papers on top of an already-updated count.
    let basePaperCount = null;

    function updateTheoryCount(dynamicNow) {

        const panel = mount.closest(".panel");
        const countEl = panel
            ? panel.querySelector(".count")
            : null;

        if (!countEl) {
            return;
        }

        if (basePaperCount === null) {

            const match = String(countEl.textContent || "")
                .match(/(\d+)\s*PAPERS/i);

            basePaperCount = match ? Number(match[1]) : 0;

        }

        countEl.textContent =
            `${basePaperCount + dynamicNow} PAPERS`;

    }


    function render(items) {

        // Keep the static cards; only rebuild the dynamic ones.
        mount
            .querySelectorAll("[data-dyn-paper]")
            .forEach(function (el) {
                el.remove();
            });

        const visible = items
            .filter(function (x) {
                return (
                    x.viewAllowed !== false &&
                    x.published !== false &&
                    x.pdfUrl
                );
            })
            .sort(function (a, b) {
                return Number(a.paperNo || 0) - Number(b.paperNo || 0);
            });

        visible.forEach(function (item) {

            const card = section === "theory"
                ? createTheoryCard(item)
                : createListCard(item);

            card.setAttribute("data-dyn-paper", "true");
            mount.appendChild(card);

        });

        if (section === "theory") {
            updateTheoryCount(
                mount.querySelectorAll("[data-dyn-paper]").length
            );
        }

    }


    injectStyles();

    onSnapshot(
        query(
            collection(db, "al2028Papers"),
            where("section", "==", section)
        ),
        function (snapshot) {
            render(
                snapshot.docs.map(function (d) {
                    return { id: d.id, ...d.data() };
                })
            );
        },
        function (error) {
            console.error(
                "A/L 2028 uploaded papers listener failed:",
                error
            );
        }
    );

}
