import { corsHeaders } from "./utils.mjs";
import { handleContactRequest } from "./contact.mjs";
import { handleMediaUnlock, handleMediaServe } from "./media.mjs";
export { HitCounter } from "./hit_counter.mjs";

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (request.method === "OPTIONS") {
            return new Response(null, {
                status: 204,
                headers: corsHeaders(request.headers.get("Origin") || "")
            });
        }
        if ((request.method === "GET" || request.method === "HEAD") && url.pathname.startsWith("/media/")) {
            return handleMediaServe(request, env, ctx, url);
        }
        const id = env.COUNTER.idFromName("global");
        const stub = env.COUNTER.get(id);
        if (request.method === "POST" && url.pathname === "/media/unlock") {
            return handleMediaUnlock(request, env, stub);
        }
        if (request.method === "POST" && url.pathname === "/contact") {
            return handleContactRequest(request, env, ctx, stub);
        }
        return stub.fetch(request);
    }
};
