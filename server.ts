import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import mammoth from 'mammoth';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { getApp, getApps, initializeApp as initAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { extractDocumentText } from './server/import/documentExtractor.ts';
import { parseQuestionsFromDocument } from './server/import/mcqDocumentParser.ts';
import {
  flagDuplicatesInImportBatch,
  type ExistingQuestionRef,
} from './server/import/duplicateDetector.ts';
import type {
  ExtractedImportQuestion,
  ImportFileReport,
  LicenseCategory,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const SUPER_ADMIN_EMAIL = 'iamvicky.vy@gmail.com';
const GEMINI_MODEL = 'gemini-4-hydrogen';

const app = express();
app.use(express.json({ limit: '12mb' }));

const uploadImportFiles = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 10 },
});

// Initialize Firebase Admin SDK strictly for ID Token Verification (zero IAM needed)
function getFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
    if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
      return parsed.projectId;
    }
  } catch {
    // ignore
  }
  return null;
}

const firebaseProjectId = getFirebaseProjectId();
const firebaseAdminApp = (() => {
  if (!firebaseProjectId) return null;
  try {
    return getApps().length > 0
      ? getApp()
      : initAdminApp({ projectId: firebaseProjectId });
  } catch (err) {
    console.warn(
      'Firebase Admin initialization skipped:',
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
})();

interface AuthenticatedRequest extends Request {
  decodedToken?: DecodedIdToken;
  isSuperAdmin?: boolean;
}

async function verifyBearerToken(req: Request): Promise<DecodedIdToken | null> {
  if (!firebaseAdminApp) return null;
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    return await getAdminAuth(firebaseAdminApp).verifyIdToken(token);
  } catch {
    return null;
  }
}

async function requireSuperAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const decoded = await verifyBearerToken(req);
  if (!decoded) {
    res.status(401).json({ error: 'Authentication required. Please sign in with your Super Admin account.' });
    return;
  }
  const email = (decoded.email || '').toLowerCase();
  const isVerifiedSuperAdmin =
    email === SUPER_ADMIN_EMAIL.toLowerCase() && decoded.email_verified === true;
  if (!isVerifiedSuperAdmin) {
    res.status(403).json({ error: 'Access denied. Super Admin privileges are required.' });
    return;
  }
  req.decodedToken = decoded;
  req.isSuperAdmin = true;
  next();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// ============================================================================
// SERVER-SIDE IN-MEMORY CACHE FOR RESOLVED EXPLANATIONS (keyed by contentHash)
// ============================================================================
interface CachedExplanationPayload {
  explanation: string;
  explanationSource: 'source' | 'web' | 'ai';
  sourceReference: string;
  sourceUrl: string;
  keyPoints: string[];
}
const serverExplanationCache = new Map<string, CachedExplanationPayload>();

// ============================================================================
// API ROUTES
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'torque-titans' });
});

app.get('/api/admin/verify', requireSuperAdmin, (req: AuthenticatedRequest, res) => {
  res.json({
    isAdmin: true,
    uid: req.decodedToken?.uid,
    email: req.decodedToken?.email,
  });
});

// ============================================================================
// DIRECT QUESTION BANK IMPORT ENGINE (.TXT, .DOC, .DOCX, .PDF)
// ============================================================================

const ALLOWED_LICENSE_CATEGORIES = new Set<LicenseCategory>([
  'A1',
  'A3',
  'B1.1',
  'B1.2',
  'B1.3',
  'B1.4',
  'B2',
]);

