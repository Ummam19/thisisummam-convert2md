import { withTitle } from "@/lib/convert/shared";

type Glyph = { str: string; x: number; y: number; w: number; h: number };

function pageToMarkdown(items: unknown[]): string {
  const glyphs: Glyph[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || !("str" in item)) continue;
    const record = item as { str?: unknown; transform?: number[]; width?: number; height?: number };
    if (typeof record.str !== "string" || !record.str) continue;
    const transform = record.transform ?? [1, 0, 0, 1, 0, 0];
    const height = record.height || Math.hypot(transform[2] ?? 0, transform[3] ?? 0) || 10;
    glyphs.push({
      str: record.str,
      x: transform[4] ?? 0,
      y: transform[5] ?? 0,
      w: record.width ?? record.str.length * height * 0.45,
      h: height || 10,
    });
  }
  glyphs.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Glyph[][] = [];
  for (const glyph of glyphs) {
    const last = lines[lines.length - 1];
    const anchor = last?.[0];
    const lineHeight = last ? Math.max(...last.map((item) => item.h), glyph.h) : glyph.h;
    if (last && anchor && Math.abs(glyph.y - anchor.y) <= Math.max(2, lineHeight * 0.45)) last.push(glyph);
    else lines.push([glyph]);
  }

  const rendered: Array<{ text: string; h: number; y: number }> = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let text = "";
    let prev: Glyph | null = null;
    for (const glyph of line) {
      if (prev) {
        const gap = glyph.x - (prev.x + prev.w);
        const space = Math.max(prev.h * 0.28, 1.5);
        if (gap > space) text += gap > space * 8 ? "  " : " ";
      }
      text += glyph.str;
      prev = glyph;
    }
    const cleaned = text.replace(/\s+/g, " ").trim();
    if (cleaned) rendered.push({ text: cleaned, h: Math.max(...line.map((item) => item.h)), y: line[0]?.y ?? 0 });
  }
  if (!rendered.length) return "";
  const avg = rendered.reduce((sum, line) => sum + line.h, 0) / rendered.length;
  const blocks: string[] = [];
  let buffer = "";
  let bufferH = 0;
  const flush = () => {
    const text = buffer.trim();
    buffer = "";
    if (!text) return;
    if (bufferH > avg * 1.45 && text.length < 140 && !/[.!?:,;]$/.test(text)) {
      blocks.push(`${bufferH > avg * 1.9 ? "##" : "###"} ${text}`);
    } else blocks.push(text);
  };
  let prevY: number | null = null;
  for (const line of rendered) {
    const gap = prevY == null ? 0 : prevY - line.y;
    if (gap > line.h * 1.65) flush();
    if (buffer.endsWith("-") && /^[a-zà-ÿ]/.test(line.text)) buffer = `${buffer.slice(0, -1)}${line.text}`;
    else buffer = buffer ? `${buffer} ${line.text}` : line.text;
    bufferH = line.h;
    prevY = line.y;
  }
  flush();
  return blocks.join("\n\n");
}

export async function pdfToMarkdown(
  data: ArrayBuffer,
  filename: string,
  onProgress?: (message: string) => void,
): Promise<{ markdown: string; warnings: string[] }> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  }
  const bytes = new Uint8Array(data.slice(0));
  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
  try {
    doc = await pdfjs
      .getDocument({ data: bytes, verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: false })
      .promise;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/password/i.test(message)) throw new Error("PDF ini terkunci kata sandi.");
    throw new Error("PDF tidak bisa dibaca. Berkas mungkin rusak.");
  }
  const warnings: string[] = [];
  const total = doc.numPages;
  const limit = Math.min(total, 250);
  if (total > limit) warnings.push(`Hanya ${limit} halaman pertama dari ${total} yang dikonversi.`);
  const pages: string[] = [];
  let withText = 0;
  for (let pageNumber = 1; pageNumber <= limit; pageNumber++) {
    if (pageNumber === 1 || pageNumber % 5 === 0) onProgress?.(`Membaca halaman ${pageNumber} dari ${limit}…`);
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = pageToMarkdown(content.items);
    if (text.trim()) withText += 1;
    const body = text.trim() || "_Tidak ada teks di halaman ini._";
    pages.push(limit > 1 ? `## Halaman ${pageNumber}\n\n${body}` : body);
    if (pageNumber % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (!withText) {
    warnings.push("Tidak ada teks. PDF ini mungkin hasil pindaian, dan Lumina tidak melakukan OCR.");
  }
  return { markdown: withTitle(filename, pages.join("\n\n")), warnings };
}
