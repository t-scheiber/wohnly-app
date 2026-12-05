/**
 * The server can't read end-to-end encrypted titles, so its CSV export writes
 * "[encrypted]" for them. The app asks for an extra trailing ID column, puts
 * back the titles it decrypted on the device, and removes the ID column again.
 */

/** Splits CSV text into rows of cells, honouring quoted cells. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function serializeCsv(rows: string[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

export const ENCRYPTED_TITLE = "[encrypted]";

/**
 * Replaces "[encrypted]" titles using `titles` (expense id to title) and drops
 * the trailing ID column. Text without an ID column comes back unchanged.
 */
export function fillEncryptedTitles(csv: string, titles: ReadonlyMap<string, string>): string {
  const rows = parseCsv(csv);
  const header = rows[0];
  if (!header || header[header.length - 1] !== "ID") return csv;
  const titleIndex = header.indexOf("Title");
  const idIndex = header.length - 1;
  const out = rows.map((row, i) => {
    const cells = row.slice(0, idIndex);
    if (i > 0 && titleIndex >= 0 && cells[titleIndex] === ENCRYPTED_TITLE) {
      const title = titles.get(row[idIndex] ?? "");
      if (title) cells[titleIndex] = title;
    }
    return cells;
  });
  return serializeCsv(out);
}
