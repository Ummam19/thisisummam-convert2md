import JSZip from "jszip";
import { htmlToMarkdown } from "@/lib/convert/html-md";
import { toMarkdownTable, withTitle } from "@/lib/convert/shared";

type Outcome = { markdown: string; warnings: string[] };

function attr(el: Element, name: string): string | null {
  for (let i = 0; i < el.attributes.length; i++) {
    const item = el.attributes.item(i);
    if (item && (item.localName === name || item.name === name)) return item.value;
  }
  return null;
}

function kids(el: Element): Element[] {
  const out: Element[] = [];
  for (const node of el.childNodes) {
    if (node.nodeType === 1) out.push(node as Element);
  }
  return out;
}

function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  if (!root || root.localName === "parsererror") throw new Error("Isi berkas tidak bisa dibaca.");
  return doc;
}

async function loadZip(data: ArrayBuffer): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(data);
  } catch {
    throw new Error("Berkas arsip ini rusak atau terkunci.");
  }
}

async function zipText(zip: JSZip, path: string): Promise<string | null> {
  const direct = zip.file(path);
  if (direct) return direct.async("string");
  const found = zip.file(new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
  const file = found[0];
  return file ? file.async("string") : null;
}

function collectStyles(doc: Document): { bold: Set<string>; italic: Set<string> } {
  const bold = new Set<string>();
  const italic = new Set<string>();
  const nodes = doc.getElementsByTagName("*");
  for (let i = 0; i < nodes.length; i++) {
    const style = nodes[i];
    if (!style || style.localName !== "style") continue;
    const name = attr(style, "name");
    if (!name) continue;
    const props = kids(style).find((el) => el.localName === "text-properties");
    if (!props) continue;
    if ((attr(props, "font-weight") ?? "").toLowerCase() === "bold") bold.add(name);
    if ((attr(props, "font-style") ?? "").toLowerCase() === "italic") italic.add(name);
  }
  return { bold, italic };
}

function inlineText(el: Element, styles: { bold: Set<string>; italic: Set<string> }): string {
  let out = "";
  for (const node of el.childNodes) {
    if (node.nodeType === 3) {
      out += node.textContent ?? "";
      continue;
    }
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    const name = child.localName;
    if (name === "s") {
      const count = Number(attr(child, "c") || "1");
      out += " ".repeat(Number.isFinite(count) && count > 0 ? Math.min(count, 40) : 1);
    } else if (name === "tab") out += " ";
    else if (name === "line-break") out += "\n";
    else if (name === "span") {
      let inner = inlineText(child, styles);
      const style = attr(child, "style-name");
      if (style && styles.italic.has(style)) inner = wrap(inner, "*");
      if (style && styles.bold.has(style)) inner = wrap(inner, "**");
      out += inner;
    } else if (name === "a") {
      const href = attr(child, "href") ?? "";
      const inner = inlineText(child, styles).trim();
      out += href && inner ? `[${inner}](${href})` : inner;
    } else if (name === "note" || name === "annotation") {
      continue;
    } else out += inlineText(child, styles);
  }
  return out;
}

function wrap(text: string, marker: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!match?.[2]) return text;
  return `${match[1]}${marker}${match[2]}${marker}${match[3]}`;
}

function renderList(list: Element, styles: { bold: Set<string>; italic: Set<string> }, depth: number): string {
  return kids(list)
    .filter((el) => el.localName === "list-item")
    .map((item) => {
      const chunks: string[] = [];
      for (const child of kids(item)) {
        if (child.localName === "p" || child.localName === "h") {
          const text = inlineText(child, styles).trim();
          if (text) chunks.push(text);
        } else if (child.localName === "list") chunks.push(renderList(child, styles, depth + 1));
      }
      if (!chunks.length) return "";
      const indent = "  ".repeat(depth);
      const [first, ...rest] = chunks;
      return `${indent}- ${first}${rest.map((part) => `\n${indent}  ${part}`).join("")}`;
    })
    .filter(Boolean)
    .join("\n");
}

