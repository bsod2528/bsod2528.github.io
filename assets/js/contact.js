(function () {
    const WORKER_CONTACT_URL = "https://api.bsod2528.site/contact";
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function initContact(signal) {
        const activeSignal = signal || window.bsodCurrentSignal;
        const card = document.getElementById("contact-card");
        const form = document.getElementById("contact-form");
        if (!form) return;

        const nameEl = document.getElementById("contact-name");
        const emailEl = document.getElementById("contact-email");
        const subjectEl = document.getElementById("contact-subject");
        const messageEl = document.getElementById("contact-message");
        const hpEl = document.getElementById("contact-website");
        const counterEl = document.getElementById("contact-counter");
        const submitEl = document.getElementById("contact-submit");
        const submitLabelEl = submitEl ? submitEl.querySelector(".contact-submit-label") : null;
        const statusEl = document.getElementById("contact-status");
        const statusTitleEl = statusEl ? statusEl.querySelector(".contact-status-title") : null;
        const statusSubEl = statusEl ? statusEl.querySelector(".contact-status-sub") : null;

        const opt = activeSignal ? { signal: activeSignal } : undefined;
        let sending = false;

        function setStatus(title, sub, kind) {
            if (!statusEl) return;
            const hasContent = Boolean(title || sub);
            statusEl.hidden = !hasContent;
            statusEl.classList.remove("is-sending", "is-ok", "is-err");
            if (card) {
                if (kind) card.setAttribute("data-state", kind);
                else card.removeAttribute("data-state");
            }
            if (!hasContent) return;
            if (kind === "sending") statusEl.classList.add("is-sending");
            if (kind === "ok") statusEl.classList.add("is-ok");
            if (kind === "err") statusEl.classList.add("is-err");
            if (statusTitleEl) statusTitleEl.textContent = title || "";
            if (statusSubEl) {
                statusSubEl.textContent = sub || "";
                statusSubEl.hidden = !sub;
            }
            // Re-trigger subtle entrance animation when state switches
            statusEl.classList.remove("is-animating");
            void statusEl.offsetWidth;
            statusEl.classList.add("is-animating");
        }

        function setButtonState(mode) {
            if (!submitEl) return;
            submitEl.classList.remove("is-sending", "is-sent");
            if (mode === "sending") {
                submitEl.classList.add("is-sending");
                if (submitLabelEl) submitLabelEl.textContent = "sending mail...";
                else submitEl.textContent = "sending mail...";
            } else if (mode === "sent") {
                submitEl.classList.add("is-sent");
                if (submitLabelEl) submitLabelEl.textContent = "mail sent";
                else submitEl.textContent = "mail sent";
            } else {
                if (submitLabelEl) submitLabelEl.textContent = "send message";
                else submitEl.textContent = "send message";
            }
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
            setButtonState(disabled ? "sending" : "idle");
        }

        if (messageEl) {
            updateCounter();
            messageEl.addEventListener("input", updateCounter, opt);
        }

        form.addEventListener("input", () => {
            if (sending) return;
            if (submitEl && submitEl.classList.contains("is-sent")) {
                setButtonState("idle");
            }
        }, opt);

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (sending) return;

            const name = nameEl ? nameEl.value.trim() : "";
            const email = emailEl ? emailEl.value.trim() : "";
            const subject = subjectEl ? subjectEl.value.trim() : "";
            const message = messageEl ? messageEl.value.trim() : "";
            const website = hpEl ? hpEl.value.trim() : "";

            if (name.length < 1) {
                setStatus("missing name", "please enter your name before sending.", "err");
                if (nameEl) nameEl.focus();
                return;
            }
            if (!EMAIL_RE.test(email)) {
                setStatus("invalid email", "please enter a valid email address.", "err");
                if (emailEl) emailEl.focus();
                return;
            }
            if (message.length < 5) {
                setStatus("message too short", "message must be at least 5 characters.", "err");
                if (messageEl) messageEl.focus();
                return;
            }

            sending = true;
            setDisabled(true);
            setStatus("sending mail...", "relaying message straight to my inbox", "sending");

            let sentOk = false;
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

                sentOk = true;
                form.reset();
                updateCounter();
                const refId = data && data.id ? ` (ref #${data.id})` : "";
                setStatus("sent mail!", `delivered to inbox${refId} — i'll reply to ${email} soon.`, "ok");
            } catch (err) {
                const msg = err && err.name === "TimeoutError"
                    ? "request timed out. please try again."
                    : ((err && err.message) || "could not send message right now.");
                setStatus("delivery failed", msg.toLowerCase(), "err");
            } finally {
                sending = false;
                setDisabled(false);
                if (sentOk) setButtonState("sent");
            }
        }, opt);
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.contact = initContact;
    initContact(window.bsodCurrentSignal);
})();
