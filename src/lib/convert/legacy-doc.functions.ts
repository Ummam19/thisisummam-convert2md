import { createServerFn } from "@tanstack/react-start";
import { extractLegacyDoc } from "@/lib/convert/legacy-doc.server";
import { MAX_DOC_BYTES } from "@/lib/convert/shared";

export const convertLegacyDoc = createServerFn({ method: "POST" })
  .validator((data: FormData) => {
    if (!(data instanceof FormData)) throw new Error("Berkas .doc tidak valid.");
    const file = data.get("file");
    if (!(file instanceof File)) throw new Error("Berkas .doc tidak ditemukan.");
    if (file.size <= 0) throw new Error("Berkas kosong.");
    if (file.size > MAX_DOC_BYTES) throw new Error("Berkas .doc melebihi batas 4 MB.");
    return { file };
  })
  .handler(async ({ data }) => extractLegacyDoc(data.file));
