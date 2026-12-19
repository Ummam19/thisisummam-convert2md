import type TurndownService from "turndown";

let servicePromise: Promise<TurndownService> | null = null;

function promoteTableHeaders(html: string): string {
  if (typeof DOMParser === "undefined") return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const table of doc.querySelectorAll("table")) {
    if (table.querySelector("th")) continue;
    const row = table.querySelector("tr");
    if (!row) continue;
    for (const cell of [...row.children]) {
      if (cell.tagName !== "TD") continue;
      const th = doc.createElement("th");
      th.innerHTML = cell.innerHTML;
      cell.replaceWith(th);
    }
  }
  return doc.body?.innerHTML || html;
}

async function service(): Promise<TurndownService> {
  if (!servicePromise) {
    servicePromise = (async () => {
      const tdMod = await import("turndown");
      const gfmMod = await import("turndown-plugin-gfm");
      const Ctor = tdMod.default;
      const td = new Ctor({
        headingStyle: "atx",
        codeBlockStyle: "fenced",
        bulletListMarker: "-",
        emDelimiter: "*",
      });
      td.use(gfmMod.gfm);
      td.addRule("dropImage", {
        filter: "img",
        replacement: (_content, node) => {
          const alt = node.getAttribute("alt")?.trim() ?? "";
          return alt ? `*(gambar: ${alt})*` : "";
        },
      });
      return td;
    })();
  }
  return servicePromise;
}

export async function htmlToMarkdown(html: string): Promise<string> {
  const cleaned = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  const prepared = promoteTableHeaders(cleaned);
  const td = await service();
  return td
    .turndown(prepared)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
