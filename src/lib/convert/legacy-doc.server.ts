import { Buffer } from "node:buffer";
import WordExtractor from "word-extractor";
import { withTitle } from "@/lib/convert/shared";

function plainToMarkdown(text: string): string {
  const lines = text
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, "").trim());
  const blocks: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    blocks.push(list.join("\n"));
    list = [];
  };
  for (const line of lines) {
    if (!line) {
      flush();
      continue;
    }
    if (/^(?:[\u2022\u00b7\u25aa\u25e6•●▪-]|\d+[.)])\s+/.test(line)) {
      if (/^\d+[.)]\s+/.test(line)) list.push(line.replace(/^(\d+)[.)]\s+/, "$1. "));
      else list.push(`- ${line.replace(/^(?:[\u2022\u00b7\u25aa\u25e6•●▪-])\s+/, "")}`);
      continue;
    }
    flush();
    blocks.push(line);
  }
  flush();
  return blocks.join("\n\n");
}

export async function extractLegacyDoc(file: File): Promise<{ markdown: string; warnings: string[] }> {
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
    throw new Error("Berkas ini DOCX. Gunakan ekstensi .docx.");
  }
  let body = "";
  let notes = "";
  try {
    const extractor = new WordExtractor();
    const doc = await extractor.extract(buffer);
    body = doc.getBody() ?? "";
    notes = `${doc.getFootnotes() ?? ""}\n${doc.getEndnotes() ?? ""}`.trim();
  } catch {
    throw new Error("DOC tidak bisa dibaca. Berkas mungkin rusak, kosong, atau terkunci.");
  }
  const parts = [plainToMarkdown(body)];
  const noteText = plainToMarkdown(notes);
  if (noteText) parts.push(`## Catatan\n\n${noteText}`);
  return {
    markdown: withTitle(file.name || "dokumen.doc", parts.filter(Boolean).join("\n\n")),
    warnings: ["Word lama (.doc) dikirim sekali untuk dibaca, lalu tidak disimpan. Gambar tidak ikut."],
  };
}