function renderTable(table: Element, styles: { bold: Set<string>; italic: Set<string> }): string {
  const rows: string[][] = [];
  const visitRow = (row: Element) => {
    if (row.localName === "table-header-rows" || row.localName === "table-rows") {
      for (const child of kids(row)) visitRow(child);
      return;
    }
    if (row.localName !== "table-row") return;
    const cells = kids(row)
      .filter((cell) => cell.localName === "table-cell" || cell.localName === "covered-table-cell")
      .map((cell) => {
        if (cell.localName === "covered-table-cell") return "";
        return kids(cell)
          .map((child) => inlineText(child, styles).replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join(" ");
      });
    if (cells.some(Boolean)) rows.push(cells);
  };
  for (const row of kids(table)) visitRow(row);
  return toMarkdownTable(rows);
}

function renderBlocks(parent: Element, styles: { bold: Set<string>; italic: Set<string> }): string[] {
  const blocks: string[] = [];
  for (const child of kids(parent)) {
    const name = child.localName;
    if (name === "h") {
      const level = Math.min(6, Math.max(1, Number(attr(child, "outline-level") || "1")));
      const text = inlineText(child, styles).trim();
      if (text) blocks.push(`${"#".repeat(level)} ${text}`);
    } else if (name === "p") {
      const text = inlineText(child, styles).trim();
      if (text) blocks.push(text);
    } else if (name === "list") {
      const list = renderList(child, styles, 0);
      if (list) blocks.push(list);
    } else if (name === "table") blocks.push(renderTable(child, styles));
    else if (name === "section" || name === "text-box" || name === "frame" || name === "rect") {
      blocks.push(...renderBlocks(child, styles));
    }
  }
  return blocks.filter(Boolean);
}

export async function odtToMarkdown(data: ArrayBuffer, filename: string): Promise<Outcome> {
  const zip = await loadZip(data);
  const xml = await zipText(zip, "content.xml");
  if (!xml) throw new Error("ODT tidak berisi teks, atau berkasnya terkunci.");
  const doc = parseXml(xml);
  const styles = collectStyles(doc);
  const nodes = doc.getElementsByTagName("*");
  let textRoot: Element | null = null;
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (el?.localName === "text" && el.parentElement?.localName === "body") {
      textRoot = el;
      break;
    }
  }
  if (!textRoot) throw new Error("ODT tidak berisi teks.");
  return { markdown: withTitle(filename, renderBlocks(textRoot, styles).join("\n\n")), warnings: [] };
}

function pageParagraphs(page: Element, styles: { bold: Set<string>; italic: Set<string> }): string[] {
  const nodes = page.getElementsByTagName("*");
  const lines: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!el || (el.localName !== "p" && el.localName !== "h")) continue;
    if (el.parentElement && (el.parentElement.localName === "p" || el.parentElement.localName === "h")) continue;
    const text = inlineText(el, styles).trim();
    if (text) lines.push(text);
  }
  return lines;
}

export async function odpToMarkdown(data: ArrayBuffer, filename: string): Promise<Outcome> {
  const zip = await loadZip(data);
  const xml = await zipText(zip, "content.xml");
  if (!xml) throw new Error("ODP tidak berisi slide, atau berkasnya terkunci.");
  const doc = parseXml(xml);
  const styles = collectStyles(doc);
  const pages: Element[] = [];
  const nodes = doc.getElementsByTagName("*");
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (el?.localName === "page") pages.push(el);
  }
  const slides = pages
    .map((page) => pageParagraphs(page, styles))
    .filter((lines) => lines.length);
  if (!slides.length) {
    return { markdown: withTitle(filename, "_Tidak ada teks pada slide._"), warnings: [] };
  }
  const body = slides
    .map((lines, index) => {
      const title = lines[0] && lines[0].length < 140 ? lines[0] : `Slide ${index + 1}`;
      const rest = lines[0] && lines[0].length < 140 ? lines.slice(1) : lines;
      return [`## ${title}`, ...rest.map((line) => `- ${line}`)].join("\n\n");
    })
    .join("\n\n");
  return { markdown: withTitle(filename, body), warnings: [] };
}

function paragraphOf(node: Element): { text: string; level: number; bullet: boolean } {
  const pPr = kids(node).find((el) => el.localName === "pPr");
  const level = Number(pPr ? attr(pPr, "lvl") || "0" : "0");
  const bullet = pPr
    ? kids(pPr).some((el) => ["buFont", "buChar", "buAutoNum", "buBlip"].includes(el.localName)) &&
      !kids(pPr).some((el) => el.localName === "buNone")
    : false;
  const parts: string[] = [];
  const walk = (el: Element) => {
    for (const child of kids(el)) {
      if (child.localName === "t") parts.push(child.textContent ?? "");
      else if (child.localName === "br") parts.push("\n");
      else walk(child);
    }
  };
  walk(node);
  return { text: parts.join("").replace(/\s+\n/g, "\n").trim(), level: Number.isFinite(level) ? level : 0, bullet };
}

function shapeParagraphs(shape: Element): Array<{ text: string; level: number; bullet: boolean; title: boolean }> {
  const ph = shape.getElementsByTagName("*");
  let title = false;
  for (let i = 0; i < ph.length; i++) {
    const el = ph[i];
    if (el?.localName === "ph") {
      const type = attr(el, "type");
      title = type === "title" || type === "ctrTitle" || type === "subTitle";
      break;
    }
  }
  const paragraphs: Array<{ text: string; level: number; bullet: boolean; title: boolean }> = [];
  const nodes = shape.getElementsByTagName("*");
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (el?.localName !== "p") continue;
    const parentName = el.parentElement?.localName;
    if (parentName && parentName !== "txBody" && parentName !== "p") continue;
    if (parentName === "p") continue;
    const para = paragraphOf(el);
    if (para.text) paragraphs.push({ ...para, title });
  }
  return paragraphs;
}

