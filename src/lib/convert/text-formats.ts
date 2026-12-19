import { decodeText, toMarkdownTable, withTitle } from "@/lib/convert/shared";
import { htmlToMarkdown } from "@/lib/convert/html-md";

export type TextOutcome = { markdown: string; warnings: string[] };

function tidy(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function txtToMarkdown(data: ArrayBuffer, filename: string): TextOutcome {
  return { markdown: withTitle(filename, tidy(decodeText(data))), warnings: [] };
}

function detectDelimiter(text: string): string {
  const line = text.split(/\r?\n/).find((row) => row.trim()) ?? "";
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0, "|": 0 };
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        i += 1;
        continue;
      }
      quoted = !quoted;
      continue;
    }
    if (!quoted && char && char in counts) counts[char] += 1;
  }
  let best = ",";
  let bestCount = 0;
  for (const [mark, count] of Object.entries(counts)) {
    if (count > bestCount) {
      best = mark;
      bestCount = count;
    }
  }
  return best;
}

export async function csvToMarkdown(data: ArrayBuffer, filename: string): Promise<TextOutcome> {
  const text = decodeText(data);
  const XLSX = await import("xlsx");
  const book = XLSX.read(text, { type: "string", FS: detectDelimiter(text), raw: false });
  const sheet = book.Sheets[book.SheetNames[0] ?? ""];
  if (!sheet) return { markdown: withTitle(filename, "_Tidak ada data._"), warnings: [] };
  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: false,
  });
  const limited = limitRows(rows.map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : [])));
  return {
    markdown: withTitle(filename, toMarkdownTable(limited.rows)),
    warnings: limited.warning ? [limited.warning] : [],
  };
}

function limitRows(rows: string[][]): { rows: string[][]; warning: string | null } {
  if (rows.length <= 2000) return { rows, warning: null };
  return {
    rows: rows.slice(0, 2000),
    warning: `Hanya 2.000 baris pertama yang ditulis. Berkas punya ${rows.length.toLocaleString("id-ID")} baris.`,
  };
}

function isScalar(value: unknown): boolean {
  return value === null || value === undefined || ["string", "number", "boolean"].includes(typeof value);
}

function isFlatObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(isScalar);
}

function formatScalar(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function uniqueKeys(rows: Record<string, unknown>[]): string[] {
  const keys: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}

function valueToMarkdown(value: unknown, depth: number): string {
  if (isScalar(value)) return formatScalar(value);
  if (Array.isArray(value)) {
    if (!value.length) return "_Daftar kosong._";
    if (value.every(isFlatObject)) {
      const keys = uniqueKeys(value).slice(0, 30);
      if (keys.length) {
        return toMarkdownTable([
          keys,
          ...value.map((row) => keys.map((key) => formatScalar(row[key]))),
        ]);
      }
    }
    if (value.every(isScalar)) return value.map((item) => `- ${formatScalar(item)}`).join("\n");
    return value
      .map((item, index) => {
        const heading = `${"#".repeat(Math.min(depth + 1, 6))} Item ${index + 1}`;
        return `${heading}\n\n${valueToMarkdown(item, depth + 1)}`;
      })
      .join("\n\n");
  }
  if (typeof value === "object" && value) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (!entries.length) return "_Objek kosong._";
    return entries
      .map(([key, item]) => {
        if (isScalar(item)) return `- **${key}:** ${formatScalar(item)}`;
        const heading = `${"#".repeat(Math.min(depth + 1, 6))} ${key}`;
        return `${heading}\n\n${valueToMarkdown(item, depth + 1)}`;
      })
      .join("\n\n");
  }
  return String(value);
}

export function jsonToMarkdown(data: ArrayBuffer, filename: string): TextOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeText(data));
  } catch {
    throw new Error("JSON tidak valid. Periksa koma, tanda kutip, atau berkas yang terpotong.");
  }
  return { markdown: withTitle(filename, valueToMarkdown(parsed, 1)), warnings: [] };
}

