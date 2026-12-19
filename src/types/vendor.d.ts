declare module "turndown" {
  export default class TurndownService {
    constructor(options?: Record<string, unknown>);
    use(plugin: (service: TurndownService) => void): this;
    addRule(
      key: string,
      rule: {
        filter: string | string[] | ((node: HTMLElement) => boolean);
        replacement: (content: string, node: HTMLElement) => string;
      },
    ): this;
    turndown(html: string): string;
  }
}

declare module "turndown-plugin-gfm" {
  export function gfm(service: {
    use: (plugins: Array<(service: unknown) => void>) => void;
  }): void;
}

declare module "word-extractor" {
  export default class WordExtractor {
    extract(source: Buffer): Promise<{
      getBody(): string;
      getFootnotes(): string;
      getEndnotes(): string;
    }>;
  }
}

declare module "pdfjs-dist/build/pdf.worker.min.mjs?url" {
  const src: string;
  export default src;
}
