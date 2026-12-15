export const NOTE_EXTENSIONS = [".md", ".markdown", ".txt", ".pdf", ".docx"];
export const NOTE_FORMATS = "Markdown、TXT、PDF、DOCX";

export interface NoteReference {
  title: string;
  text: string;
}

export interface LocalNote extends NoteReference {
  id: string;
  format: "Markdown" | "TXT" | "PDF" | "DOCX";
  source: "import" | "folder" | "answer";
}

export function supportedNote(name: string) {
  return NOTE_EXTENSIONS.some((suffix) => name.toLowerCase().endsWith(suffix));
}

async function pdfText(file: File) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;
  const loading = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    disableFontFace: true,
    useWorkerFetch: false,
  });
  try {
    const doc = await loading.promise;
    const pages: string[] = [];
    for (let index = 1; index <= doc.numPages; index++) {
      const page = await doc.getPage(index);
      const { items } = await page.getTextContent();
      pages.push(items.map((item) => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join(""));
      page.cleanup();
    }
    return pages.join("\n\n");
  } finally {
    await loading.destroy();
  }
}

async function wordText(file: File) {
  const { strFromU8, unzipSync } = await import("fflate");
  const name = "word/document.xml";
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => entry.name === name && entry.originalSize <= 24 * 1024 * 1024,
  });
  if (!entries[name]) throw new Error("无法读取 Word 正文");
  const xml = new DOMParser().parseFromString(strFromU8(entries[name]), "application/xml");
  const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  return Array.from(xml.getElementsByTagNameNS(ns, "p"), (paragraph) =>
    Array.from(paragraph.getElementsByTagNameNS(ns, "t"), (node) => node.textContent ?? "").join(""),
  ).join("\n");
}

export async function readNote(file: File, source: "import" | "folder"): Promise<LocalNote> {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (!supportedNote(file.name)) throw new Error("文件格式不受支持");
  if (file.size > 24 * 1024 * 1024) throw new Error("单个文件上限 24 MB");

  const content = ext === "pdf" ? await pdfText(file) : ext === "docx" ? await wordText(file) : await file.text();
  const text = content.replace(/\0/g, "").replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error(ext === "pdf" ? "没有可提取的文字，扫描件需要 OCR" : "正文为空");

  return {
    id: [source, file.name, file.size, file.lastModified].join(":"),
    title: file.name.replace(/\.[^.]+$/, "") || file.name,
    format: ext === "pdf" ? "PDF" : ext === "docx" ? "DOCX" : ext === "txt" ? "TXT" : "Markdown",
    source,
    text,
  };
}

function keywords(query: string) {
  return query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesNote(note: LocalNote, query: string) {
  const terms = keywords(query);
  if (!terms.length) return true;
  const searchable = note.title.toLocaleLowerCase() + "\n" + note.text.toLocaleLowerCase();
  return terms.every((term) => searchable.includes(term));
}

export function noteExcerpt(note: LocalNote, query: string, length = 1000) {
  const lowerText = note.text.toLocaleLowerCase();
  const hit = keywords(query).map((term) => lowerText.indexOf(term)).find((index) => index >= 0) ?? 0;
  const start = Math.max(0, hit - Math.floor(length / 5));
  const end = Math.min(note.text.length, start + length);
  return (start > 0 ? "…" : "") + note.text.slice(start, end).trim() + (end < note.text.length ? "…" : "");
}
