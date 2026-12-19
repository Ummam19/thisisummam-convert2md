import { decodeText, toMarkdownTable, withTitle } from "@/lib/convert/shared";

const MAX_ROWS = 2000;

export async function sheetsToMarkdown(
  data: ArrayBuffer,
  filename: string,
  delimiter?: string,
): Promise<{ markdown: string; warnings: string[] }> {
  const XLSX = await import("xlsx");
  let book: import("xlsx").WorkBook;
  try {
    if (delimiter) {
      book = XLSX.read(decodeText(data), { type: "string", FS: delimiter, raw: false });
    } else {
      book = XLSX.read(new Uint8Array(data), { type: "array", cellDates: true, dense: true });
    }
  } catch {
    throw new Error("Spreadsheet tidak bisa dibaca. Berkas mungkin rusak atau terkunci.");
  }
  const warnings: string[] = [];
  const parts: string[] = [];
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: "",
      blankrows: false,
    });
    const matrix = rows.map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : []));
    const filled = matrix.filter((row) => row.some((cell) => cell.trim()));
    if (!filled.length) continue;
    const limited = filled.slice(0, MAX_ROWS);
    if (filled.length > MAX_ROWS) {
      warnings.push(`Lembar “${name}” dipotong ke ${MAX_ROWS.toLocaleString("id-ID")} baris pertama.`);
    }
    const heading = book.SheetNames.length > 1 ? `## ${name}\n\n` : "";
    parts.push(`${heading}${toMarkdownTable(limited)}`);
  }
  if (!parts.length) {
    return { markdown: withTitle(filename, "_Spreadsheet kosong._"), warnings };
  }
  return { markdown: withTitle(filename, parts.join("\n\n")), warnings };
}
