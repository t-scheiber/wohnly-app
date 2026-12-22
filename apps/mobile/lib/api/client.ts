import Constants from "expo-constants";
import { Platform } from "react-native";
import { authClient } from "../auth/client";
import { isTauri, getTauriSessionToken } from "../auth/tauri";
import i18n from "@/i18n";

const API_BASE = Constants.expoConfig?.extra?.apiUrl ?? "https://api.wohnly.app";

/** Regular web (not Tauri, not native) uses browser cookies */
const isRegularWeb = () => Platform.OS === "web" && !isTauri();

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    /** Wrong approval codes: how many tries are left. */
    public triesLeft?: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Send an authenticated request and throw ApiError on failure.
 * - Regular web: uses browser cookies via credentials: "include"
 * - Tauri desktop: sends the session token through Better Auth's bearer bridge
 * - Native (iOS/Android): sends cookies from expo client plugin
 */
async function authorizedFetch(
  path: string,
  options?: RequestInit
): Promise<Response> {
  let headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...options?.headers as Record<string, string>,
  };
  let credentials: RequestCredentials;

  if (isRegularWeb()) {
    // Regular web: let the browser handle cookies natively
    credentials = "include";
  } else if (isTauri()) {
    // Tauri: browser forbids Cookie, so use Better Auth's bearer plugin.
    const token = getTauriSessionToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    credentials = "omit";
  } else {
    // Native: expo client plugin manages cookies manually
    const cookies = await authClient.getCookie();
    if (cookies) headers["Cookie"] = cookies;
    credentials = "omit";
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials,
  }).catch((err: unknown) => {
    // Forms show this message as it is, so a change made without a connection
    // must not surface the runtime's own English text ("Failed to fetch").
    const isWrite = !!options?.method && options.method !== "GET";
    if (!isWrite || (err as Error)?.name === "AbortError") throw err;
    throw new Error(i18n.t("common.saveFailed"), { cause: err });
  });

  if (res.status === 401) {
    throw new ApiError(401, "Session expired");
  }

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: "Request failed" }));
    throw new ApiError(res.status, error.error || "Request failed", error.code, error.triesLeft);
  }

  return res;
}

/**
 * Authenticated API client for all Wohnly API calls that return JSON.
 */
export async function api<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const res = await authorizedFetch(path, options);
  return res.json();
}

/**
 * Authenticated request for endpoints that return plain text, such as the
 * CSV expense export. Same auth and error handling as `api`.
 */
export async function apiText(
  path: string,
  options?: RequestInit
): Promise<string> {
  const res = await authorizedFetch(path, options);
  return res.text();
}

/**
 * Shorthand for POST requests with JSON body
 */
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * Shorthand for PATCH requests with JSON body
 */
export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

/**
 * Shorthand for DELETE requests
 */
export async function apiDelete<T>(path: string): Promise<T> {
  return api<T>(path, { method: "DELETE" });
}
