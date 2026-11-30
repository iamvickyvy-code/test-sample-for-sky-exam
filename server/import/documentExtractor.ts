import path from 'path';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import { GoogleGenAI } from '@google/genai';

const GEMINI_MODEL = 'gemini-4-hydrogen';

export interface ExtractedDocumentResult {
  fileName: string;
  fileSize: number;
  format: 'txt' | 'doc' | 'docx' | 'pdf' | 'unknown';
  text: string;
  pageCount: number;
  usedScannedFallback: boolean;
  warnings: string[];
  error?: string;
}

function normalizeLineEndings(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

function getGeminiFallbackClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function extractPdfWithPdfJs(buffer: Buffer): Promise<{ text: string; pageCount: number }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;
  const pageChunks: string[] = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();

    interface PositionedItem {
      str: string;
      x: number;
      y: number;
      width: number;
      hasEOL: boolean;
    }

    const items: PositionedItem[] = [];
    for (const rawItem of textContent.items) {
      if (!rawItem || typeof rawItem !== 'object' || !('str' in rawItem)) continue;
      const item = rawItem as {
        str?: string;
        transform?: number[];
        width?: number;
        hasEOL?: boolean;
      };
      const str = typeof item.str === 'string' ? item.str : '';
      if (!str && !item.hasEOL) continue;
      const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
      items.push({
        str,
        x: Number(transform[4] || 0),
        y: Number(transform[5] || 0),
        width: Number(item.width || 0),
        hasEOL: Boolean(item.hasEOL),
      });
    }

    // Group items into visual lines by Y coordinate (top-to-bottom), then left-to-right by X
    const lines: Array<{ y: number; items: PositionedItem[] }> = [];
    const Y_TOLERANCE = 3.5;

    for (const item of items) {
      let targetLine = lines.find((l) => Math.abs(l.y - item.y) <= Y_TOLERANCE);
      if (!targetLine) {
        targetLine = { y: item.y, items: [] };
        lines.push(targetLine);
      }
      targetLine.items.push(item);
    }

    lines.sort((a, b) => b.y - a.y);

    const renderedLines: string[] = [];
    let prevY: number | null = null;
    for (const line of lines) {
      if (prevY !== null && prevY - line.y > 22) {
        renderedLines.push('');
      }
      prevY = line.y;

      line.items.sort((a, b) => a.x - b.x);
      let lineStr = '';
      let prevRight: number | null = null;
      for (const seg of line.items) {
        if (!seg.str) continue;
        if (prevRight !== null) {
          const gap = seg.x - prevRight;
          if (gap > 2.5 && !lineStr.endsWith(' ') && !seg.str.startsWith(' ')) {
            lineStr += gap > 18 ? '   ' : ' ';
          }
        }
        lineStr += seg.str;
        prevRight = seg.x + Math.max(seg.width, seg.str.length * 4);
      }
      const trimmed = lineStr.trimEnd();
      if (trimmed.length > 0) {
        renderedLines.push(trimmed);
      }
    }

    pageChunks.push(`[[PAGE:${pageNum}]]\n${renderedLines.join('\n')}`);
  }

  try {
    if (typeof pdfDoc.cleanup === 'function') {
      await pdfDoc.cleanup();
    }
    if (typeof loadingTask.destroy === 'function') {
      await loadingTask.destroy();
    }
  } catch {
    // Non-fatal cleanup error after text extraction succeeded
  }
  return {
    text: normalizeLineEndings(pageChunks.join('\n\n')),
    pageCount,
  };
}

async function extractScannedPdfWithGeminiFallback(buffer: Buffer): Promise<string> {
  const ai = getGeminiFallbackClient();
  if (!ai) {
    throw new Error(
      'This PDF appears to be scanned or image-only (no extractable text layer) and the internal document recognition fallback is not configured.'
    );
  }

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: 'application/pdf',
              data: buffer.toString('base64'),
            },
          },
          {
            text: [
              'Transcribe all visible text from this PDF document verbatim in exact reading order.',
              'Insert a marker line [[PAGE:1]], [[PAGE:2]], etc. at the start of each page.',
              'Preserve all question numbers, question statements, options (A/B/C/D or 1/2/3/4), answer keys, and explanations exactly as printed.',
              'CRITICAL: Do NOT invent, guess, alter, or add any answers, options, or explanations that are not explicitly visible in the document. Output plain transcribed text only without markdown fences.',
            ].join('\n'),
          },
        ],
      },
    ],
  });

  const text = normalizeLineEndings((response.text || '').trim());
  return text.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '').trim();
}

