import {
    ALLOWED_ORIGINS,
    EMAIL_RE,
    corsHeaders,
    normalizeClientIp,
    readLimitedBody,
    escapeHtml,
    hmacHex,
    withTimeout
} from "./utils.mjs";

function buildContactEmail({ messageId, cleanOrigin, name, email, subject, message }) {
    const emailSubject = `[bsod2528] ${subject} — ${name}`;
    const textBody = [
        subject,
        `From: ${name} <${email}>`,
        "",
        message,
        "",
        "--",
        `#${messageId} · ${cleanOrigin}`
    ].join("\n");

    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safeSubjectHtml = escapeHtml(subject);
    const safeMessage = escapeHtml(message);
    const safeOrigin = escapeHtml(cleanOrigin);

    const htmlBody = `
        <div style="max-width: 560px; margin: 0 auto; padding: 22px 22px 18px; background-color: #201530; color: #d8e1ff; border: 1px solid #3c2b56; border-top: 2px solid #9a63ff; font-family: 'Noto Sans Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; line-height: 1.65;">
            <div style="font-size: 11px; color: #afffeb; letter-spacing: 0.04em; margin-bottom: 10px;">
                ${safeOrigin} <span style="color: #6b5a8a;">&middot;</span> #${messageId}
            </div>
            <div style="margin: 0 0 6px; font-size: 16px; font-weight: 700; color: #ffffff; line-height: 1.35;">${safeSubjectHtml}</div>
            <div style="margin: 0 0 18px; padding-bottom: 14px; border-bottom: 1px dashed #3c2b56; font-size: 12px; color: #b8c2e8;">
                <span style="color: #ff869a;">from</span> <strong style="color: #ffffff; font-weight: 600;">${safeName}</strong> &lt;<a href="mailto:${safeEmail}" style="color: #9a63ff; text-decoration: none;">${safeEmail}</a>&gt;
            </div>
            <div style="padding: 2px 0 2px 14px; border-left: 2px solid #afffeb; font-size: 13.5px; color: #d8e1ff; white-space: pre-wrap;">${safeMessage}</div>
            <div style="margin-top: 20px; padding-top: 12px; border-top: 1px dashed #3c2b56; font-size: 11px; color: #8c96bf;">
                reply directly to respond to ${safeName}
            </div>
        </div>
    `.trim();

    return { emailSubject, textBody, htmlBody };
}

