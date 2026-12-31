import { Hono } from "hono";
import { getSignedCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import { eventListener } from "../lib/events/listener.js";
import { watchGuides } from "../lib/guide-access.js";
import { auth } from "../auth.js";
import { prisma } from "../lib/prisma.js";

const app = new Hono();
// An opaque, per-connection handle binds refreshes to the session that is
// actually receiving revocations. Losing the connection invalidates it.
const streams = new Map<string, string>();

// This path must never refresh sessions, renew receipts, contact providers or
// return account details. No subscription row is NOT an affirmative free check.
app.get("/", async (c) => {
  c.header("Cache-Control", "private, no-store");
  c.header("Vary", "Origin, Cookie, Accept, X-Guide-Stream");
  const deny = () => c.json({ eligible: false });
  const origin = c.req.header("origin");
  if ((origin !== "https://wohnly.app" && origin !== "https://www.wohnly.app") ||
      c.req.header("sec-fetch-site") !== "same-site" || c.req.header("authorization") ||
      c.req.header("x-session-token") || !c.req.header("cookie")) return deny();
  try {
    const { authCookies, secret } = await auth.$context;
    const name = authCookies.sessionToken.name;
    const tokens = c.req.header("cookie")!.split(";").filter(v => v.trim().startsWith(name + "="));
    if (tokens.length !== 1) return deny();
    const token = await getSignedCookie(c, secret, name);
    if (!token) return deny();

    const verify = () => prisma.session.findFirst({
      where: {
        token, expiresAt: { gt: new Date(Date.now() + 15_000) },
        user: {
          guideWebOnly: true, emailVerified: true, subscription: null,
          storePurchases: { none: {} },
          stripePurchases: { none: {} },
          windowsPurchases: { none: {} },
        },
      },
      select: { userId: true, id: true },
    });
    const start = Date.now();
    const session = await verify();
    if (!session || Date.now() - start >= 3000 || !eventListener.connected) return deny();
    if (c.req.header("accept") !== "text/event-stream") {
      const handle = c.req.header("x-guide-stream");
      return c.json({ eligible: !!handle && streams.get(handle) === session.id });
    }

    // Register before the second read so a purchase between the two cannot
    // be missed. Never send the account or session ID to a public page.
    const response = streamSSE(c, async stream => {
      const handle = crypto.randomUUID();
      let closed = false;
      let finish!: () => void;
      const done = new Promise<void>(resolve => { finish = resolve; });
      const close = () => {
        if (closed) return;
        closed = true;
        streams.delete(handle);
        finish();
      };
      const unsubscribe = watchGuides(session.userId, close);
      stream.onAbort(close);
      const timeout = setTimeout(close, 15 * 60_000);
      const heartbeat = setInterval(() => {
        if (!closed) void stream.write(": keep-alive\n\n").catch(close);
      }, 20_000);
      try {
        const current = await verify();
        if (!closed && current?.id === session.id && current.userId === session.userId &&
            eventListener.connected && Date.now() - start < 3000) {
          streams.set(handle, session.id);
          await stream.writeSSE({ data: "true", id: handle });
          await done;
        }
        if (!stream.aborted) await stream.writeSSE({ data: "false" });
      } finally {
        close();
        clearTimeout(timeout);
        clearInterval(heartbeat);
        unsubscribe();
      }
    });
    response.headers.set("X-Accel-Buffering", "no");
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return deny();
  }
});

export default app;
