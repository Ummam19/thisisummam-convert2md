export const MAX_BYTES = 30 * 1024 * 1024;
export const MAX_DOC_BYTES = 4 * 1024 * 1024;
export const MAX_MARKDOWN = 1_500_000;

export const SUPPORTED = [
  "pdf",
  "doc",
  "docx",
  "odt",
  "rtf",
  "epub",
  "ppt",
  "pptx",
  "odp",
  "xls",
  "xlsx",
  "ods",
  "csv",
  "json",
  "xml",
  "html",
  "htm",
  "txt",
  "eml",
] as const;

export type SupportedExt = (typeof SUPPORTED)[number];

const SUPPORTED_SET = new Set<string>(SUPPORTED);

export function extensionOf(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
}

export function isSupported(ext: string): ext is SupportedExt {
  return SUPPORTED_SET.has(ext);
}

export type Kind = "zip" | "pdf" | "ole" | "rtf" | "unknown";

export function sniff(bytes: Uint8Array): Kind {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
  ) {
    return "zip";
  }
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return "pdf";
  }
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    return "ole";
  }
  let latin = "";
  const n = Math.min(bytes.length, 32);
  for (let i = 0; i < n; i++) latin += String.fromCharCode(bytes[i] ?? 0);
  if (latin.includes("{\\rtf")) return "rtf";
  return "unknown";
}

export function decodeText(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes).replace(/^\uFEFF/, "");
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes).replace(/^\uFEFF/, "");
  }
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^\uFEFF/, "");
  if (utf8.includes("\uFFFD")) {
    try {
      return new TextDecoder("windows-1252").decode(bytes);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

export function documentTitle(filename: string): string {
  const base = filename.replace(/\.[^.]+$/u, "").replace(/[\\/]/g, "").trim();
  return (base || "Dokumen").replace(/[\r\n#]/g, " ").replace(/\s+/g, " ").trim();
}

export function withTitle(filename: string, body: string): string {
  const title = documentTitle(filename);
  const trimmed = body.replace(/\n{3,}/g, "\n\n").trim();
  if (!trimmed) {
    return `# ${title}\n\n_Tidak ada teks yang bisa diekstrak dari berkas ini._\n`;
  }
  const first = trimmed.split("\n").find((line) => line.trim()) ?? "";
  if (/^#{1,6}\s+/.test(first)) return `${trimmed}\n`;
  return `# ${title}\n\n${trimmed}\n`;
}

export function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/`/g, "'").replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
}

export function toMarkdownTable(rows: string[][]): string {
  const cleaned = rows
    .map((row) => row.map((cell) => escapeCell(String(cell ?? ""))))
    .filter((row) => row.some((cell) => cell !== ""));
  if (!cleaned.length) return "_Tidak ada data._";
  let width = 0;
  for (const row of cleaned) width = Math.max(width, row.length);
  const truncatedCols = width > 30;
  width = Math.min(width, 30);
  const norm = cleaned.map((row) => {
    const next = row.slice(0, width);
    while (next.length < width) next.push("");
    return next;
  });
  const header = norm[0]?.map((cell, index) => cell || `Kolom ${index + 1}`) ?? [];
  const body = norm.slice(1);
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const table = [line(header), line(header.map(() => "---")), ...body.map(line)].join("\n");
  return truncatedCols ? `${table}\n\n_Kolom setelah yang ke-30 disembunyikan._` : table;
}

export function capMarkdown(markdown: string): { markdown: string; truncated: boolean } {
  if (markdown.length <= MAX_MARKDOWN) return { markdown, truncated: false };
  return {
    markdown: `${markdown.slice(0, MAX_MARKDOWN).trimEnd()}\n\n_Dipotong karena hasilnya terlalu panjang._\n`,
    truncated: true,
  };
}

export function bytesLabel(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