app.post('/api/import/parse-documents', (req: Request, res: Response) => {
  uploadImportFiles.array('files', 10)(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      const msg =
        uploadErr instanceof multer.MulterError
          ? uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'One or more files exceed the 25 MB per-file limit.'
            : uploadErr.code === 'LIMIT_FILE_COUNT'
            ? 'Maximum of 10 files can be uploaded per batch.'
            : uploadErr.message
          : uploadErr instanceof Error
          ? uploadErr.message
          : 'Failed to receive uploaded files.';
      res.status(400).json({ error: msg });
      return;
    }

    try {
      const files = Array.isArray(req.files) ? (req.files as Express.Multer.File[]) : [];
      if (files.length === 0) {
        res.status(400).json({
          error: 'Upload at least one .TXT, .DOC, .DOCX, or .PDF question bank document.',
        });
        return;
      }

      const rawCategory = String(req.body?.category || 'B1.1').trim() as LicenseCategory;
      const category: LicenseCategory = ALLOWED_LICENSE_CATEGORIES.has(rawCategory)
        ? rawCategory
        : 'B1.1';
      const moduleCode = String(req.body?.moduleCode || 'M10').trim().slice(0, 32);
      const submodule = String(req.body?.submodule || '').trim().slice(0, 120);

      let existingQuestions: ExistingQuestionRef[] = [];
      if (typeof req.body?.existingQuestions === 'string' && req.body.existingQuestions.trim()) {
        try {
          const parsedExisting = JSON.parse(req.body.existingQuestions);
          if (Array.isArray(parsedExisting)) {
            existingQuestions = parsedExisting
              .filter(
                (item): item is ExistingQuestionRef =>
                  Boolean(item && typeof item.stem === 'string' && item.stem.trim().length > 2)
              )
              .slice(0, 2000);
          }
        } catch {
          existingQuestions = [];
        }
      }

      const allParsedQuestions: ExtractedImportQuestion[] = [];
      const fileReports: ImportFileReport[] = [];

      for (const file of files) {
        const extracted = await extractDocumentText({
          originalname: file.originalname,
          mimetype: file.mimetype,
          size: file.size,
          buffer: file.buffer,
        });

        if (extracted.error && !extracted.text) {
          fileReports.push({
            fileName: extracted.fileName,
            fileSize: extracted.fileSize,
            format: extracted.format,
            extractedCount: 0,
            usedScannedFallback: extracted.usedScannedFallback,
            warnings: extracted.warnings,
            error: extracted.error,
            unparsedBlocksCount: 0,
          });
          continue;
        }

        const parsed = parseQuestionsFromDocument({
          text: extracted.text,
          sourceDocument: extracted.fileName,
          category,
          moduleCode,
          submodule,
        });

        allParsedQuestions.push(...parsed.questions);
        fileReports.push({
          fileName: extracted.fileName,
          fileSize: extracted.fileSize,
          format: extracted.format,
          extractedCount: parsed.questions.length,
          usedScannedFallback: extracted.usedScannedFallback,
          warnings: [...extracted.warnings, ...parsed.warnings],
          error: extracted.error,
          unparsedBlocksCount: parsed.unparsedBlocksCount,
          unparsedSample: parsed.unparsedSample || undefined,
        });
      }

      const checkedQuestions = flagDuplicatesInImportBatch(allParsedQuestions, existingQuestions);

      const summary = {
        totalFiles: files.length,
        totalDetected: checkedQuestions.length,
        validCount: checkedQuestions.filter((q) => q.validationStatus === 'valid').length,
        incompleteCount: checkedQuestions.filter((q) => q.validationStatus === 'incomplete').length,
        warningCount: checkedQuestions.filter((q) => q.validationStatus === 'warning').length,
        duplicateCount: checkedQuestions.filter((q) => q.duplicateKind !== 'none').length,
        rejectedCount: checkedQuestions.filter((q) => q.validationStatus === 'rejected').length,
      };

      res.json({
        questions: checkedQuestions,
        fileReports,
        summary,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to parse uploaded question bank documents.';
      console.error('Direct import parse error:', message);
      res.status(500).json({ error: message });
    }
  });
});

// ============================================================================
// 3-TIER INTELLIGENT EXPLANATION RESOLVER (Source -> Grounded Web -> AI)
// ============================================================================
function parseStructuredExplanationText(rawText: string): {
  explanation: string;
  keyPoints: string[];
} {
  const cleaned = rawText.trim();
  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const explanationLines: string[] = [];
  const keyPoints: string[] = [];
  let inKeyPoints = false;

  for (const line of lines) {
    if (/^(key\s*(technical\s*)?points?|takeaways?)[:\-]?$/i.test(line)) {
      inKeyPoints = true;
      continue;
    }
    if (/^explanation[:\-]\s*/i.test(line)) {
      inKeyPoints = false;
      const body = line.replace(/^explanation[:\-]\s*/i, '').trim();
      if (body) explanationLines.push(body);
      continue;
    }
    if (inKeyPoints || /^[-•*]\s+/.test(line)) {
      const pt = line.replace(/^[-•*\d.)]+\s*/, '').trim();
      if (pt.length > 3 && keyPoints.length < 4) {
        keyPoints.push(pt.slice(0, 240));
      }
    } else {
      explanationLines.push(line.replace(/^\*\*|\*\*$/g, ''));
    }
  }

  const explanation =
    explanationLines.join(' ').trim().slice(0, 2000) || cleaned.slice(0, 2000);
  return { explanation, keyPoints };
}

