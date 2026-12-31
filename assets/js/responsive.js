(function () {
    function initResponsive(signal) {
    const activeSignal = signal || window.bsodCurrentSignal;
    const childContainer = document.querySelector(".child-container");
    const content = document.querySelector(".content");
    const sidenav = document.querySelector(".sidenav");
    const toc = document.querySelector(".toc");
    if (!childContainer || !content) return;

    const snChild = sidenav ? sidenav.querySelector(".sn-child") : null;
    const tocList = toc ? toc.querySelector(".table-of-contents") : null;

    let tocToggleBtn = null;
    let tocBodyWrap = null;
    let snToggleBtn = null;
    let snBodyWrap = null;
    let tocLinks = [];

    if (snChild) {
        snBodyWrap = document.createElement("div");
        snBodyWrap.className = "sn-body";
        const snBodyClip = document.createElement("div");
        snBodyClip.className = "sn-body-clip";
        snChild.parentNode.insertBefore(snBodyWrap, snChild);
        snBodyClip.appendChild(snChild);
        snBodyWrap.appendChild(snBodyClip);

        snToggleBtn = document.createElement("button");
        snToggleBtn.type = "button";
        snToggleBtn.className = "sidenav-toggle";
        snToggleBtn.setAttribute("aria-expanded", "false");
        snToggleBtn.textContent = "docs [+]";
        sidenav.insertBefore(snToggleBtn, snBodyWrap);

        snToggleBtn.addEventListener("click", () => {
            sidenav.classList.toggle("is-collapsed");
            const collapsed = sidenav.classList.contains("is-collapsed");
            snToggleBtn.setAttribute("aria-expanded", String(!collapsed));
            snToggleBtn.textContent = collapsed ? "docs [+]" : "docs [-]";
            snBodyWrap.setAttribute("aria-hidden", String(collapsed));
        });
    }

    if (tocList) {
        tocBodyWrap = document.createElement("div");
        tocBodyWrap.className = "toc-body";
        const bodyClip = document.createElement("div");
        bodyClip.className = "toc-body-clip";
        tocList.parentNode.insertBefore(tocBodyWrap, tocList);
        bodyClip.appendChild(tocList);
        tocBodyWrap.appendChild(bodyClip);

        tocLinks = Array.from(tocList.querySelectorAll('a[href^="#"]'));
        tocToggleBtn = document.createElement("button");
        tocToggleBtn.type = "button";
        tocToggleBtn.className = "toc-toggle";
        tocToggleBtn.setAttribute("aria-expanded", "false");
        tocToggleBtn.textContent = "toc [+]";
        toc.insertBefore(tocToggleBtn, tocBodyWrap);

        tocToggleBtn.addEventListener("click", () => {
            toc.classList.toggle("is-collapsed");
            const collapsed = toc.classList.contains("is-collapsed");
            tocToggleBtn.setAttribute("aria-expanded", String(!collapsed));
            tocToggleBtn.textContent = collapsed ? "toc [+]" : "toc [-]";
            tocBodyWrap.setAttribute("aria-hidden", String(collapsed));
        });

        tocLinks.forEach((link) => {
            link.addEventListener("click", () => {
                if (toc.classList.contains("is-mobile-toc")) {
                    toc.classList.add("is-collapsed");
                    tocToggleBtn.setAttribute("aria-expanded", "false");
                    tocToggleBtn.textContent = "toc [+]";
                    tocBodyWrap.setAttribute("aria-hidden", "true");
                }
            });
        });
    }

    const mql = window.matchMedia("(max-width: 1120px)");
    function placePanels() {
        if (mql.matches) {
            let insertAfter =
                content.querySelector(":scope > .term-drawer") ||
                content.querySelector(":scope > nav");

            if (snChild) {
                if (sidenav.parentNode !== content) {
                    if (insertAfter && insertAfter.nextSibling) {
                        content.insertBefore(sidenav, insertAfter.nextSibling);
                    } else if (insertAfter) {
                        content.appendChild(sidenav);
                    } else {
                        content.insertBefore(sidenav, content.firstChild);
                    }
                }
                insertAfter = sidenav;
                sidenav.classList.add("is-mobile-sidenav", "is-collapsed");
                if (snToggleBtn) {
                    snToggleBtn.setAttribute("aria-expanded", "false");
                    snToggleBtn.textContent = "docs [+]";
                }
                if (snBodyWrap) snBodyWrap.setAttribute("aria-hidden", "true");
            }

            if (tocList) {
                if (toc.parentNode !== content) {
                    if (insertAfter && insertAfter.nextSibling) {
                        content.insertBefore(toc, insertAfter.nextSibling);
                    } else if (insertAfter) {
                        content.appendChild(toc);
                    } else {
                        content.insertBefore(toc, content.firstChild);
                    }
                }
                toc.classList.add("is-mobile-toc", "is-collapsed");
                if (tocToggleBtn) {
                    tocToggleBtn.setAttribute("aria-expanded", "false");
                    tocToggleBtn.textContent = "toc [+]";
                }
                if (tocBodyWrap) tocBodyWrap.setAttribute("aria-hidden", "true");
            }
        } else {
            if (snChild && sidenav.parentNode !== childContainer) {
                childContainer.insertBefore(sidenav, childContainer.firstChild);
            }
            if (sidenav) {
                sidenav.classList.remove("is-mobile-sidenav", "is-collapsed");
            }
            if (snBodyWrap) snBodyWrap.removeAttribute("aria-hidden");

            if (tocList && toc.parentNode !== childContainer) {
                childContainer.appendChild(toc);
            }
            if (toc) {
                toc.classList.remove("is-mobile-toc", "is-collapsed");
            }
            if (tocBodyWrap) tocBodyWrap.removeAttribute("aria-hidden");
        }
    }

    placePanels();
    const mqlOpts = activeSignal ? { signal: activeSignal } : undefined;
    if (typeof mql.addEventListener === "function") {
        mql.addEventListener("change", placePanels, mqlOpts);
    } else if (typeof mql.addListener === "function") {
        mql.addListener(placePanels);
        if (activeSignal) {
            activeSignal.addEventListener("abort", () => mql.removeListener(placePanels), { once: true });
        }
    }

    // Scroll-spy for TOC headings
    const targets = tocLinks
        .map((link) => {
            const rawId = link.getAttribute("href").slice(1);
            let el = document.getElementById(rawId);
            if (!el) {
                try {
                    el = document.getElementById(decodeURIComponent(rawId));
                } catch {}
            }
            return el ? { link, el } : null;
        })
        .filter(Boolean);

    if (targets.length > 0) {
        let rafPending = false;
        let prevActive = null;
        function updateActiveHeading() {
            rafPending = false;
            const threshold = 110;
            let active = targets[0];
            for (const item of targets) {
                if (item.el.getBoundingClientRect().top <= threshold) {
                    active = item;
                } else {
                    break;
                }
            }
            if (active === prevActive) return;
            if (prevActive) prevActive.link.classList.remove("is-active");
            active.link.classList.add("is-active");
            prevActive = active;
        }

        window.addEventListener(
            "scroll",
            () => {
                if (!rafPending) {
                    rafPending = true;
                    requestAnimationFrame(updateActiveHeading);
                }
            },
            activeSignal ? { passive: true, signal: activeSignal } : { passive: true }
        );
        updateActiveHeading();
    }

    document.querySelectorAll(".artist-fold-summary").forEach((btn) => {
        btn.addEventListener("click", () => {
            const fold = btn.closest(".artist-fold");
            if (!fold) return;
            const isOpen = fold.classList.toggle("is-open");
            btn.setAttribute("aria-expanded", String(isOpen));
            const state = btn.querySelector(".artist-fold-state");
            if (state) state.textContent = isOpen ? "[-]" : "[+]";
            const clip = fold.querySelector(".artist-fold-clip");
            if (clip) clip.setAttribute("aria-hidden", String(!isOpen));
        });
    });

    function wireCaptionFold(wrapEl) {
        if (!wrapEl || wrapEl.dataset.foldBound) return;
        wrapEl.dataset.foldBound = "1";
        const btn = wrapEl.querySelector(".caption-fold-btn");
        const stateEl = wrapEl.querySelector(".caption-fold-state");
        const clipEl = wrapEl.querySelector(".caption-fold-clip");
        if (!btn) return;
        btn.addEventListener("click", () => {
            const isOpen = wrapEl.classList.toggle("is-open");
            btn.setAttribute("aria-expanded", String(isOpen));
            if (stateEl) stateEl.textContent = isOpen ? "[-]" : "[+]";
            if (clipEl) clipEl.setAttribute("aria-hidden", String(!isOpen));
        });
    }

    document.querySelectorAll(".post-body p.caption, .page-body > p.caption").forEach((p) => {
        const wrap = document.createElement("div");
        wrap.className = "caption caption-fold";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "caption-fold-btn";
        btn.setAttribute("aria-expanded", "false");

        const lbl = document.createElement("span");
        lbl.className = "caption-fold-label";
        lbl.textContent = "caption";

        const st = document.createElement("span");
        st.className = "caption-fold-state";
        st.setAttribute("aria-hidden", "true");
        st.textContent = "[+]";

        btn.appendChild(lbl);
        btn.appendChild(st);

        const clip = document.createElement("div");
        clip.className = "caption-fold-clip";
        clip.setAttribute("aria-hidden", "true");

        const inner = document.createElement("div");
        inner.className = "caption-fold-inner";

        const body = document.createElement("div");
        body.className = "caption-fold-body";
        while (p.firstChild) {
            body.appendChild(p.firstChild);
        }

        inner.appendChild(body);
        clip.appendChild(inner);
        wrap.appendChild(btn);
        wrap.appendChild(clip);

        if (p.parentNode) {
            p.parentNode.replaceChild(wrap, p);
        }
        wireCaptionFold(wrap);
    });

    document.querySelectorAll(".caption-fold").forEach(wireCaptionFold);
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.responsive = initResponsive;
    initResponsive(window.bsodCurrentSignal);
})();
