import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PDF_FONT_FALLBACK,
  PDF_FONT_FAMILY,
  arrayBufferToBase64,
  isTrueType,
  loadPdfFont,
  resetPdfFontCacheForTests,
  shapeDevanagariForPdf,
  shapePdfText,
  type PdfFontDoc,
} from "./pdf-font";

describe("shapeDevanagariForPdf (i-matra reordering for jsPDF)", () => {
  it("moves ि before its consonant so words read correctly", () => {
    expect(shapeDevanagariForPdf("शिक्षण शुल्क")).toBe("िशक्षण शुल्क");
    expect(shapeDevanagariForPdf("विद्यार्थी")).toBe("िवद्यार्थी");
    expect(shapeDevanagariForPdf("परीक्षा तालिका")).toBe("परीक्षा तािलका");
    expect(shapeDevanagariForPdf("गणित, विज्ञान")).toBe("गिणत, िवज्ञान");
    expect(shapeDevanagariForPdf("किताब")).toBe("िकताब");
  });

  it("moves ि before a whole conjunct cluster, not just one consonant", () => {
    // क्षितिज = क ् ष ि त ि ज -> ि क ् ष ि त ज (escapes: visual order
    // literals are too easy to mistype for reordered matras)
    expect(shapeDevanagariForPdf("क्षितिज")).toBe(
      "\u093F\u0915\u094D\u0937\u093F\u0924\u091C"
    );
  });

  it("leaves Latin, digits, and ि-free Devanagari untouched", () => {
    expect(shapeDevanagariForPdf("Fee Payment Receipt Rs. 1,500")).toBe(
      "Fee Payment Receipt Rs. 1,500"
    );
    expect(shapeDevanagariForPdf("आरव शर्मा")).toBe("आरव शर्मा");
    expect(shapeDevanagariForPdf("")).toBe("");
  });

  it("shapePdfText only shapes when the Devanagari font is in use", () => {
    expect(shapePdfText("शिक्षण", PDF_FONT_FAMILY)).toBe("िशक्षण");
    expect(shapePdfText("शिक्षण", PDF_FONT_FALLBACK)).toBe("शिक्षण");
  });
});

describe("font byte helpers", () => {
  it("arrayBufferToBase64 round-trips, including multi-chunk buffers", () => {
    const bytes = new Uint8Array(100_000); // > 32 KB chunk, like a real TTF
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    const decoded = Uint8Array.from(atob(arrayBufferToBase64(bytes.buffer)), (c) =>
      c.charCodeAt(0)
    );
    expect(decoded).toEqual(bytes);
  });

  it("isTrueType accepts TTF magic and rejects other data", () => {
    const ttf = new Uint8Array([0x00, 0x01, 0x00, 0x00, 1, 2, 3, 4]);
    expect(isTrueType(ttf.buffer)).toBe(true);
    const woff2 = new TextEncoder().encode("wOF2....");
    expect(isTrueType(woff2.buffer as ArrayBuffer)).toBe(false);
    expect(isTrueType(new ArrayBuffer(0))).toBe(false);
  });
});

function fakeDoc(): PdfFontDoc & { fonts: string[]; files: string[] } {
  const fonts: string[] = [];
  const files: string[] = [];
  return {
    fonts,
    files,
    addFileToVFS: (filename) => files.push(filename),
    addFont: (_filename, fontName, fontStyle) => fonts.push(`${fontName}:${fontStyle}`),
  };
}

function ttfResponse(): Response {
  const bytes = new Uint8Array([0x00, 0x01, 0x00, 0x00, 9, 9, 9, 9]);
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => bytes.buffer,
  } as Response;
}

describe("loadPdfFont", () => {
  beforeEach(() => resetPdfFontCacheForTests());

  it("registers normal/bold/italic/bolditalic and returns the family", async () => {
    const doc = fakeDoc();
    const fetchFn = vi.fn(async () => ttfResponse());
    await expect(loadPdfFont(doc, fetchFn)).resolves.toBe(PDF_FONT_FAMILY);
    expect(fetchFn).toHaveBeenCalledTimes(2); // regular + bold
    expect(doc.files).toHaveLength(2);
    expect(doc.fonts).toEqual([
      `${PDF_FONT_FAMILY}:normal`,
      `${PDF_FONT_FAMILY}:bold`,
      `${PDF_FONT_FAMILY}:italic`,
      `${PDF_FONT_FAMILY}:bolditalic`,
    ]);
  });

  it("caches fetched fonts across documents (no refetch)", async () => {
    const fetchFn = vi.fn(async () => ttfResponse());
    await loadPdfFont(fakeDoc(), fetchFn);
    const doc2 = fakeDoc();
    await expect(loadPdfFont(doc2, fetchFn)).resolves.toBe(PDF_FONT_FAMILY);
    expect(fetchFn).toHaveBeenCalledTimes(2); // still just the first pair
    expect(doc2.fonts).toHaveLength(4); // but registered on the new doc
  });

  it("falls back to helvetica when fetch fails, and retries next time", async () => {
    const failing = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(loadPdfFont(fakeDoc(), failing)).resolves.toBe(PDF_FONT_FALLBACK);
    // Failure must not be cached: a later export (back online) succeeds.
    const working = vi.fn(async () => ttfResponse());
    await expect(loadPdfFont(fakeDoc(), working)).resolves.toBe(PDF_FONT_FAMILY);
  });

  it("falls back on HTTP error and on non-TTF (e.g. woff2) responses", async () => {
    const httpError = vi.fn(
      async () => ({ ok: false, status: 404 }) as Response
    );
    await expect(loadPdfFont(fakeDoc(), httpError)).resolves.toBe(PDF_FONT_FALLBACK);

    const woff2 = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          arrayBuffer: async () =>
            new TextEncoder().encode("wOF2....").buffer as ArrayBuffer,
        }) as Response
    );
    await expect(loadPdfFont(fakeDoc(), woff2)).resolves.toBe(PDF_FONT_FALLBACK);
  });

  it("falls back if jsPDF registration throws", async () => {
    const doc: PdfFontDoc = {
      addFileToVFS: () => undefined,
      addFont: () => {
        throw new Error("bad font");
      },
    };
    await expect(loadPdfFont(doc, async () => ttfResponse())).resolves.toBe(
      PDF_FONT_FALLBACK
    );
  });
});
