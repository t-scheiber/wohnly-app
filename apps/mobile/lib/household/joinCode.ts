/**
 * Pulls a household invite code out of whatever the user or the OS hands us:
 * a bare code, a wohnly.app/join?code=X link, a wohnly://join?code=X link,
 * or the whole share message ("... Use code: X\n\nhttps://...").
 *
 * Pure on purpose (no react-native imports) so node:test can cover it.
 */

const CODE_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;
// Prisma cuid() codes are always lowercase. Autocapitalize and some share
// targets uppercase the first letter, so cuid-shaped input is lowercased.
const CUID_PATTERN = /^c[a-z0-9]{20,40}$/i;

function normalise(raw: string): string | null {
  const trimmed = raw
    .trim()
    // Strip quotes and trailing punctuation picked up from chat messages.
    .replace(/^["'`<([]+/, "")
    .replace(/["'`>)\].,;:!?]+$/, "");
  if (!CODE_PATTERN.test(trimmed)) return null;
  return CUID_PATTERN.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function extractJoinCode(
  input: string | string[] | null | undefined,
): string | null {
  const value = Array.isArray(input) ? input[0] : input;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;

  // 1. Any link with a code query parameter (https, wohnly://, or a path).
  const fromQuery = text.match(/[?&#]code=([^&#\s]+)/i);
  if (fromQuery) return normalise(safeDecode(fromQuery[1]));

  // 2. The share message text: "Use code: X".
  const fromLabel = text.match(/code:\s*([A-Za-z0-9_-]+)/i);
  if (fromLabel) return normalise(fromLabel[1]);

  // 3. A bare code. A cuid split over lines when copied by hand is rejoined;
  // other text with spaces is a sentence, not a code.
  if (/\s/.test(text)) {
    const joined = text.replace(/\s+/g, "");
    return CUID_PATTERN.test(joined) ? joined.toLowerCase() : null;
  }
  return normalise(text);
}