function xmlAttr(el: Element, name: string): string | null {
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes.item(i);
    if (attr && (attr.localName === name || attr.name === name)) return attr.value;
  }
  return null;
}

function elementChildren(el: Element): Element[] {
  const out: Element[] = [];
  for (const node of el.childNodes) {
    if (node.nodeType === 1) out.push(node as Element);
  }
  return out;
}

function ownText(el: Element): string {
  let text = "";
  for (const node of el.childNodes) {
    if (node.nodeType === 3) text += node.textContent ?? "";
  }
  return text.replace(/\s+/g, " ").trim();
}

function feedToMarkdown(root: Element, filename: string): string {
  const title =
    [...root.getElementsByTagName("*")].find((el) => el.localName === "title" && ownText(el))?.textContent?.trim() ||
    filename;
  const items = [...root.getElementsByTagName("*")].filter((el) => el.localName === "item" || el.localName === "entry");
  const blocks = items.map((item) => {
    const itemTitle = elementChildren(item).find((el) => el.localName === "title");
    const summary = elementChildren(item).find((el) =>
      ["description", "summary", "content", "encoded"].includes(el.localName),
    );
    const link = elementChildren(item).find((el) => el.localName === "link");
    const href = link ? xmlAttr(link, "href") || ownText(link) : "";
    const heading = itemTitle?.textContent?.trim() || "Entri";
    const body = summary?.textContent?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() ?? "";
    const linkLine = href ? `\n\n[Tautan](${href})` : "";
    return `## ${heading}\n\n${body}${linkLine}`.trim();
  });
  return withTitle(filename, [`# ${title.replace(/\s+/g, " ").trim()}`, ...blocks].filter(Boolean).join("\n\n"));
}

function xmlNode(el: Element, depth: number): string {
  const children = elementChildren(el);
  const text = ownText(el);
  const attrs = [...el.attributes].map((attr) => `- \`${attr.name}\`: ${attr.value}`);
  if (!children.length) {
    const heading = `${"#".repeat(Math.min(depth, 6))} ${el.localName}`;
    return [heading, attrs.join("\n"), text].filter(Boolean).join("\n\n");
  }
  const leafGroups = children.every((child) => elementChildren(child).every((grand) => elementChildren(grand).length === 0));
  const same = children.every((child) => child.localName === children[0]?.localName);
  if (leafGroups && same && children.length > 1 && children.every((child) => elementChildren(child).length > 0)) {
    const keys: string[] = [];
    const rows = children.map((child) => {
      const record: Record<string, string> = {};
      for (const field of elementChildren(child)) {
        if (!keys.includes(field.localName)) keys.push(field.localName);
        record[field.localName] = (field.textContent ?? "").replace(/\s+/g, " ").trim();
      }
      return keys.map((key) => record[key] ?? "");
    });
    if (keys.length && keys.length <= 16) {
      const heading = `${"#".repeat(Math.min(depth, 6))} ${el.localName}`;
      return `${heading}\n\n${toMarkdownTable([keys, ...rows])}`;
    }
  }
  const heading = `${"#".repeat(Math.min(depth, 6))} ${el.localName}`;
  const parts = [heading];
  if (attrs.length) parts.push(attrs.join("\n"));
  if (text) parts.push(text);
  for (const child of children) parts.push(xmlNode(child, depth + 1));
  return parts.filter(Boolean).join("\n\n");
}

export async function xmlToMarkdown(data: ArrayBuffer, filename: string): Promise<TextOutcome> {
  const source = decodeText(data).trim();
  if (!source) return { markdown: withTitle(filename, ""), warnings: [] };
  const doc = new DOMParser().parseFromString(source, "application/xml");
  const root = doc.documentElement;
  if (!root || root.localName === "parsererror" || root.getElementsByTagName("parsererror").length > 0) {
    throw new Error("XML tidak valid.");
  }
  if (root.localName === "html") {
    return { markdown: withTitle(filename, await htmlToMarkdown(source)), warnings: [] };
  }
  if (root.localName === "rss" || root.localName === "feed" || root.localName === "RDF") {
    return { markdown: feedToMarkdown(root, filename), warnings: [] };
  }
  return { markdown: withTitle(filename, xmlNode(root, 1)), warnings: [] };
}

