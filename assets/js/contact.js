(function () {
    const WORKER_CONTACT_URL = "https://api.bsod2528.site/contact";
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function initContact(signal) {
        const form = document.getElementById("contact-form");
        if (!form) return;

        const nameEl = document.getElementById("contact-name");
        const emailEl = document.getElementById("contact-email");
        const subjectEl = document.getElementById("contact-subject");
        const messageEl = document.getElementById("contact-message");
        const hpEl = document.getElementById("contact-website");
        const counterEl = document.getElementById("contact-counter");
        const submitEl = document.getElementById("contact-submit");
        const statusEl = document.getElementById("contact-status");

        const opt = signal ? { signal } : undefined;
        let sending = false;

        function setStatus(text, kind) {
            if (!statusEl) return;
            statusEl.textContent = text || "";
            statusEl.classList.remove("is-ok", "is-err");
            if (kind === "ok") statusEl.classList.add("is-ok");
            if (kind === "err") statusEl.classList.add("is-err");
        }

        function updateCounter() {
            if (!messageEl || !counterEl) return;
            const len = messageEl.value.length;
            counterEl.textContent = `${len} / 3000`;
            counterEl.classList.toggle("is-near", len >= 2700);
        }

        function setDisabled(disabled) {
            [nameEl, emailEl, subjectEl, messageEl, submitEl].forEach((el) => {
                if (el) el.disabled = disabled;
            });
            if (submitEl) {
                submitEl.textContent = disabled ? "sending..." : "send message";
            }
        }

        if (messageEl) {
            updateCounter();
            messageEl.addEventListener("input", updateCounter, opt);
        }

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (sending) return;

            const name = nameEl ? nameEl.value.trim() : "";
            const email = emailEl ? emailEl.value.trim() : "";
            const subject = subjectEl ? subjectEl.value.trim() : "";
            const message = messageEl ? messageEl.value.trim() : "";
            const website = hpEl ? hpEl.value.trim() : "";

            if (name.length < 1) {
                setStatus("please enter your name.", "err");
                if (nameEl) nameEl.focus();
                return;
            }
            if (!EMAIL_RE.test(email)) {
                setStatus("please enter a valid email address.", "err");
                if (emailEl) emailEl.focus();
                return;
            }
            if (message.length < 5) {
                setStatus("message must be at least 5 characters.", "err");
                if (messageEl) messageEl.focus();
                return;
            }

            sending = true;
            setDisabled(true);
            setStatus("relaying via cloudflare worker...", "");

            try {
                const reqSignal = AbortSignal.timeout ? AbortSignal.timeout(25000) : undefined;
                const res = await fetch(WORKER_CONTACT_URL, {
                    method: "POST",
                    mode: "cors",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name, email, subject, message, website }),
                    signal: reqSignal
                });

                let data = null;
                try {
                    data = await res.json();
                } catch (_) {}

                if (!res.ok) {
                    const errMsg = (data && data.error) ? data.error : `failed (HTTP ${res.status})`;
                    throw new Error(errMsg);
                }

                form.reset();
                updateCounter();
                setStatus(`sent! i'll reply to ${email} soon.`, "ok");
            } catch (err) {
                const msg = err && err.name === "TimeoutError"
                    ? "request timed out. please try again."
                    : ((err && err.message) || "could not send message right now.");
                setStatus(msg.toLowerCase(), "err");
            } finally {
                sending = false;
                setDisabled(false);
            }
        }, opt);
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.contact = initContact;
    initContact();
})();
