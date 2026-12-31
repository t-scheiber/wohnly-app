import { betterAuth } from "better-auth";
import { addOAuthServerContext, createAuthMiddleware, getOAuthState } from "better-auth/api";
import { closeGuides, endGuideAccess } from "./lib/guide-access.js";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { bearer } from "better-auth/plugins/bearer";
import { expo } from "@better-auth/expo";
import { prisma } from "./lib/prisma.js";
import { createAppleClientSecretProvider } from "./lib/apple-client-secret.js";

const getAppleClientSecret = createAppleClientSecretProvider();

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3001",
  secret: process.env.BETTER_AUTH_SECRET ?? "dev-secret-change-in-production-32chars",

  // Only a new browser signup can establish web-only history. Authenticated
  // clients cannot opt themselves in through profile updates or OAuth data.
  hooks: {
    before: createAuthMiddleware(async ctx => {
      if (ctx.path !== "/sign-in/social") return;
      // Changing accounts can replace a cookie without deleting the former
      // session. Invalidate open guides before starting the switch.
      const previous = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
      if (previous) {
        const current = await ctx.context.internalAdapter.findSession(previous);
        if (current) closeGuides(current.session.userId);
      }
      if (!ctx.body?.idToken &&
          ctx.body?.callbackURL === "https://wohnly.app" &&
          ctx.headers?.get("sec-fetch-site") === "same-site" &&
          ["https://wohnly.app", "https://www.wohnly.app"].includes(ctx.headers.get("origin") ?? "")) {
        await addOAuthServerContext({ webSignup: true });
      }
    }),
  },
  databaseHooks: {
    user: { create: { before: async user => ({
      data: { ...user, guideWebOnly: (await getOAuthState())?.serverContext?.webSignup === true },
    }) } },
    session: {
      create: { before: async session => {
        if ((await getOAuthState())?.serverContext?.webSignup !== true) {
          await endGuideAccess(session.userId);
        }
      } },
      delete: { after: async session => { closeGuides(session.userId); } },
    },
  },

  emailAndPassword: {
    enabled: false,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 90,
    updateAge: 60 * 60 * 24,
  },

  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    },
    apple: {
      clientId: process.env.APPLE_CLIENT_ID!,
      get clientSecret() {
        return getAppleClientSecret();
      },
      appBundleIdentifier: "app.wohnly",
    },
  },

  // After OAuth callback, redirect back to the web app (not the API root)
  socialCallbackURL: process.env.APP_URL ?? "https://wohnly.app",

  plugins: [
    expo(), // Enables Expo/RN support (deep link redirects, token handling)
    // Desktop webviews cannot set the Cookie header themselves. Accept the
    // Better Auth session token through the official Authorization: Bearer
    // bridge instead of rewriting Hono's raw request object.
    bearer(),
  ],

  trustedOrigins: [
    "wohnly://",
    "https://wohnly.app",
    "https://www.wohnly.app",
    "https://api.wohnly.app",
    // Sign in with Apple posts the OAuth callback from appleid.apple.com.
    "https://appleid.apple.com",
    "http://localhost:8081",
    "http://localhost:19006",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
  ],

  user: {
    additionalFields: {
      guideWebOnly: { type: "boolean", input: false, returned: false, required: false },
      lang: {
        type: "string",
        required: false,
        defaultValue: "en",
      },
    },
  },
});

export type Auth = typeof auth;