export async function htmlFileToMarkdown(data: ArrayBuffer, filename: string): Promise<TextOutcome> {
  const markdown = await htmlToMarkdown(decodeText(data));
  return { markdown: withTitle(filename, markdown), warnings: [] };
}

type Run = { text: string; bold: boolean; italic: boolean };

function wrapMark(text: string, marker: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!match?.[2]) return text;
  return `${match[1]}${marker}${match[2]}${marker}${match[3]}`;
}

export function rtfToMarkdown(data: ArrayBuffer, filename: string): TextOutcome {
  const rtf = decodeText(data);
  if (!rtf.includes("\\rtf")) throw new Error("Berkas RTF tidak valid.");
  const codepageMatch = /\\ansicpg(\d+)/.exec(rtf);
  let decoder = new TextDecoder("windows-1252");
  if (codepageMatch) {
    try {
      decoder = new TextDecoder(`windows-${codepageMatch[1]}`);
    } catch {
      decoder = new TextDecoder("windows-1252");
    }
  }
  const skipWords = new Set([
    "fonttbl",
    "colortbl",
    "stylesheet",
    "info",
    "pict",
    "object",
    "datastore",
    "themedata",
    "colorschememapping",
    "latentstyles",
    "listtable",
    "listoverridetable",
    "revtbl",
    "rsidtbl",
    "generator",
    "xmlnstbl",
    "header",
    "footer",
    "headerl",
    "headerr",
    "headerf",
    "footerl",
    "footerr",
    "footerf",
    "footnote",
    "annotation",
    "shp",
    "shpinst",
    "nonshppict",
    "filetbl",
  ]);
  const runs: Run[] = [];
  const stack: Array<{ skip: boolean; bold: boolean; italic: boolean; uc: number }> = [];
  let skip = false;
  let bold = false;
  let italic = false;
  let uc = 1;
  let i = 0;

  const pushText = (text: string) => {
    if (skip || !text) return;
    const last = runs[runs.length - 1];
    if (last && last.bold === bold && last.italic === italic && !last.text.endsWith("\n")) last.text += text;
    else runs.push({ text, bold, italic });
  };
  const pushBreak = () => {
    if (!skip) runs.push({ text: "\n", bold: false, italic: false });
  };

  while (i < rtf.length) {
    const char = rtf[i];
    if (char === "{") {
      stack.push({ skip, bold, italic, uc });
      i += 1;
      if (rtf[i] === "\\" && rtf[i + 1] === "*") {
        skip = true;
        i += 2;
      }
      continue;
    }
    if (char === "}") {
      const prev = stack.pop();
      if (prev) {
        skip = prev.skip;
        bold = prev.bold;
        italic = prev.italic;
        uc = prev.uc;
      }
      i += 1;
      continue;
    }
    if (char === "\\") {
      i += 1;
      const next = rtf[i];
      if (next === "\\" || next === "{" || next === "}") {
        pushText(next);
        i += 1;
        continue;
      }
      if (next === "'") {
        const hex = rtf.slice(i + 1, i + 3);
        i += 3;
        if (!skip && /^[0-9a-fA-F]{2}$/.test(hex)) {
          pushText(decoder.decode(new Uint8Array([Number.parseInt(hex, 16)])));
        }
        continue;
      }
      if (next === "*") {
        skip = true;
        i += 1;
        continue;
      }
      if (next === "\n" || next === "\r") {
        i += 1;
        continue;
      }
      let j = i;
      let word = "";
      while (j < rtf.length && /[a-zA-Z]/.test(rtf[j] ?? "")) {
        word += rtf[j];
        j += 1;
      }
      if (!word) {
        i += 1;
        continue;
      }
      let sign = 1;
      if (rtf[j] === "-") {
        sign = -1;
        j += 1;
      }
      let digits = "";
      while (j < rtf.length && /[0-9]/.test(rtf[j] ?? "")) {
        digits += rtf[j];
        j += 1;
      }
      const num = digits ? sign * Number.parseInt(digits, 10) : null;
      if (rtf[j] === " ") j += 1;
      i = j;
      if (skip) {
        if (word === "uc" && num !== null) uc = num;
        continue;
      }
      if (skipWords.has(word)) {
        skip = true;
        continue;
      }
      if (word === "par" || word === "line") pushBreak();
      else if (word === "tab") pushText("\t");
      else if (word === "b") bold = num !== 0;
      else if (word === "i") italic = num !== 0;
      else if (word === "plain") {
        bold = false;
        italic = false;
      } else if (word === "uc" && num !== null) uc = num;
      else if (word === "u" && num !== null) {
        const code = num < 0 ? num + 65536 : num;
        pushText(String.fromCodePoint(code));
        let left = uc;
        while (left > 0 && i < rtf.length) {
          if (rtf[i] === "\\" && rtf[i + 1] === "'") {
            i += 4;
            left -= 1;
          } else if (rtf[i] === "{" || rtf[i] === "}") break;
          else {
            i += 1;
            left -= 1;
          }
        }
      }
      continue;
    }
    if (char === "\n" || char === "\r") {
      i += 1;
      continue;
    }
    let j = i;
    while (j < rtf.length && rtf[j] !== "\\" && rtf[j] !== "{" && rtf[j] !== "}" && rtf[j] !== "\n" && rtf[j] !== "\r") {
      j += 1;
    }
    pushText(rtf.slice(i, j));
    i = j;
  }

  const text = runs
    .map((run) => {
      if (run.text === "\n") return "\n";
      const safe = run.text.replace(/\*/g, "");
      if (run.bold && run.italic) return wrapMark(safe, "***");
      if (run.bold) return wrapMark(safe, "**");
      if (run.italic) return wrapMark(safe, "*");
      return safe;
    })
    .join("");
  return { markdown: withTitle(filename, tidy(text)), warnings: [] };
}