export async function extractDocumentText(file: {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}): Promise<ExtractedDocumentResult> {
  const fileName = file.originalname || 'document';
  const fileSize = file.size || file.buffer.length;
  const ext = path.extname(fileName).toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();
  const warnings: string[] = [];

  try {
    // 1. TXT
    if (ext === '.txt' || mime === 'text/plain') {
      const text = normalizeLineEndings(file.buffer.toString('utf-8')).trim();
      if (!text) {
        return {
          fileName,
          fileSize,
          format: 'txt',
          text: '',
          pageCount: 1,
          usedScannedFallback: false,
          warnings,
          error: 'The uploaded TXT file is empty.',
        };
      }
      return {
        fileName,
        fileSize,
        format: 'txt',
        text,
        pageCount: 1,
        usedScannedFallback: false,
        warnings,
      };
    }

    // 2. DOCX
    if (
      ext === '.docx' ||
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      const text = normalizeLineEndings(result.value || '').trim();
      if (!text) {
        return {
          fileName,
          fileSize,
          format: 'docx',
          text: '',
          pageCount: 1,
          usedScannedFallback: false,
          warnings,
          error: 'Could not extract readable text from this DOCX file.',
        };
      }
      return {
        fileName,
        fileSize,
        format: 'docx',
        text,
        pageCount: 1,
        usedScannedFallback: false,
        warnings,
      };
    }

    // 3. Legacy DOC (Word 97-2003 OLE2 binary)
    if (ext === '.doc' || mime === 'application/msword') {
      const extractor = new WordExtractor();
      const extracted = await extractor.extract(file.buffer);
      const body = extracted.getBody() || '';
      const headers = extracted.getHeaders({ includeFooters: true }) || '';
      const combined = normalizeLineEndings(body.trim() ? body : headers).trim();
      if (!combined) {
        return {
          fileName,
          fileSize,
          format: 'doc',
          text: '',
          pageCount: 1,
          usedScannedFallback: false,
          warnings,
          error:
            'No readable text found in this legacy .DOC document. If it is saved as RTF or encrypted, re-save as .DOCX or .PDF and retry.',
        };
      }
      return {
        fileName,
        fileSize,
        format: 'doc',
        text: combined,
        pageCount: 1,
        usedScannedFallback: false,
        warnings,
      };
    }

    // 4. PDF (Native PDF.js extraction + silent internal fallback for scanned/image-only PDFs)
    if (ext === '.pdf' || mime === 'application/pdf') {
      let nativeText = '';
      let pageCount = 1;
      try {
        const pdfRes = await extractPdfWithPdfJs(file.buffer);
        nativeText = pdfRes.text;
        pageCount = Math.max(1, pdfRes.pageCount);
      } catch (pdfErr: unknown) {
        const msg = pdfErr instanceof Error ? pdfErr.message : String(pdfErr);
        if (/password/i.test(msg)) {
          return {
            fileName,
            fileSize,
            format: 'pdf',
            text: '',
            pageCount: 0,
            usedScannedFallback: false,
            warnings,
            error: 'This PDF is password-protected. Unlock it before importing.',
          };
        }
        warnings.push('Native PDF text extraction encountered structural issues; attempting fallback reader.');
      }

      const meaningfulChars = nativeText.replace(/\[\[PAGE:\d+\]\]/g, '').replace(/\s+/g, '').length;
      const charsPerPage = meaningfulChars / Math.max(1, pageCount);
      const isLikelyScanned = meaningfulChars < 40 || (charsPerPage < 18 && meaningfulChars < 150);

      if (!isLikelyScanned) {
        return {
          fileName,
          fileSize,
          format: 'pdf',
          text: nativeText,
          pageCount,
          usedScannedFallback: false,
          warnings,
        };
      }

      // Silent internal fallback for scanned / image-only PDFs
      try {
        const transcribed = await extractScannedPdfWithGeminiFallback(file.buffer);
        if (!transcribed) {
          return {
            fileName,
            fileSize,
            format: 'pdf',
            text: '',
            pageCount,
            usedScannedFallback: true,
            warnings,
            error: 'Unable to extract readable text from this scanned PDF.',
          };
        }
        warnings.push(
          'Scanned/image-only PDF detected — document text was automatically recognized via internal fallback. Please review every extracted item carefully.'
        );
        return {
          fileName,
          fileSize,
          format: 'pdf',
          text: transcribed,
          pageCount,
          usedScannedFallback: true,
          warnings,
        };
      } catch (fallbackErr: unknown) {
        return {
          fileName,
          fileSize,
          format: 'pdf',
          text: nativeText,
          pageCount,
          usedScannedFallback: true,
          warnings,
          error:
            fallbackErr instanceof Error
              ? fallbackErr.message
              : 'Unable to read scanned PDF text.',
        };
      }
    }

    return {
      fileName,
      fileSize,
      format: 'unknown',
      text: '',
      pageCount: 0,
      usedScannedFallback: false,
      warnings,
      error: `Unsupported file format "${ext || mime}". Allowed formats: .TXT, .DOC, .DOCX, .PDF.`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error reading document.';
    return {
      fileName,
      fileSize,
      format:
        ext === '.txt' || ext === '.doc' || ext === '.docx' || ext === '.pdf'
          ? (ext.slice(1) as 'txt' | 'doc' | 'docx' | 'pdf')
          : 'unknown',
      text: '',
      pageCount: 0,
      usedScannedFallback: false,
      warnings,
      error: `Could not process "${fileName}": ${message}`,
    };
  }
}
