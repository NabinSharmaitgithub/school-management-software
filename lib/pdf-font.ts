/**
 * Devanagari-capable font for jsPDF documents.
 *
 * jsPDF's built-in helvetica has no Devanagari glyphs, so Nepali student /
 * fee-item / school names (e.g. आरव शर्मा, शिक्षण शुल्क) garble in PDFs.
 * This helper registers Noto Sans Devanagari (regular + bold) on a jsPDF
 * document so those names render, and falls back to helvetica — PDF still
 * downloads — if the font cannot be loaded (offline, blocked, bad data).
 *
 * Why fetch at runtime instead of self-hosting?
 * The static TTFs are ~215 KB each. Our Vercel deploy uploads source files
 * individually with a ~70 KB/file practical limit, so committing the font
 * (binary in public/ or base64 in a .ts file) would break deploys. The app
 * already loads Noto Sans Devanagari from Google Fonts for the UI
 * (app/layout.tsx); these are the same family's static TTF instances from
 * fonts.gstatic.com (CORS: `Access-Control-Allow-Origin: *`). jsPDF needs
 * TTF — the woff2 files the CSS API serves to modern browsers do not work
 * with addFileToVFS/addFont. The URLs below are the `format('truetype')`
 * srcs from https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;700
 * (fetched without a woff2-capable UA). If Google ever retires the pinned
 * version, refresh the URLs from that CSS; until then the helvetica
 * fallback keeps downloads working. Fetched bytes are cached for the
 * session, and gstatic serves them with long-lived HTTP caching, so this
 * is a one-time ~430 KB download per browser, only when a PDF is exported.
 *
 * CSP: fetch() is governed by connect-src, so middleware.ts allows
 * https://fonts.gstatic.com there (font-src already allowed it for the UI).
 *
 * Shaping limitation: jsPDF does no complex-text shaping. We reorder the
 * i-matra (ि, U+093F) before its consonant cluster — the one reordering
 * that changes how a word reads (शिक्षण, विद्यार्थी, तालिका) — via
 * shapePdfText(). Conjuncts (क्ष, त्र, ज्ञ, श्री, र् in शर्मा) render with a
 * visible halant instead of a ligature: readable and unambiguous, but not
 * typeset-perfect. True shaping would need HarfBuzz or canvas-rendered
 * text (which is why report cards, rendered via html2canvas, already look
 * perfect and do not use this helper).
 */

export const PDF_FONT_FAMILY = "NotoSansDevanagari";
export const PDF_FONT_FALLBACK = "helvetica";

const FONT_FILES = [
  {
    file: "NotoSansDevanagari-Regular.ttf",
    style: "normal",
    url: "https://fonts.gstatic.com/s/notosansdevanagari/v33/TuGoUUFzXI5FBtUq5a8bjKYTZjtRU6Sgv3NaV_SNmI0b8QQCQmHn6B2OHjbL_08AlXQly-A.ttf",
  },
  {
    file: "NotoSansDevanagari-Bold.ttf",
    style: "bold",
    url: "https://fonts.gstatic.com/s/notosansdevanagari/v33/TuGoUUFzXI5FBtUq5a8bjKYTZjtRU6Sgv3NaV_SNmI0b8QQCQmHn6B2OHjbL_08AlZMiy-A.ttf",
  },
] as const;

/** Minimal structural slice of jsPDF this helper needs (keeps it testable). */
export interface PdfFontDoc {
  addFileToVFS(filename: string, filecontent: string): unknown;
  addFont(filename: string, fontName: string, fontStyle: string): unknown;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Move the i-matra (ि U+093F) before the consonant cluster it belongs to.
 * In logical (typed) order शिक्षण is श + ि + क् + ष + ण, but ि is drawn
 * before its consonant; jsPDF draws glyphs in string order, so without
 * this the matra lands after the consonant and the word reads wrong.
 * No-op for text without ि (including all Latin text).
 *
 * Note: this makes the *visual* order correct; text extracted from the
 * PDF (copy/paste, pdftotext) will show ि in visual position.
 */
const I_MATRA_RE = /([\u0915-\u0939\u0958-\u095F](?:\u094D[\u0915-\u0939\u0958-\u095F])*)\u093F/g;

export function shapeDevanagariForPdf(text: string): string {
  return text.replace(I_MATRA_RE, "\u093F$1");
}

/** Shape `text` for drawing only when the Devanagari font is in use. */
export function shapePdfText(text: string, fontFamily: string): string {
  return fontFamily === PDF_FONT_FAMILY ? shapeDevanagariForPdf(text) : text;
}

/** Chunked base64 (String.fromCharCode on 215 KB at once can overflow). */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** TrueType magic: 0x00010000, or 'true'/'ttcf' for some collections. */
export function isTrueType(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false;
  const v = new DataView(buffer);
  const magic = v.getUint32(0);
  return magic === 0x00010000 || magic === 0x74727565 || magic === 0x74746366;
}

// Session cache: base64 per file, shared across documents/exports.
// Failures are NOT cached, so a later export retries (e.g. back online).
let cachedFonts: Promise<string[]> | null = null;

async function fetchFonts(fetchFn: FetchFn): Promise<string[]> {
  return Promise.all(
    FONT_FILES.map(async ({ url }) => {
      const res = await fetchFn(url, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`font fetch ${res.status}`);
      const buffer = await res.arrayBuffer();
      if (!isTrueType(buffer)) throw new Error("font response is not a TTF");
      return arrayBufferToBase64(buffer);
    })
  );
}

/**
 * Register Noto Sans Devanagari (normal/bold; italic mapped to upright —
 * the family has no italic) on `doc` and return the family name to pass to
 * doc.setFont / autoTable styles. Never throws: on any failure returns
 * "helvetica" so the PDF still downloads (Devanagari will garble, as
 * before this helper existed, rather than the export failing outright).
 */
export async function loadPdfFont(
  doc: PdfFontDoc,
  fetchFn: FetchFn = (url, init) => fetch(url, init)
): Promise<string> {
  try {
    if (!cachedFonts) {
      cachedFonts = fetchFonts(fetchFn).catch((err) => {
        cachedFonts = null; // don't cache failure; retry next export
        throw err;
      });
    }
    const base64Fonts = await cachedFonts;
    FONT_FILES.forEach(({ file, style }, i) => {
      doc.addFileToVFS(file, base64Fonts[i]);
      doc.addFont(file, PDF_FONT_FAMILY, style);
    });
    // No true italic in this family; map italic styles to upright so
    // setFont(family, "italic") doesn't throw / silently switch fonts.
    doc.addFont(FONT_FILES[0].file, PDF_FONT_FAMILY, "italic");
    doc.addFont(FONT_FILES[1].file, PDF_FONT_FAMILY, "bolditalic");
    return PDF_FONT_FAMILY;
  } catch {
    return PDF_FONT_FALLBACK;
  }
}

/** Test-only: clear the session cache between cases. */
export function resetPdfFontCacheForTests(): void {
  cachedFonts = null;
}
