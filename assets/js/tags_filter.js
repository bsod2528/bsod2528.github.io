(function () {
    function initTagsFilter(signal) {
    const activeSignal = signal || window.bsodCurrentSignal;
    const searchInput = document.getElementById("tags-search");
    const dirs = Array.from(document.querySelectorAll(".tag-dir"));
    const emptyEl = document.getElementById("tags-empty");
    const expandAllBtn = document.getElementById("tags-expand-all");
    const collapseAllBtn = document.getElementById("tags-collapse-all");

    function updateLastVisible() {
        const visibleDirs = dirs.filter((d) => !d.hidden);
        dirs.forEach((d) => d.classList.remove("is-last-visible"));
        if (visibleDirs.length) {
            visibleDirs[visibleDirs.length - 1].classList.add("is-last-visible");
        }

        dirs.forEach((d) => {
            const files = Array.from(d.querySelectorAll(".tag-file"));
            files.forEach((f) => f.classList.remove("is-last-visible"));
            const visFiles = files.filter((f) => !f.hidden);
            if (visFiles.length) {
                visFiles[visFiles.length - 1].classList.add("is-last-visible");
            }
        });
    }

    function setDirOpen(dir, open) {
        const clipEl = dir.querySelector(".tag-files-clip");
        const toggleBtn = dir.querySelector(".tag-dir-toggle");
        if (!toggleBtn) return;
        dir.classList.toggle("is-open", open);
        if (clipEl) clipEl.setAttribute("aria-hidden", String(!open));
        toggleBtn.textContent = open ? "[-]" : "[+]";
        toggleBtn.setAttribute("aria-expanded", String(open));
    }

    dirs.forEach((dir) => {
        const toggleBtn = dir.querySelector(".tag-dir-toggle");
        const labelEl = dir.querySelector(".tag-dir-label");
        const onToggle = (e) => {
            if (e.target.closest("a.anchor")) return;
            setDirOpen(dir, !dir.classList.contains("is-open"));
        };
        if (toggleBtn) toggleBtn.addEventListener("click", onToggle);
        if (labelEl) labelEl.addEventListener("click", onToggle);
    });

    if (expandAllBtn) {
        expandAllBtn.addEventListener("click", () => {
            dirs.forEach((d) => setDirOpen(d, true));
        });
    }

    if (collapseAllBtn) {
        collapseAllBtn.addEventListener("click", () => {
            dirs.forEach((d) => setDirOpen(d, false));
        });
    }

    function highlightTargetFromHash() {
        const hash = window.location.hash.replace(/^#/, "");
        dirs.forEach((d) => d.classList.remove("is-targeted"));
        if (!hash) return;
        const heading = document.getElementById(decodeURIComponent(hash));
        const dir = heading && heading.closest(".tag-dir");
        if (dir) {
            setDirOpen(dir, true);
            dir.classList.add("is-targeted");
        }
    }

    if (searchInput) {
        searchInput.addEventListener("input", () => {
            const q = searchInput.value.trim().toLowerCase();
            let visibleDirs = 0;

            dirs.forEach((dir) => {
                const tagName = (dir.dataset.tag || "").toLowerCase();
                const tagMatch = !q || tagName.includes(q);
                const files = dir.querySelectorAll(".tag-file");
                let visibleFiles = 0;

                files.forEach((file) => {
                    const text = (file.textContent || "").toLowerCase();
                    const showFile = tagMatch || text.includes(q);
                    file.hidden = !showFile;
                    if (showFile) visibleFiles++;
                });

                const showDir = visibleFiles > 0;
                dir.hidden = !showDir;
                if (showDir) {
                    visibleDirs++;
                    if (q) setDirOpen(dir, true);
                }
            });

            updateLastVisible();
            if (emptyEl) emptyEl.hidden = visibleDirs > 0;
        });
    }

    updateLastVisible();
    window.addEventListener("hashchange", highlightTargetFromHash, activeSignal ? { signal: activeSignal } : undefined);
    highlightTargetFromHash();
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.tagsFilter = initTagsFilter;
    initTagsFilter(window.bsodCurrentSignal);
})();
