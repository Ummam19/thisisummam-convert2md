import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Download, Loader2, Moon, Sun } from "lucide-react";
import { MarkdownView } from "@/components/markdown-view";
import { convertToMarkdown } from "@/lib/convert";
import { bytesLabel, extensionOf, isSupported, SUPPORTED } from "@/lib/convert/shared";

type Theme = "dark" | "light";

function downloadName(filename: string): string {
  const base = filename.replace(/\.[^.]+$/u, "").replace(/[\\/:*?"<>|]/g, "").trim() || "lumina";
  return `${base}.md`;
}

function countWords(markdown: string): number {
  const text = markdown.trim();
  return text ? text.split(/\s+/).length : 0;
}

export function ConverterApp() {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const runRef = useRef(0);
  const [theme, setTheme] = useState<Theme>("dark");
  const [file, setFile] = useState<File | null>(null);
  const [markdown, setMarkdown] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [fileError, setFileError] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [hot, setHot] = useState(false);
  const [view, setView] = useState<"preview" | "raw">("preview");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("lumina-theme");
    const next: Theme = saved === "light" ? "light" : "dark";
    setTheme(next);
    document.documentElement.classList.toggle("light", next === "light");
  }, []);

  useEffect(() => {
    const prevent = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);

  function applyTheme(next: Theme) {
    setTheme(next);
    document.documentElement.classList.toggle("light", next === "light");
    localStorage.setItem("lumina-theme", next);
  }

  function takeFile(next: File | null) {
    runRef.current += 1;
    setBusy(false);
    setFile(next);
    setMarkdown("");
    setWarnings([]);
    setCopied(false);
    setStatus("");
    setError("");
    if (!next) {
      setFileError("");
      return;
    }
    const ext = extensionOf(next.name);
    if (!isSupported(ext)) {
      setFileError("Format ini belum didukung. Pilih salah satu jenis berkas di bawah.");
      return;
    }
    if (next.size <= 0) {
      setFileError("Berkas kosong.");
      return;
    }
    if (ext === "doc" && next.size > 4 * 1024 * 1024) {
      setFileError("Berkas .doc melebihi batas 4 MB.");
      return;
    }
    if (ext !== "doc" && next.size > 30 * 1024 * 1024) {
      setFileError("Berkas melebihi batas 30 MB.");
      return;
    }
    setFileError("");
  }

  async function convert() {
    if (!file || busy) return;
    const ext = extensionOf(file.name);
    if (!isSupported(ext)) {
      setError("Format ini belum didukung.");
      return;
    }
    const run = ++runRef.current;
    setBusy(true);
    setError("");
    setWarnings([]);
    setMarkdown("");
    setStatus("Menyiapkan berkas…");
    try {
      const result = await convertToMarkdown(file, (message) => {
        if (runRef.current === run) setStatus(message);
      });
      if (runRef.current !== run) return;
      setMarkdown(result.markdown);
      setWarnings(result.warnings);
      setStatus("");
      setView("preview");
    } catch (err) {
      if (runRef.current !== run) return;
      setError(err instanceof Error && err.message ? err.message : "Konversi gagal. Coba lagi.");
      setStatus("");
    } finally {
      if (runRef.current === run) setBusy(false);
    }
  }

  async function copyMarkdown() {
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Salin gagal. Pilih teks di tampilan Markdown, lalu salin manual.");
    }
  }

  function download() {
    if (!markdown || !file) return;
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = downloadName(file.name);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const ready = markdown.trim().length > 0 && !busy;
  const ext = file ? extensionOf(file.name).toUpperCase() : "";

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <h1 className="brand-name">thisisummam</h1>
          <p className="brand-sub">Ubah dokumen, slide, spreadsheet, dan data jadi Markdown.</p>
        </div>
        <div className="controls">
          <span className="convert-label">Output</span>
          <span className="format-btn is-active output-pill">MD</span>
          <div className="theme-switch" role="group" aria-label="Mode tampilan">
            <button
              type="button"
              className={theme === "dark" ? "theme-btn is-active" : "theme-btn"}
              aria-label="Mode gelap"
              aria-pressed={theme === "dark"}
              onClick={() => applyTheme("dark")}
            >
              <Moon size={18} strokeWidth={2.2} />
            </button>
            <button
              type="button"
              className={theme === "light" ? "theme-btn is-active" : "theme-btn"}
              aria-label="Mode terang"
              aria-pressed={theme === "light"}
              onClick={() => applyTheme("light")}
            >
              <Sun size={18} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      </header>

      <section className="stage">
        <div className="panel">
          <div
            className={hot ? "dropzone is-hot" : "dropzone"}
            onDragEnter={(event) => {
              event.preventDefault();
              setHot(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setHot(true);
            }}
            onDragLeave={() => setHot(false)}
            onDrop={(event) => {
              event.preventDefault();
              setHot(false);
              takeFile(event.dataTransfer.files?.[0] ?? null);
            }}
          >
            <input
              id={inputId}
              ref={inputRef}
              className="file-input"
              type="file"
              accept={SUPPORTED.map((item) => `.${item}`).join(",")}
              onChange={(event) => {
                takeFile(event.target.files?.[0] ?? null);
                event.target.value = "";
              }}
            />
            <label htmlFor={inputId} className="drop-hit">
              <span className="file-glyph" aria-hidden="true">
                <svg viewBox="0 0 74 78" width="74" height="78" fill="none">
                  <path
                    d="M16 6.5h28.5L62 24.2V68a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V12.5a6 6 0 0 1 6-6Z"
                    stroke="currentColor"
                    strokeWidth="2.4"
                  />
                  <path d="M44 7.2V22a4 4 0 0 0 4 4h14.2" stroke="currentColor" strokeWidth="2.4" />
                  <path d="M22 40h28M22 50h20" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
                <span className="plus-badge">
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                    <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </span>
              </span>
              {file ? (
                <>
                  <p className="drop-title">{file.name}</p>
                  <p className="file-meta">
                    {ext || "BERKAS"} · {bytesLabel(file.size)}
                  </p>
                  <p className="browse-line">Ganti berkas</p>
                </>
              ) : (
                <>
                  <p className="drop-title">Tarik berkas ke sini</p>
                  <p className="browse-line">atau pilih dari perangkat</p>
                  <p className="file-meta">Maks. 30 MB · Word lama .doc maks. 4 MB</p>
                </>
              )}
            </label>
            {file ? (
              <button type="button" className="text-btn" onClick={() => takeFile(null)}>
                Hapus
              </button>
            ) : null}
          </div>
        </div>

        <div className="panel">
          <div className={markdown ? "output has-result" : busy ? "output is-busy" : "output"}>
            {markdown ? (
              <>
                <div className="output-bar">
                  <div className="format-switch" role="tablist" aria-label="Tampilan hasil">
                    <button
                      type="button"
                      className={view === "preview" ? "format-btn is-active" : "format-btn"}
                      role="tab"
                      aria-selected={view === "preview"}
                      onClick={() => setView("preview")}
                    >
                      Pratinjau
                    </button>
                    <button
                      type="button"
                      className={view === "raw" ? "format-btn is-active" : "format-btn"}
                      role="tab"
                      aria-selected={view === "raw"}
                      onClick={() => setView("raw")}
                    >
                      Markdown
                    </button>
                  </div>
                  <button type="button" className="text-btn" onClick={() => void copyMarkdown()}>
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {copied ? "Tersalin" : "Salin"}
                  </button>
                </div>
                <p className="output-stats">
                  {countWords(markdown).toLocaleString("id-ID")} kata · {markdown.length.toLocaleString("id-ID")} karakter
                  {file ? ` · ${downloadName(file.name)}` : ""}
                </p>
                {warnings.length ? <p className="output-warn">{warnings.join(" ")}</p> : null}
                <div className="md-frame">
                  {view === "preview" ? (
                    <MarkdownView source={markdown} />
                  ) : (
                    <textarea
                      className="md-raw"
                      value={markdown}
                      spellCheck={false}
                      aria-label="Markdown hasil konversi"
                      onChange={(event) => setMarkdown(event.target.value)}
                    />
                  )}
                </div>
              </>
            ) : (
              <>
                <h2 className="output-title">Markdown</h2>
                <div className="output-marks" aria-hidden="true">
                  <span className="format-mark">{ext || "FILE"}</span>
                  <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                    <path d="M5 14h16M15 8l6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="format-mark">MD</span>
                </div>
                <p className={error || fileError ? "output-caption is-error" : "output-caption"} role="status">
                  {error || fileError || status || "Hasil Markdown muncul di sini."}
                </p>
              </>
            )}
          </div>
        </div>
      </section>

      {error && markdown ? (
        <p className="output-caption is-error banner-note" role="status">
          {error}
        </p>
      ) : null}

      <div className="actions">
        <button
          type="button"
          className={busy ? "action action-convert is-busy" : "action action-convert"}
          disabled={!file || busy || !!fileError}
          onClick={() => void convert()}
        >
          {busy ? <Loader2 className="spin" size={20} /> : null}
          {busy ? "Mengubah" : "Konversi"}
        </button>
        <button
          type="button"
          className={ready ? "action action-download is-ready" : "action action-download"}
          disabled={!ready}
          onClick={download}
        >
          <Download size={20} />
          Unduh .md
        </button>
      </div>

      <p className="support-line">
        <span>Format</span>
        {SUPPORTED.map((item) => item.toUpperCase()).join(" · ")}
      </p>
      <p className="privacy-line">
        Hampir semua berkas diolah di browser dan tidak diunggah. Word lama (.doc) dikirim sekali untuk dibaca, lalu tidak disimpan.
      </p>
    </main>
  );
}