app.post('/api/explanations/resolve', async (req, res) => {
  try {
    const stem = typeof req.body?.stem === 'string' ? req.body.stem.trim().slice(0, 1500) : '';
    const options = Array.isArray(req.body?.options)
      ? req.body.options.filter((o: unknown): o is string => typeof o === 'string').slice(0, 4)
      : [];
    const correctIndex =
      typeof req.body?.correctIndex === 'number' &&
      Number.isInteger(req.body.correctIndex) &&
      req.body.correctIndex >= 0 &&
      req.body.correctIndex < options.length
        ? req.body.correctIndex
        : 0;
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 120) : 'CAR-66';
    const contentHash =
      typeof req.body?.contentHash === 'string' ? req.body.contentHash.trim().slice(0, 64) : '';
    const existingExplanation =
      typeof req.body?.existingExplanation === 'string' ? req.body.existingExplanation.trim() : '';
    const existingSource =
      typeof req.body?.existingExplanationSource === 'string'
        ? req.body.existingExplanationSource
        : 'none';

    if (!stem || options.length < 2) {
      res.status(400).json({ error: 'Valid question stem and options are required.' });
      return;
    }

    // PRIORITY 1: Source Explanation (Never replace with AI or web)
    if (existingSource === 'source' && existingExplanation.length > 0) {
      res.json({
        explanation: existingExplanation.slice(0, 2000),
        explanationSource: 'source',
        sourceReference: 'Uploaded Study Source',
        sourceUrl: '',
        keyPoints: [],
        cached: true,
      });
      return;
    }

    // Check Server-Side In-Memory Cache
    if (contentHash && serverExplanationCache.has(contentHash)) {
      res.json({
        ...serverExplanationCache.get(contentHash),
        cached: true,
      });
      return;
    }

    const correctAnswerText = options[correctIndex] || '';
    const prompt = `Provide a concise, exam-oriented aviation maintenance explanation for this DGCA CAR-66 / EASA Part-66 question.
Topic: ${topic}
Question: ${stem}
Options:
${options.map((o: string, i: number) => `${String.fromCharCode(65 + i)}) ${o}`).join('\n')}
Verified Correct Answer: ${String.fromCharCode(65 + correctIndex)}) ${correctAnswerText}

Requirements:
1. Prioritize authoritative aviation references (EASA Part-66, DGCA CAR-66/CAR-145/CAR-M, FAA AMT Handbook FAA-H-8083, Airbus/Boeing AMM or OEM technical guidance).
2. Explain clearly in 2-4 crisp sentences WHY the verified correct answer is right (never contradict the verified answer key).
3. Follow with a heading "Key Points:" and 2-3 short bullet points of exam-critical facts/figures.
4. Keep language technical, accurate, and directly useful for AME exam revision.`;

    // PRIORITY 2: Web-Based Grounded Explanation via Gemini Google Search Grounding
    if (process.env.GEMINI_API_KEY) {
      try {
        const ai = getGeminiClient();
        const groundedRes = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        });

        const rawText = (groundedRes.text || '').trim();
        const chunks = groundedRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        const validWebChunk = chunks.find(
          (c) => c?.web && isSafeHttpUrl(c.web.uri)
        )?.web;

        if (rawText.length > 20 && validWebChunk && validWebChunk.uri) {
          const parsed = parseStructuredExplanationText(rawText);
          const payload: CachedExplanationPayload = {
            explanation: parsed.explanation,
            explanationSource: 'web',
            sourceReference: (validWebChunk.title || 'Authoritative Aviation Reference').slice(0, 240),
            sourceUrl: validWebChunk.uri.trim().slice(0, 500),
            keyPoints: parsed.keyPoints,
          };
          if (contentHash) serverExplanationCache.set(contentHash, payload);
          res.json({ ...payload, cached: false });
          return;
        }

        // PRIORITY 3 (Fallback via Gemini when no verified web grounding chunk was returned)
        if (rawText.length > 20) {
          const parsed = parseStructuredExplanationText(rawText);
          const payload: CachedExplanationPayload = {
            explanation: parsed.explanation,
            explanationSource: 'ai',
            sourceReference: '',
            sourceUrl: '',
            keyPoints: parsed.keyPoints,
          };
          if (contentHash) serverExplanationCache.set(contentHash, payload);
          res.json({ ...payload, cached: false });
          return;
        }
      } catch (groundErr) {
        console.warn(
          'Grounded web explanation fallback triggered:',
          groundErr instanceof Error ? groundErr.message : String(groundErr)
        );
      }
    }

    // PRIORITY 3: AI-Generated Explanation Fallback via Gemini
    if (process.env.GEMINI_API_KEY) {
      const ai = getGeminiClient();
      const fallbackRes = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
      });
      const parsed = parseStructuredExplanationText((fallbackRes.text || '').trim());
      const payload: CachedExplanationPayload = {
        explanation: parsed.explanation,
        explanationSource: 'ai',
        sourceReference: '',
        sourceUrl: '',
        keyPoints: parsed.keyPoints,
      };
      if (contentHash) serverExplanationCache.set(contentHash, payload);
      res.json({ ...payload, cached: false });
      return;
    }

    res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.' });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to resolve technical explanation right now.';
    console.error('Explanation resolution error:', message);
    res.status(502).json({ error: message });
  }
});

