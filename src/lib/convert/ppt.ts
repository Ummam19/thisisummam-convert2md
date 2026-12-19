import * as CFB from "cfb";
import { withTitle } from "@/lib/convert/shared";

const RT_SLIDE = 0x03ee;
const RT_TEXT_CHARS = 0x0fa0;
const RT_TEXT_BYTES = 0x0fa8;
const RT_CSTRING = 0x0fba;

function cleanText(value: string): string {
  return value
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u000b/g, "\n")
    .replace(/[\u0000-\u0008\u000c\u000e-\u001f]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

function decodeChars(bytes: Uint8Array, start: number, length: number): string {
  const end = Math.min(bytes.length, start + length - (length % 2));
  const slice = bytes.subarray(start, end);
  return cleanText(new TextDecoder("utf-16le").decode(slice));
}

function decodeBytes(bytes: Uint8Array, start: number, length: number): string {
  const slice = bytes.subarray(start, Math.min(bytes.length, start + length));
  return cleanText(new TextDecoder("windows-1252").decode(slice));
}

function walk(
  bytes: Uint8Array,
  view: DataView,
  start: number,
  end: number,
  inSlide: boolean,
  slides: string[][],
): void {
  let offset = start;
  while (offset + 8 <= end) {
    const verInst = view.getUint16(offset, true);
    const type = view.getUint16(offset + 2, true);
    const len = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (len > end || dataStart + len > end) break;
    const dataEnd = dataStart + len;
    const container = (verInst & 0x0f) === 0x0f;
    if (container) {
      const slideStart = type === RT_SLIDE && !inSlide;
      if (slideStart) slides.push([]);
      walk(bytes, view, dataStart, dataEnd, inSlide || slideStart, slides);
    } else if (type === RT_TEXT_CHARS || type === RT_TEXT_BYTES || type === RT_CSTRING) {
      const text = type === RT_TEXT_BYTES ? decodeBytes(bytes, dataStart, len) : decodeChars(bytes, dataStart, len);
      if (text && inSlide && slides.length) {
        const bucket = slides[slides.length - 1];
        if (bucket && bucket[bucket.length - 1] !== text) bucket.push(text);
      }
    }
    offset = dataEnd;
  }
}

function asBytes(content: CFB.CFB$Blob | undefined): Uint8Array | null {
  if (!content) return null;
  return content instanceof Uint8Array ? content : Uint8Array.from(content);
}

export function pptToMarkdown(data: ArrayBuffer, filename: string): { markdown: string; warnings: string[] } {
  let container: CFB.CFB$Container;
  try {
    container = CFB.read(new Uint8Array(data), { type: "array" });
  } catch {
    throw new Error("PPT tidak bisa dibaca. Berkas mungkin rusak atau terkunci.");
  }
  const entry = container.FileIndex.find((item) => item.name === "PowerPoint Document");
  const bytes = asBytes(entry?.content);
  if (!bytes || bytes.length < 8) {
    throw new Error("Tidak menemukan isi presentasi di berkas PPT ini.");
  }
  const slides: string[][] = [];
  walk(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), 0, bytes.length, false, slides);
  const filled = slides.map((lines) => lines.map((line) => line.trim()).filter(Boolean)).filter((lines) => lines.length);
  if (!filled.length) {
    return {
      markdown: withTitle(filename, "_Tidak ada teks yang bisa diekstrak dari presentasi ini._"),
      warnings: ["PPT lama hanya menyalin teks. Tata letak dan gambar tidak ikut."],
    };
  }
  const body = filled
    .map((lines, index) => {
      const [title, ...rest] = lines;
      const heading = title && title.length < 140 ? `## ${title}` : `## Slide ${index + 1}`;
      const bullets = (title && title.length < 140 ? rest : lines).map((line) =>
        line
          .split("\n")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => `- ${part}`)
          .join("\n"),
      );
      return [heading, ...bullets].filter(Boolean).join("\n\n");
    })
    .join("\n\n");
  return {
    markdown: withTitle(filename, body),
    warnings: ["PPT lama hanya menyalin teks. Tata letak dan gambar tidak ikut."],
  };
}