function slideTables(doc: Document): string[] {
  const tables: string[] = [];
  const nodes = doc.getElementsByTagName("*");
  for (let i = 0; i < nodes.length; i++) {
    const table = nodes[i];
    if (table?.localName !== "tbl") continue;
    const rows: string[][] = [];
    for (const row of kids(table)) {
      if (row.localName !== "tr") continue;
      const cells = kids(row)
        .filter((cell) => cell.localName === "tc")
        .map((cell) =>
          shapeParagraphs(cell)
            .map((para) => para.text)
            .join(" ")
            .trim(),
        );
      if (cells.length) rows.push(cells);
    }
    if (rows.length) tables.push(toMarkdownTable(rows));
  }
  return tables;
}

function pptxSlide(xml: string, index: number): string {
  const doc = parseXml(xml);
  const shapes: Element[] = [];
  const nodes = doc.getElementsByTagName("*");
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (el?.localName === "sp" || el?.localName === "cxnSp") shapes.push(el);
  }
  let title = "";
  const lines: string[] = [];
  for (const shape of shapes) {
    for (const para of shapeParagraphs(shape)) {
      if (para.title && !title) {
        title = para.text.split("\n")[0] ?? para.text;
        continue;
      }
      const indent = "  ".repeat(Math.min(para.level, 4));
      for (const line of para.text.split("\n")) {
        const text = line.trim();
        if (!text) continue;
        lines.push(para.bullet || para.level > 0 ? `${indent}- ${text}` : text);
      }
    }
  }
  lines.push(...slideTables(doc));
  const heading = title || `Slide ${index}`;
  return [`## ${heading}`, ...lines].filter(Boolean).join("\n\n");
}

export async function pptxToMarkdown(data: ArrayBuffer, filename: string): Promise<Outcome> {
  const zip = await loadZip(data);
  const slides = zip
    .file(/ppt\/slides\/slide\d+\.xml$/i)
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml/i.exec(a.name)?.[1] ?? 0);
      const nb = Number(/slide(\d+)\.xml/i.exec(b.name)?.[1] ?? 0);
      return na - nb;
    });
  if (!slides.length) throw new Error("PPTX tidak berisi slide.");
  const parts: string[] = [];
  for (let i = 0; i < slides.length; i++) {
    const xml = await slides[i]?.async("string");
    if (xml) parts.push(pptxSlide(xml, i + 1));
  }
  return { markdown: withTitle(filename, parts.join("\n\n")), warnings: [] };
}

function dirname(path: string): string {
  const parts = path.split("/");
  parts.pop();
  return parts.join("/");
}

function joinZip(base: string, href: string): string {
  const clean = decodeURIComponent(href.split("#")[0] ?? href);
  if (!clean) return base;
  const stack = clean.startsWith("/") ? [] : dirname(base).split("/").filter(Boolean);
  for (const part of clean.replace(/^\/+/, "").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

export async function epubToMarkdown(data: ArrayBuffer, filename: string): Promise<Outcome> {
  const zip = await loadZip(data);
  const container = await zipText(zip, "META-INF/container.xml");
  if (!container) throw new Error("EPUB tidak valid.");
  const containerDoc = parseXml(container);
  let opfPath = "";
  const rootfiles = containerDoc.getElementsByTagName("*");
  for (let i = 0; i < rootfiles.length; i++) {
    const el = rootfiles[i];
    if (el?.localName === "rootfile") {
      opfPath = attr(el, "full-path") ?? "";
      break;
    }
  }
  if (!opfPath) throw new Error("EPUB tidak menyebut daftar isinya.");
  const opfXml = await zipText(zip, opfPath);
  if (!opfXml) throw new Error("Daftar isi EPUB tidak ditemukan.");
  const opf = parseXml(opfXml);
  let bookTitle = "";
  const manifest = new Map<string, { href: string; type: string }>();
  const spine: string[] = [];
  const nodes = opf.getElementsByTagName("*");
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!el) continue;
    if (!bookTitle && el.localName === "title" && el.textContent?.trim()) bookTitle = el.textContent.trim();
    if (el.localName === "item") {
      const id = attr(el, "id");
      const href = attr(el, "href");
      if (id && href) manifest.set(id, { href, type: attr(el, "media-type") ?? "" });
    }
    if (el.localName === "itemref") {
      const id = attr(el, "idref");
      if (id) spine.push(id);
    }
  }
  const chapters: string[] = [];
  const limit = Math.min(spine.length, 400);
  for (const id of spine.slice(0, limit)) {
    const item = manifest.get(id);
    if (!item) continue;
    if (item.type && !/html|xml/i.test(item.type)) continue;
    const path = joinZip(opfPath, item.href);
    const source = await zipText(zip, path);
    if (!source) continue;
    const markdown = await htmlToMarkdown(source);
    if (markdown.trim()) chapters.push(markdown.trim());
  }
  const warnings = spine.length > limit ? [`Hanya ${limit} bab pertama yang dikonversi.`] : [];
  const body = chapters.join("\n\n");
  if (bookTitle && !body.startsWith("#")) {
    return { markdown: `# ${bookTitle.replace(/[\r\n#]/g, " ").trim()}\n\n${body}\n`, warnings };
  }
  return { markdown: withTitle(filename, body), warnings };
}