function decodeMimeWords(value: string): string {
  return value.replace(/=\?([^?]+)\?([bBqQ])\?([^?]+)\?=/g, (_all, charset: string, encoding: string, data: string) => {
    try {
      const bytes =
        encoding.toLowerCase() === "b"
          ? base64Bytes(data)
          : quotedPrintableBytes(data.replace(/_/g, " "));
      return decodeBytes(bytes, charset);
    } catch {
      return data;
    }
  });
}

function decodeBytes(bytes: Uint8Array, charset: string): string {
  const label = charset.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const mapped =
    label === "utf8" || label === "utf-8" || label === "usascii" || label === "ascii"
      ? "utf-8"
      : label.includes("1252") || label.includes("8859") || label === "latin1"
        ? "windows-1252"
        : charset;
  try {
    return new TextDecoder(mapped).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function base64Bytes(value: string): Uint8Array {
  const clean = value.replace(/\s/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function quotedPrintableBytes(value: string): Uint8Array {
  const cleaned = value.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(cleaned.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(cleaned.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(cleaned.charCodeAt(i) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

function parseHeaders(block: string): Record<string, string> {
  const unfolded: string[] = [];
  for (const line of block.split("\n")) {
    if (/^[ \t]/.test(line) && unfolded.length) unfolded[unfolded.length - 1] += ` ${line.trim()}`;
    else unfolded.push(line);
  }
  const headers: Record<string, string> = {};
  for (const line of unfolded) {
    const index = line.indexOf(":");
    if (index <= 0) continue;
    const key = line.slice(0, index).trim().toLowerCase();
    const value = decodeMimeWords(line.slice(index + 1).trim());
    headers[key] = headers[key] ? `${headers[key]} ${value}` : value;
  }
  return headers;
}

function headerParam(value: string, name: string): string {
  const encoded = new RegExp(`${name}\\*=([^']*)''([^;]+)`, "i").exec(value);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[2] ?? "");
    } catch {
      return encoded[2] ?? "";
    }
  }
  const quoted = new RegExp(`${name}="([^"]*)"`, "i").exec(value);
  if (quoted) return quoted[1] ?? "";
  const plain = new RegExp(`${name}=([^;\\s]+)`, "i").exec(value);
  return plain?.[1]?.replace(/^"|"$/g, "") ?? "";
}

type MailPart = { headers: Record<string, string>; body: string };

function splitParts(raw: string): MailPart {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const splitAt = normalized.indexOf("\n\n");
  if (splitAt === -1) return { headers: parseHeaders(normalized), body: "" };
  return {
    headers: parseHeaders(normalized.slice(0, splitAt)),
    body: normalized.slice(splitAt + 2),
  };
}

async function partToText(part: MailPart): Promise<{ text: string; html: string; files: string[] }> {
  const type = part.headers["content-type"] ?? "text/plain";
  const encoding = (part.headers["content-transfer-encoding"] ?? "").toLowerCase();
  const boundary = headerParam(type, "boundary");
  if (/multipart\//i.test(type) && boundary) {
    const chunks = part.body.split(new RegExp(`--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    let text = "";
    let html = "";
    const files: string[] = [];
    for (const chunk of chunks) {
      const piece = chunk.replace(/^\n/, "").replace(/\n?--\s*$/, "").trim();
      if (!piece || piece === "--") continue;
      const inner = await partToText(splitParts(piece));
      if (!text && inner.text) text = inner.text;
      if (!html && inner.html) html = inner.html;
      files.push(...inner.files);
    }
    return { text, html, files };
  }
  const disposition = part.headers["content-disposition"] ?? "";
  const filename = headerParam(disposition, "filename") || headerParam(type, "name");
  if (/attachment/i.test(disposition) || (filename && !/^text\//i.test(type))) {
    return { text: "", html: "", files: filename ? [filename] : [] };
  }
  let bytes: Uint8Array;
  if (encoding.includes("base64")) bytes = base64Bytes(part.body);
  else if (encoding.includes("quoted-printable")) bytes = quotedPrintableBytes(part.body);
  else bytes = new TextEncoder().encode(part.body);
  const charset = /charset="?([^";]+)/i.exec(type)?.[1] ?? "utf-8";
  const decoded = decodeBytes(bytes, charset);
  if (/text\/html/i.test(type)) return { text: "", html: decoded, files: [] };
  if (/text\/plain/i.test(type) || !type || /^text\//i.test(type)) return { text: decoded, html: "", files: [] };
  return { text: "", html: "", files: filename ? [filename] : [] };
}

export async function emlToMarkdown(data: ArrayBuffer, filename: string): Promise<TextOutcome> {
  const part = splitParts(decodeText(data));
  const extracted = await partToText(part);
  const subject = part.headers.subject || "Email";
  const lines = [
    `# ${subject.replace(/\s+/g, " ").trim()}`,
    "",
    part.headers.from ? `- **Dari:** ${part.headers.from}` : "",
    part.headers.to ? `- **Kepada:** ${part.headers.to}` : "",
    part.headers.cc ? `- **Tembusan:** ${part.headers.cc}` : "",
    part.headers.date ? `- **Tanggal:** ${part.headers.date}` : "",
    "",
  ].filter((line, index, all) => line !== "" || (all[index - 1] !== "" && index !== all.length - 1));
  let body = extracted.text.trim();
  if (!body && extracted.html.trim()) body = await htmlToMarkdown(extracted.html);
  if (extracted.files.length) {
    body += `\n\n## Lampiran\n\n${extracted.files.map((file) => `- ${file}`).join("\n")}`;
  }
  const warnings = extracted.files.length ? ["Isi lampiran tidak disalin, hanya namanya."] : [];
  return { markdown: withTitle(filename, `${lines.join("\n")}\n\n${body}`.trim()), warnings };
}