export async function handleContactRequest(request, env, ctx, stub) {
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin);

    if (!ALLOWED_ORIGINS.has(origin)) {
        return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
    }

    let bodyRead;
    try {
        bodyRead = await readLimitedBody(request, 16384);
    } catch (_) {
        return Response.json({ error: "Invalid request body" }, { status: 400, headers });
    }
    if (bodyRead.tooLarge) {
        return Response.json({ error: "Payload too large" }, { status: 413, headers });
    }
    if (bodyRead.empty) {
        return Response.json({ error: "Payload is empty" }, { status: 400, headers });
    }

    let body;
    try {
        body = JSON.parse(bodyRead.text);
    } catch (_) {
        return Response.json({ error: "Malformed JSON" }, { status: 400, headers });
    }

    const website = typeof body.website === "string" ? body.website.trim() : "";
    if (website) {
        return Response.json({ ok: true, id: "accepted" }, { headers });
    }

    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const subject = typeof body.subject === "string" ? body.subject.trim().replace(/\s+/g, " ") : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (name.length < 1 || name.length > 100) {
        return Response.json({ error: "Please enter your name (1-100 chars)." }, { status: 400, headers });
    }
    if (!EMAIL_RE.test(email) || email.length > 160) {
        return Response.json({ error: "Please enter a valid email address." }, { status: 400, headers });
    }
    if (subject.length > 140) {
        return Response.json({ error: "Subject must be 140 characters or fewer." }, { status: 400, headers });
    }
    if (message.length < 5 || message.length > 3000) {
        return Response.json({ error: "Message must be between 5 and 3000 characters." }, { status: 400, headers });
    }

    const toEmail = env.CONTACT_EMAIL;
    const hasNativeEmail = Boolean(env.EMAIL && typeof env.EMAIL.send === "function");
    const apiKey = env.RESEND_API_KEY;
    const contactHashSecret = env.CONTACT_HASH_SECRET;

    if (!toEmail || (!hasNativeEmail && !apiKey)) {
        return Response.json(
            { error: "Email relay is not configured on the Worker yet." },
            { status: 503, headers }
        );
    }
    if (!contactHashSecret) {
        return Response.json(
            { error: "Contact hashing secret is not configured on the Worker yet." },
            { status: 503, headers }
        );
    }

    const clientIp = normalizeClientIp(request.headers.get("CF-Connecting-IP"));
    if (clientIp === "unknown") {
        return Response.json(
            { error: "Unable to determine client address." },
            { status: 400, headers }
        );
    }
    const ipHash = await hmacHex(contactHashSecret, `contact:${clientIp}`);
    const safeSubject = subject || "New message via website";

    const recordData = await stub.recordContact({
        ipHash,
        name,
        email,
        subject: safeSubject,
        message
    });
    if (recordData.rateLimited) {
        return Response.json(
            { error: recordData.error || "Too many messages sent recently. Please wait a few minutes and try again." },
            { status: 429, headers }
        );
    }

    const messageId = recordData.id ?? 0;

    const cleanOrigin = origin.replace(/^https?:\/\//, "") || "website";
    const { emailSubject, textBody, htmlBody } = buildContactEmail({
        messageId,
        cleanOrigin,
        name,
        email,
        subject: safeSubject,
        message
    });

    if (hasNativeEmail) {
        const rawFrom = (env.CONTACT_FROM || "contact@bsod2528.site").trim();
        const addrMatch = rawFrom.match(/<([^>]+)>/);
        const fromEmail = addrMatch ? addrMatch[1].trim() : rawFrom;
        try {
            await withTimeout(
                () => env.EMAIL.send({
                    to: toEmail,
                    from: { email: fromEmail, name: "bsod2528 Contact" },
                    replyTo: email,
                    subject: emailSubject,
                    text: textBody,
                    html: htmlBody
                }),
                20000,
                "Native email relay",
                request.signal
            );
        } catch (err) {
            const detail = err && err.message ? err.message : "unknown error";
            console.error("Native EMAIL.send failed:", detail);
            return Response.json(
                { error: `We could not deliver your message right now. Please try again later (reference #${messageId}).` },
                { status: 502, headers }
            );
        }
    } else {
        const fromAddr = env.CONTACT_FROM || "bsod2528 Contact <onboarding@resend.dev>";
        let resendRes;
        try {
            resendRes = await withTimeout(
                (signal) => fetch("https://api.resend.com/emails", {
                    method: "POST",
                    headers: {
                        "Authorization": `Bearer ${apiKey}`,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        from: fromAddr,
                        to: [toEmail],
                        reply_to: email,
                        subject: emailSubject,
                        text: textBody,
                        html: htmlBody
                    }),
                    signal
                }),
                10000,
                "Resend relay",
                request.signal
            );
        } catch (err) {
            console.error("Resend relay failed:", err && err.message ? err.message : "unknown error");
            return Response.json(
                { error: `We could not deliver your message right now. Please try again later (reference #${messageId}).` },
                { status: 502, headers }
            );
        }

        if (!resendRes.ok) {
            console.error("Resend relay rejected request with HTTP", resendRes.status);
            return Response.json(
                { error: `We could not deliver your message right now. Please try again later (reference #${messageId}).` },
                { status: 502, headers }
            );
        }
    }

    ctx.waitUntil(stub.markContactDelivered(messageId));

    return Response.json({ ok: true, id: messageId }, { headers });
}
