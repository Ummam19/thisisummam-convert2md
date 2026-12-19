import { htmlToMarkdown } from "@/lib/convert/html-md";
import { withTitle } from "@/lib/convert/shared";

export async function docxToMarkdown(data: ArrayBuffer, filename: string): Promise<{ markdown: string; warnings: string[] }> {
  const mod = await import("mammoth");
  const mammoth = mod.default ?? mod;
  let result: { value: string };
  try {
    result = await mammoth.convertToHtml({ arrayBuffer: data }, { ignoreEmptyParagraphs: true });
  } catch {
    throw new Error("DOCX tidak bisa dibaca. Berkas mungkin rusak atau terkunci.");
  }
  const markdown = await htmlToMarkdown(result.value || "");
  return { markdown: withTitle(filename, markdown), warnings: [] };
}
