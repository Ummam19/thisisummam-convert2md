import { docxToMarkdown } from "@/lib/convert/docx";
import { convertLegacyDoc } from "@/lib/convert/legacy-doc.functions";
import { epubToMarkdown, odpToMarkdown, odtToMarkdown, pptxToMarkdown } from "@/lib/convert/packages";
import { pdfToMarkdown } from "@/lib/convert/pdf";
import { pptToMarkdown } from "@/lib/convert/ppt";
import { capMarkdown, extensionOf, isSupported, MAX_BYTES, sniff, type Kind } from "@/lib/convert/shared";
import { sheetsToMarkdown } from "@/lib/convert/sheets";
import {
  csvToMarkdown,
  emlToMarkdown,
  htmlFileToMarkdown,
  jsonToMarkdown,
  rtfToMarkdown,
  txtToMarkdown,
  xmlToMarkdown,
} from "@/lib/convert/text-formats";

export type ConvertOutcome = { markdown: string; warnings: string[] };

function friendly(error: unknown, fallback: string): Error {
  if (error instanceof Error) {
    const message = error.message.trim();
    if (
      message &&
      message.length < 220 &&
      /gagal|tidak|berkas|melebihi|terkunci|kosong|didukung|rusak|terpotong|valid|dikirim|ocr|pindaian|kata sandi|xml|json/i.test(
        message,
      )
    ) {
      return error;
    }
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
      return new Error("Word lama (.doc) butuh koneksi singkat. Coba lagi.");
    }
  }
  return new Error(fallback);
}

async function convertLegacy(file: File): Promise<ConvertOutcome> {
  const form = new FormData();
  form.append("file", file, file.name);
  return convertLegacyDoc({ data: form });
}

export async function convertToMarkdown(
  file: File,
  onProgress?: (message: string) => void,
): Promise<ConvertOutcome> {
  const ext = extensionOf(file.name);
  if (!isSupported(ext)) throw new Error("Format ini belum didukung.");
  if (file.size <= 0) throw new Error("Berkas kosong.");
  if (ext === "doc" && file.size > 4 * 1024 * 1024) throw new Error("Berkas .doc melebihi batas 4 MB.");
  if (ext !== "doc" && file.size > MAX_BYTES) throw new Error("Berkas melebihi batas 30 MB.");

  onProgress?.("Membaca berkas…");
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const kind: Kind = sniff(head);
  try {
    let outcome: ConvertOutcome;
    if (ext === "pdf") {
      if (kind !== "pdf") throw new Error("Berkas ini bukan PDF yang valid.");
      onProgress?.("Membaca PDF…");
      outcome = await pdfToMarkdown(await file.arrayBuffer(), file.name, onProgress);
    } else if ((ext === "doc" || ext === "docx") && (ext === "doc" ? kind !== "zip" : kind === "ole")) {
      onProgress?.("Membaca Word lama…");
      outcome = await convertLegacy(file);
    } else if (ext === "docx" || (ext === "doc" && kind === "zip")) {
      onProgress?.("Membaca DOCX…");
      outcome = await docxToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "ppt" || (ext === "pptx" && kind === "ole")) {
      onProgress?.("Membaca PPT…");
      outcome = pptToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "pptx") {
      onProgress?.("Membaca PPTX…");
      outcome = await pptxToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "odt") {
      outcome = await odtToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "odp") {
      outcome = await odpToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "epub") {
      onProgress?.("Membaca EPUB…");
      outcome = await epubToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "csv") {
      outcome = await csvToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "xls" || ext === "xlsx" || ext === "ods") {
      onProgress?.("Membaca spreadsheet…");
      outcome = await sheetsToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "json") {
      outcome = jsonToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "xml") {
      outcome = await xmlToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "html" || ext === "htm") {
      outcome = await htmlFileToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "rtf" || (ext === "txt" && kind === "rtf")) {
      outcome = rtfToMarkdown(await file.arrayBuffer(), file.name);
    } else if (ext === "eml") {
      outcome = await emlToMarkdown(await file.arrayBuffer(), file.name);
    } else {
      outcome = txtToMarkdown(await file.arrayBuffer(), file.name);
    }
    const capped = capMarkdown(outcome.markdown);
    const warnings = [...outcome.warnings];
    if (capped.truncated) warnings.push("Hasil dipotong karena terlalu panjang.");
    return { markdown: capped.markdown, warnings };
  } catch (error) {
    throw friendly(error, "Konversi gagal. Berkas mungkin rusak, terkunci, atau tidak berisi teks.");
  }
}
