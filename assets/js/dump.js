(function () {
    if (!window.location.hash) {
        const dl = document.getElementById("dump-log");
        if (dl) dl.classList.add("is-pending");
    }
})();

(function () {
    let activeDumpCleanup = null;

    function initDump(signal) {
    if (typeof activeDumpCleanup === "function") {
        activeDumpCleanup();
        activeDumpCleanup = null;
    }
    const activeSignal = signal || window.bsodCurrentSignal;
    const dumpLog = document.getElementById("dump-log");
    const dumpWait = document.getElementById("dump-wait");
    const dumpLead = document.getElementById("dump-lead");
    if (!dumpLog) return;

    const termCmd = document.getElementById("term-cmd");
    const termBar = document.getElementById("term-path-bar");
    const termToggle = document.getElementById("term-path-toggle");
    const rootEl = document.documentElement;
    const cmd = dumpLog.dataset.cmd || "./now.sh --timeline";

    const blocks = Array.from(dumpLog.children).filter(
        (el) => el.id !== "dump-wait" && el.tagName !== "HR"
    );

    let activeTyping = null;
    let openDelayTimer = null;
    let streamTimers = [];
    let tempUnfolded = false;

    if (termToggle) {
        termToggle.addEventListener("click", () => {
            tempUnfolded = false;
        }, activeSignal ? { signal: activeSignal } : undefined);
    }

    function clearTimers() {
        if (openDelayTimer !== null) {
            clearTimeout(openDelayTimer);
            openDelayTimer = null;
        }
        streamTimers.forEach((id) => clearTimeout(id));
        streamTimers = [];
    }

    function openTerminalForCommand() {
        const wasFolded = rootEl.getAttribute("data-path-folded") === "true";
        if (wasFolded) {
            rootEl.removeAttribute("data-path-folded");
            if (termToggle) {
                termToggle.setAttribute("aria-expanded", "true");
                termToggle.setAttribute("title", "Fold terminal path");
            }
        }
        return wasFolded;
    }

    function populateDump(immediate) {
        clearTimers();
        dumpLog.classList.remove("is-pending");
        if (dumpWait) dumpWait.hidden = true;
        if (dumpLead) dumpLead.textContent = "there you go";

        if (immediate) {
            dumpLog.classList.remove("is-streaming");
            blocks.forEach((el) => el.classList.add("is-shown"));
            if (window.location.hash) {
                const target = document.getElementById(window.location.hash.slice(1));
                if (target) target.scrollIntoView();
            }
            return;
        }

        dumpLog.classList.add("is-streaming");
        blocks.forEach((el, idx) => {
            const id = setTimeout(() => {
                el.classList.add("is-shown");
            }, idx * 28);
            streamTimers.push(id);
        });
    }

    // If user jumps via TOC while typing/streaming, finish immediately so target is visible
    document.querySelectorAll('.toc a[href^="#"]').forEach((link) => {
        link.addEventListener("click", () => {
            if (activeTyping && typeof activeTyping.cancel === "function") {
                activeTyping.cancel();
                activeTyping = null;
            }
            if (termCmd) termCmd.textContent = cmd;
            if (termBar) termBar.classList.remove("is-typing");
            populateDump(true);
        }, activeSignal ? { signal: activeSignal } : undefined);
    });

    const wasFolded = openTerminalForCommand();
    tempUnfolded = wasFolded;

    if (window.location.hash) {
        if (termCmd) termCmd.textContent = cmd;
        populateDump(true);
        return;
    }

    dumpLog.classList.add("is-pending");

    const startTyping = () => {
        openDelayTimer = null;
        if (termCmd && typeof window.humanType === "function") {
            activeTyping = window.humanType(termCmd, cmd, {
                wpm: 128,
                initialDelay: 180,
                onStart: () => {
                    if (termBar) termBar.classList.add("is-typing");
                },
                onDone: () => {
                    activeTyping = null;
                    if (termBar) termBar.classList.remove("is-typing");
                    const id = setTimeout(() => populateDump(false), 90);
                    streamTimers.push(id);
                },
            });
        } else {
            if (termCmd) termCmd.textContent = cmd;
            populateDump(false);
        }
    };

    function cleanupDump() {
        clearTimers();
        if (activeTyping && typeof activeTyping.cancel === "function") {
            activeTyping.cancel();
            activeTyping = null;
        }
        if (termBar) termBar.classList.remove("is-typing");
        if (termCmd) termCmd.textContent = "";
        if (tempUnfolded) {
            tempUnfolded = false;
            if (localStorage.getItem("bsod-path-folded") === "1") {
                rootEl.setAttribute("data-path-folded", "true");
                if (termToggle) {
                    termToggle.setAttribute("aria-expanded", "false");
                    termToggle.setAttribute("title", "Unfold terminal path");
                }
            }
        }
    }
    activeDumpCleanup = cleanupDump;

    if (activeSignal) {
        activeSignal.addEventListener("abort", cleanupDump, { once: true });
    }

    if (wasFolded) {
        openDelayTimer = setTimeout(startTyping, 220);
    } else {
        startTyping();
    }
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.dump = initDump;
    window.bsodHooks.dumpCleanup = () => {
        if (typeof activeDumpCleanup === "function") {
            activeDumpCleanup();
            activeDumpCleanup = null;
        }
    };
    initDump(window.bsodCurrentSignal);
})();