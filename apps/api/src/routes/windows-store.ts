import { Hono } from "hono";
import { endGuideAccess } from "../lib/guide-access.js";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../types.js";
import { requireAuth } from "../middleware/auth.js";
import { getEntitlements } from "../lib/entitlements.js";
import { claimWindowsPurchase } from "../lib/windows-purchases.js";
import { publisherId, storeToken, windowsConfig } from "../lib/windows-store.js";

const app = new Hono<AppEnv>();
app.use("*", requireAuth, bodyLimit({ maxSize: 20000 }));
app.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

const salesEnabled = () => process.env.MS_STORE_SALES_ENABLED === "true" && !!windowsConfig();
app.get("/status", c => c.json({ enabled: salesEnabled() }));

app.post("/ticket", async c => {
  const userId = c.get("userId");
  const config = windowsConfig();
  const input = await c.req.json().catch(() => null);
  if (!config) return c.json({ error: "Store unavailable" }, 503);
  if (input?.userId !== userId || !["buy", "restore"].includes(input.action)) {
    return c.json({ error: "Invalid store request" }, 400);
  }
  if (input.action === "buy" && (!salesEnabled() || (await getEntitlements(userId)).pro)) {
    return c.json({ error: "Purchase unavailable" }, 409);
  }
  try {
    await endGuideAccess(userId);
    const serviceTicket = await storeToken(config, "create");
    return c.json({ serviceTicket, publisherUserId: publisherId(userId) });
  } catch {
    return c.json({ error: "Microsoft Store unavailable" }, 503);
  }
});

app.post("/verify", async c => {
  const config = windowsConfig();
  if (!config) return c.json({ error: "Store unavailable" }, 503);
  const input = await c.req.json().catch(() => null);
  if (!input || typeof input.key !== "string" || input.key.length > 16384) {
    return c.json({ error: "Store verification required" }, 400);
  }
  try {
    await endGuideAccess(c.get("userId"));
    const verified = await claimWindowsPurchase(config, c.get("userId"), input.key);
    if (!verified) return c.json({ error: "No matching purchase for this account" }, 409);
    return c.json({ verified: true });
  } catch {
    return c.json({ error: "Unable to verify Microsoft Store purchase" }, 503);
  }
});

export default app;
