(function () {
    function initCommandUi(signal) {
        const activeSignal = signal || window.bsodCurrentSignal;
        document.querySelectorAll(".c-copy-btn").forEach((btn) => {
        let resetTimer = null;
        if (activeSignal) {
            activeSignal.addEventListener("abort", () => {
                if (resetTimer !== null) {
                    clearTimeout(resetTimer);
                    resetTimer = null;
                }
            }, { once: true });
        }
        btn.addEventListener("click", () => {
            const sig = btn.closest(".c-signature");
            const textEl = sig ? sig.querySelector(".c-sig-text") : null;
            if (!textEl) return;

            const base = textEl.querySelector(".c-base");
            const reqs = Array.from(textEl.querySelectorAll(".c-req-arg")).map(
                (el) => `<${el.textContent.trim()}>`
            );
            const ops = Array.from(textEl.querySelectorAll(".c-op-arg")).map(
                (el) => `[${el.textContent.trim()}]`
            );
            const cmdText = [base ? base.textContent.trim() : "", ...reqs, ...ops]
                .filter(Boolean)
                .join(" ");

            const markCopied = () => {
                btn.textContent = "[copied!]";
                btn.classList.add("is-copied");
                if (resetTimer !== null) clearTimeout(resetTimer);
                resetTimer = setTimeout(() => {
                    btn.textContent = "[copy]";
                    btn.classList.remove("is-copied");
                    resetTimer = null;
                }, 1400);
            };

            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(cmdText).then(markCopied).catch(() => {});
            } else {
                const ta = document.createElement("textarea");
                ta.value = cmdText;
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                try {
                    document.execCommand("copy");
                    markCopied();
                } catch {}
                document.body.removeChild(ta);
            }
        });
    });

    document.querySelectorAll(".c-subs-toggle").forEach((btn) => {
        btn.addEventListener("click", () => {
            const subs = btn.closest(".c-subs");
            const list = subs ? subs.querySelector(".c-subs-list") : null;
            if (!list) return;
            const willHide = !list.hidden;
            list.hidden = willHide;
            btn.setAttribute("aria-expanded", String(!willHide));
            btn.textContent = willHide ? "[+]" : "[-]";
        });
    });
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.commandUi = initCommandUi;
    initCommandUi(window.bsodCurrentSignal);
})();