// ============================================================================
// GOOGLE DRIVE READ-ONLY BROWSER & DRIVE-GROUNDED GEMINI SOURCE VERIFICATION
// ============================================================================

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_GDOC_MIME = 'application/vnd.google-apps.document';
const DRIVE_DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const SUPPORTED_DRIVE_FILE_MIMES = new Set([
  'application/pdf',
  DRIVE_GDOC_MIME,
  DRIVE_DOCX_MIME,
  'text/plain',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

interface DriveApiFileEntry {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

interface CachedDriveDocument {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  kind: 'text' | 'inline';
  text?: string;
  base64?: string;
  inlineMimeType?: string;
}

const driveDocCache = new Map<string, CachedDriveDocument>();
const MAX_DRIVE_CACHE_ENTRIES = 36;
const MAX_DRIVE_BINARY_BYTES = 12 * 1024 * 1024; // 12 MB per PDF/image
const MAX_DRIVE_TEXT_CHARS = 45000;

class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired. Please reconnect Google Drive.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

function extractDriveBearerToken(req: Request): string | null {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 10 ? token : null;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function fetchDriveFilesRaw(
  accessToken: string,
  q: string,
  pageSize = 60
): Promise<DriveApiFileEntry[]> {
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink)',
    orderBy: 'folder,modifiedTime desc',
    pageSize: String(pageSize),
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  const res = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (res.status === 401 || res.status === 403) {
    throw new DriveAuthExpiredError();
  }
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`Google Drive list failed (${res.status}): ${bodyText.slice(0, 200)}`);
  }
  const data = (await res.json()) as { files?: DriveApiFileEntry[] };
  return Array.isArray(data.files) ? data.files : [];
}

async function fetchDriveFileMetadata(
  accessToken: string,
  fileId: string
): Promise<DriveApiFileEntry | null> {
  const params = new URLSearchParams({
    fields: 'id,name,mimeType,modifiedTime,size,webViewLink',
    supportsAllDrives: 'true',
  });
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (res.status === 401 || res.status === 403) {
    throw new DriveAuthExpiredError();
  }
  if (res.status === 404) return null;
  if (!res.ok) return null;
  return (await res.json()) as DriveApiFileEntry;
}

function putDriveDocCache(cacheKey: string, doc: CachedDriveDocument): void {
  if (driveDocCache.size >= MAX_DRIVE_CACHE_ENTRIES) {
    const oldestKey = driveDocCache.keys().next().value;
    if (oldestKey) driveDocCache.delete(oldestKey);
  }
  driveDocCache.set(cacheKey, doc);
}

async function loadDriveDocumentContent(
  accessToken: string,
  entry: DriveApiFileEntry
): Promise<CachedDriveDocument | null> {
  const modifiedTime = entry.modifiedTime || 'static';
  const cacheKey = `${entry.id}:${modifiedTime}`;
  const cached = driveDocCache.get(cacheKey);
  if (cached) return cached;

  const sizeNum = Number(entry.size || 0);
  if (sizeNum > MAX_DRIVE_BINARY_BYTES && entry.mimeType !== DRIVE_GDOC_MIME) {
    return null;
  }

  // 1. Google Doc -> export as plain text
  if (entry.mimeType === DRIVE_GDOC_MIME) {
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(entry.id)}/export?mimeType=text%2Fplain`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.status === 401 || res.status === 403) throw new DriveAuthExpiredError();
    if (!res.ok) return null;
    const text = (await res.text()).trim().slice(0, MAX_DRIVE_TEXT_CHARS);
    if (!text) return null;
    const docObj: CachedDriveDocument = {
      id: entry.id,
      name: entry.name,
      mimeType: entry.mimeType,
      modifiedTime,
      kind: 'text',
      text,
    };
    putDriveDocCache(cacheKey, docObj);
    return docObj;
  }

  // 2. Binary / text download
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(entry.id)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (res.status === 401 || res.status === 403) throw new DriveAuthExpiredError();
  if (!res.ok) return null;

  const arrayBuffer = await res.arrayBuffer();
  if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_DRIVE_BINARY_BYTES) {
    return null;
  }
  const buffer = Buffer.from(arrayBuffer);

  if (entry.mimeType === DRIVE_DOCX_MIME) {
    const extracted = await mammoth.extractRawText({ buffer });
    const text = (extracted.value || '').trim().slice(0, MAX_DRIVE_TEXT_CHARS);
    if (!text) return null;
    const docObj: CachedDriveDocument = {
      id: entry.id,
      name: entry.name,
      mimeType: entry.mimeType,
      modifiedTime,
      kind: 'text',
      text,
    };
    putDriveDocCache(cacheKey, docObj);
    return docObj;
  }

  if (entry.mimeType === 'text/plain' || entry.mimeType === 'text/markdown') {
    const text = buffer.toString('utf-8').trim().slice(0, MAX_DRIVE_TEXT_CHARS);
    if (!text) return null;
    const docObj: CachedDriveDocument = {
      id: entry.id,
      name: entry.name,
      mimeType: entry.mimeType,
      modifiedTime,
      kind: 'text',
      text,
    };
    putDriveDocCache(cacheKey, docObj);
    return docObj;
  }

  if (
    entry.mimeType === 'application/pdf' ||
    entry.mimeType === 'image/png' ||
    entry.mimeType === 'image/jpeg' ||
    entry.mimeType === 'image/webp'
  ) {
    const docObj: CachedDriveDocument = {
      id: entry.id,
      name: entry.name,
      mimeType: entry.mimeType,
      modifiedTime,
      kind: 'inline',
      base64: buffer.toString('base64'),
      inlineMimeType: entry.mimeType,
    };
    putDriveDocCache(cacheKey, docObj);
    return docObj;
  }

  return null;
}

function scoreDriveCandidate(
  fileName: string,
  moduleCode: string,
  topic: string,
  submodule: string,
  stem: string
): number {
  const lowerName = fileName.toLowerCase();
  let score = 0;

  const modClean = moduleCode.toLowerCase().replace(/[^a-z0-9]/g, '');
  const modDigits = moduleCode.replace(/[^0-9]/g, '');
  if (modClean && lowerName.includes(modClean)) score += 12;
  if (modDigits && (lowerName.includes(`module ${modDigits}`) || lowerName.includes(`mod ${modDigits}`) || lowerName.includes(`m${modDigits}`))) {
    score += 10;
  }

  const tokens = `${topic} ${submodule} ${stem}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  const uniqueTokens = Array.from(new Set(tokens)).slice(0, 20);
  for (const token of uniqueTokens) {
    if (lowerName.includes(token)) score += 3;
  }

  // Slight preference for PDF/Docs over images
  if (lowerName.endsWith('.pdf')) score += 1;
  return score;
}

// Read-only Google Drive folder & file browser
app.get('/api/drive/files', async (req: Request, res: Response) => {
  try {
    const accessToken = extractDriveBearerToken(req);
    if (!accessToken) {
      res.status(401).json({
        error: 'DRIVE_TOKEN_EXPIRED',
        message: 'Connect your Google Drive account to browse folders and manuals.',
      });
      return;
    }

    const folderId = typeof req.query.folderId === 'string' ? req.query.folderId.trim() : '';
    const searchQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const mimeClauses = [
      `mimeType = '${DRIVE_FOLDER_MIME}'`,
      ...Array.from(SUPPORTED_DRIVE_FILE_MIMES).map((m) => `mimeType = '${m}'`),
    ].join(' or ');

    const clauses: string[] = ['trashed = false', `(${mimeClauses})`];
    if (searchQuery) {
      clauses.push(`name contains '${escapeDriveQueryValue(searchQuery.slice(0, 120))}'`);
    } else if (folderId && folderId !== 'root') {
      clauses.push(`'${escapeDriveQueryValue(folderId.slice(0, 180))}' in parents`);
    } else {
      clauses.push(`'root' in parents`);
    }

    const files = await fetchDriveFilesRaw(accessToken, clauses.join(' and '), 60);
    res.json({
      files: files.map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        isFolder: f.mimeType === DRIVE_FOLDER_MIME,
        modifiedTime: f.modifiedTime || '',
        size: Number(f.size || 0),
        webViewLink: isSafeHttpUrl(f.webViewLink) ? f.webViewLink : '',
      })),
    });
  } catch (err: unknown) {
    if (err instanceof DriveAuthExpiredError) {
      res.status(401).json({ error: 'DRIVE_TOKEN_EXPIRED', message: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'Unable to browse Google Drive files.';
    console.error('Drive list error:', message);
    res.status(502).json({ error: message });
  }
});

interface VerifySourceRequestBody {
  question?: {
    stem?: string;
    options?: string[];
    correctIndex?: number;
    selectedIndex?: number;
    moduleCode?: string;
    topic?: string;
    submodule?: string;
  };
  driveSources?: Array<{
    driveFileId?: string;
    name?: string;
    mimeType?: string;
    isFolder?: boolean;
  }>;
  messages?: Array<{
    role?: 'user' | 'assistant';
    content?: string;
  }>;
}

interface ParsedVerificationResult {
  foundInDrive: boolean;
  answerVerdict: 'confirmed' | 'conflict' | 'clarified';
  reply: string;
  citations: Array<{
    fileName: string;
    sectionOrPage: string;
    quote: string;
    url?: string;
  }>;
  keyTakeaways: string[];
}

app.post('/api/ai/verify-source', async (req: Request, res: Response) => {
  try {
    const body = (req.body || {}) as VerifySourceRequestBody;
    const q = body.question;
    if (!q || !q.stem || !Array.isArray(q.options) || q.options.length < 2) {
      res.status(400).json({ error: 'Question stem and options are required for source verification.' });
      return;
    }

    const stem = String(q.stem).trim().slice(0, 1500);
    const options = q.options.map((o) => String(o).trim()).slice(0, 4);
    const correctIndex =
      typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < options.length
        ? Math.floor(q.correctIndex)
        : 0;
    const selectedIndex =
      typeof q.selectedIndex === 'number' && q.selectedIndex >= 0 && q.selectedIndex < options.length
        ? Math.floor(q.selectedIndex)
        : undefined;
    const moduleCode = String(q.moduleCode || 'CAR-66').trim().slice(0, 32);
    const topic = String(q.topic || 'General').trim().slice(0, 120);
    const submodule = String(q.submodule || '').trim().slice(0, 120);

    const driveSources = Array.isArray(body.driveSources)
      ? body.driveSources.filter((s) => s && typeof s.driveFileId === 'string' && s.driveFileId.trim())
      : [];

    const history = Array.isArray(body.messages)
      ? body.messages
          .filter(
            (m) =>
              m &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string' &&
              m.content.trim().length > 0
          )
          .slice(-12)
      : [];

    const labels = ['A', 'B', 'C', 'D'];
    const formattedOptions = options
      .map((opt, idx) => `${labels[idx]}. ${opt}${idx === correctIndex ? ' [Marked Answer Key]' : ''}${selectedIndex === idx ? ' [Candidate Selected]' : ''}`)
      .join('\n');

    const questionBlock = [
      `Module: ${moduleCode}`,
      `Topic: ${topic}${submodule ? ` | Submodule: ${submodule}` : ''}`,
      `Question Stem: ${stem}`,
      `Options:\n${formattedOptions}`,
    ].join('\n');

    const latestUserPrompt =
      history.length > 0 && history[history.length - 1].role === 'user'
        ? history[history.length - 1].content!.trim()
        : 'Verify this CBT question against my linked Google Drive reference manuals, confirm whether the marked answer key is accurate, and provide technical justification with exact citations.';

    const conversationTranscript =
      history.length > 1
        ? history
            .slice(0, -1)
            .map((m) => `${m.role === 'user' ? 'Candidate' : 'Examiner'}: ${m.content!.trim()}`)
            .join('\n\n')
        : '';

    const accessToken = extractDriveBearerToken(req);
    const checkedFiles: string[] = [];
    const loadedDriveDocs: CachedDriveDocument[] = [];

    // STEP 1: Expand mapped Drive folders/files and download top relevant documents
    if (accessToken && driveSources.length > 0) {
      const candidateMap = new Map<string, DriveApiFileEntry>();

      for (const src of driveSources.slice(0, 10)) {
        const srcId = src.driveFileId!.trim();
        if (src.isFolder || src.mimeType === DRIVE_FOLDER_MIME) {
          // Top-level files and immediate subfolders inside the mapped folder
          const childClauses = [
            'trashed = false',
            `'${escapeDriveQueryValue(srcId)}' in parents`,
          ].join(' and ');
          const children = await fetchDriveFilesRaw(accessToken, childClauses, 40);
          const subFolders: DriveApiFileEntry[] = [];
          for (const child of children) {
            if (child.mimeType === DRIVE_FOLDER_MIME) {
              subFolders.push(child);
            } else if (SUPPORTED_DRIVE_FILE_MIMES.has(child.mimeType)) {
              candidateMap.set(child.id, child);
            }
          }
          // Expand up to 3 immediate subfolders
          for (const sub of subFolders.slice(0, 3)) {
            const subClauses = [
              'trashed = false',
              `'${escapeDriveQueryValue(sub.id)}' in parents`,
            ].join(' and ');
            const subChildren = await fetchDriveFilesRaw(accessToken, subClauses, 25);
            for (const sc of subChildren) {
              if (SUPPORTED_DRIVE_FILE_MIMES.has(sc.mimeType)) {
                candidateMap.set(sc.id, sc);
              }
            }
          }
        } else {
          const meta = await fetchDriveFileMetadata(accessToken, srcId);
          if (meta && SUPPORTED_DRIVE_FILE_MIMES.has(meta.mimeType)) {
            candidateMap.set(meta.id, meta);
          }
        }
      }

      const rankedCandidates = Array.from(candidateMap.values())
        .sort(
          (a, b) =>
            scoreDriveCandidate(b.name, moduleCode, topic, submodule, stem) -
            scoreDriveCandidate(a.name, moduleCode, topic, submodule, stem)
        )
        .slice(0, 4);

      for (const candidate of rankedCandidates) {
        checkedFiles.push(candidate.name);
        const docContent = await loadDriveDocumentContent(accessToken, candidate);
        if (docContent) {
          loadedDriveDocs.push(docContent);
        }
      }
    }

    const ai = getGeminiClient();

    // STEP 2: Strict Drive-First Grounded Verification Pass
    if (loadedDriveDocs.length > 0) {
      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      for (const docItem of loadedDriveDocs) {
        if (docItem.kind === 'text' && docItem.text) {
          parts.push({
            text: `=== GOOGLE DRIVE REFERENCE FILE: ${docItem.name} ===\n${docItem.text}\n=== END FILE: ${docItem.name} ===`,
          });
        } else if (docItem.kind === 'inline' && docItem.base64 && docItem.inlineMimeType) {
          parts.push({
            text: `=== GOOGLE DRIVE REFERENCE FILE (Attached Multimodal Document): ${docItem.name} ===`,
          });
          parts.push({
            inlineData: {
              mimeType: docItem.inlineMimeType,
              data: docItem.base64,
            },
          });
        }
      }

      parts.push({
        text: [
          'CBT QUESTION UNDER VERIFICATION:',
          questionBlock,
          conversationTranscript ? `\nPRIOR CONVERSATION HISTORY:\n${conversationTranscript}` : '',
          `\nCURRENT CANDIDATE REQUEST:\n${latestUserPrompt}`,
          '\nSTRICT RULES:',
          '1. Inspect ONLY the attached Google Drive reference files above to answer.',
          '2. If the topic, concept, or factual basis of this question is genuinely present in the attached Drive files, set foundInDrive=true, cite exact fileName, sectionOrPage, and a concise verbatim quote, and verify whether the marked answer key is confirmed or conflicts with the manual.',
          '3. If the topic or answer cannot be verified from the attached Drive files, set foundInDrive=false and leave citations empty — DO NOT invent or hallucinate citations from outside the attached files.',
        ].join('\n'),
      });

      const driveResponse = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction:
            'You are a strict DGCA CAR-66 / EASA Part-66 Aviation Source Verification Examiner for Torque Titans. Your primary responsibility is to audit CBT exam questions strictly against the candidate’s attached Google Drive reference manuals, confirming or flagging conflicts in the answer key with verbatim quotes and section/page citations. Never fabricate a Drive citation if the concept is absent from the attached files.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              foundInDrive: { type: Type.BOOLEAN },
              answerVerdict: {
                type: Type.STRING,
                enum: ['confirmed', 'conflict', 'clarified'],
              },
              reply: { type: Type.STRING },
              citations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    fileName: { type: Type.STRING },
                    sectionOrPage: { type: Type.STRING },
                    quote: { type: Type.STRING },
                  },
                  required: ['fileName', 'sectionOrPage', 'quote'],
                },
              },
              keyTakeaways: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['foundInDrive', 'answerVerdict', 'reply', 'citations', 'keyTakeaways'],
          },
        },
      });

      try {
        const parsed = JSON.parse(driveResponse.text || '{}') as Partial<ParsedVerificationResult>;
        if (parsed.foundInDrive === true && typeof parsed.reply === 'string' && parsed.reply.trim().length > 10) {
          const verdict: 'confirmed' | 'conflict' | 'clarified' =
            parsed.answerVerdict === 'conflict'
              ? 'conflict'
              : parsed.answerVerdict === 'clarified'
              ? 'clarified'
              : 'confirmed';

          res.json({
            sourceStatus: verdict === 'conflict' ? 'drive_conflict' : 'drive_verified',
            answerVerdict: verdict,
            foundInDrive: true,
            reply: parsed.reply.trim(),
            citations: Array.isArray(parsed.citations)
              ? parsed.citations
                  .filter((c) => c && c.fileName && c.quote)
                  .slice(0, 4)
                  .map((c) => ({
                    fileName: String(c.fileName).slice(0, 200),
                    sectionOrPage: String(c.sectionOrPage || 'Referenced section').slice(0, 120),
                    quote: String(c.quote).slice(0, 420),
                  }))
              : [],
            keyTakeaways: Array.isArray(parsed.keyTakeaways)
              ? parsed.keyTakeaways.map((k) => String(k).trim()).filter(Boolean).slice(0, 4)
              : [],
            checkedFiles,
          });
          return;
        }
      } catch (parseErr) {
        console.warn('Drive verification JSON parse fallback:', parseErr);
      }
    }

    // STEP 3: External Reference Fallback (only when not found in Drive or no Drive files mapped)
    const fallbackPrompt = [
      'The requested CBT question topic was NOT found in the candidate’s linked Google Drive reference manuals (or no Drive files were linked yet).',
      'Provide a clear, accurate technical justification using authoritative external aviation references (DGCA CAR-66, EASA Part-66, FAA AMT Handbook, ICAO, or OEM/AMM standards).',
      '',
      'CBT QUESTION:',
      questionBlock,
      conversationTranscript ? `\nPRIOR CONVERSATION HISTORY:\n${conversationTranscript}` : '',
      `\nCURRENT CANDIDATE REQUEST:\n${latestUserPrompt}`,
      '',
      'Format your answer cleanly in 2–4 concise paragraphs explaining why the correct option is right, why key distractors are wrong, and citing the relevant CAR-66 / EASA / FAA principle. End with 2–3 bullet lines starting with "- " summarizing key exam takeaways.',
    ].join('\n');

    let fallbackReply = '';
    const externalCitations: Array<{
      fileName: string;
      sectionOrPage: string;
      quote: string;
      url?: string;
    }> = [];

    try {
      const grounded = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: fallbackPrompt,
        config: {
          systemInstruction:
            'You are a DGCA CAR-66 / EASA Part-66 Aviation Technical Examiner for Torque Titans providing an external-source fallback explanation when a topic is absent from the candidate’s Google Drive manuals. Be precise, candid about relying on external aviation standards, and technically rigorous.',
          tools: [{ googleSearch: {} }],
        },
      });
      fallbackReply = (grounded.text || '').trim();
      const chunks =
        (
          grounded.candidates?.[0] as
            | { groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }
            | undefined
        )?.groundingMetadata?.groundingChunks || [];

      for (const ch of chunks) {
        if (ch?.web?.uri && isSafeHttpUrl(ch.web.uri) && externalCitations.length < 3) {
          externalCitations.push({
            fileName: String(ch.web.title || 'External Aviation Reference').slice(0, 180),
            sectionOrPage: 'External Web Reference',
            quote: ch.web.uri,
            url: ch.web.uri,
          });
        }
      }
    } catch {
      // Graceful fallback without Google Search tool
      const plain = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: fallbackPrompt,
        config: {
          systemInstruction:
            'You are a DGCA CAR-66 / EASA Part-66 Aviation Technical Examiner for Torque Titans providing an external-source fallback explanation when a topic is absent from the candidate’s Google Drive manuals. Be precise and technically rigorous.',
        },
      });
      fallbackReply = (plain.text || '').trim();
    }

    const parsedFallback = parseStructuredExplanationText(fallbackReply);
    res.json({
      sourceStatus: 'external_fallback',
      answerVerdict: 'clarified',
      foundInDrive: false,
      reply: parsedFallback.explanation || fallbackReply || 'Unable to generate verification details right now.',
      citations: externalCitations,
      keyTakeaways: parsedFallback.keyPoints,
      checkedFiles,
    });
  } catch (err: unknown) {
    if (err instanceof DriveAuthExpiredError) {
      res.status(401).json({ error: 'DRIVE_TOKEN_EXPIRED', message: err.message });
      return;
    }
    const message =
      err instanceof Error ? err.message : 'Unable to verify question source right now.';
    console.error('Source verification error:', message);
    res.status(502).json({ error: message });
  }
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // HMR & WebSockets are disabled in this preview runtime; serve a clean
    // WebSocket-free @vite/client module so CSS injection & ESM helpers work
    // without triggering createWebSocketModuleRunnerTransport console errors.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.local');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(503).send('Application bundle not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Torque Titans server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Torque Titans server:', err);
  process.exit(1);
});
