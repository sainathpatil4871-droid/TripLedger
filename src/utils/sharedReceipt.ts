export interface SharedReceiptPayload {
  id: string;
  source: 'pwa' | 'android' | 'url';
  title?: string;
  text?: string;
  url?: string;
  fileBlob?: Blob | null;
  fileName?: string;
  mimeType?: string;
  imageBase64?: string;
}

export interface ParsedReceiptResult {
  amount: number | null;
  date: string | null;
  payeeName: string;
  upiRef: string;
  paymentApp: string;
  notes: string;
  suggestedCategory: string;
  currencyHint: string;
  rawSummary: string;
}

export interface SharedReceiptDraft {
  id: string;
  status: 'parsing' | 'ready' | 'error';
  progress?: number;
  parsed?: ParsedReceiptResult;
  error?: string;
}

declare global {
  interface Window {
    __TRIPLEDGER_SHARED_RECEIPT__?: SharedReceiptPayload;
    __TRIPLEDGER_SHARE_LISTENER_READY__?: boolean;
  }
}

const SHARE_DB_NAME = 'tripledger_share_db';
const SHARE_STORE_NAME = 'pending_receipt';
const SHARE_KEY = 'latest';
const MAX_OCR_DIM = 1400;

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function openShareDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SHARE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function takePendingPwaReceipt(): Promise<SharedReceiptPayload | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openShareDb();
    const record = await new Promise<Record<string, unknown> | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(SHARE_STORE_NAME);
        const getReq = store.get(SHARE_KEY);
        let value: Record<string, unknown> | undefined;
        getReq.onsuccess = () => {
          value = getReq.result as Record<string, unknown> | undefined;
          if (value !== undefined) {
            store.delete(SHARE_KEY);
          }
        };
        tx.oncomplete = () => {
          db.close();
          resolve(value);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      },
    );

    if (!record || typeof record !== 'object') return null;
    const fileBlob =
      record.fileBlob instanceof Blob && record.fileBlob.size > 0
        ? record.fileBlob
        : null;
    const title = typeof record.title === 'string' ? record.title.trim() : '';
    const text = typeof record.text === 'string' ? record.text.trim() : '';
    const url = typeof record.url === 'string' ? record.url.trim() : '';
    if (!fileBlob && !title && !text) return null;

    return {
      id: typeof record.id === 'string' ? record.id : `pwa-${Date.now()}`,
      source: 'pwa',
      title,
      text,
      url,
      fileBlob,
      fileName: typeof record.fileName === 'string' ? record.fileName : '',
      mimeType: typeof record.mimeType === 'string' ? record.mimeType : fileBlob?.type || '',
    };
  } catch {
    return null;
  }
}

export async function consumePendingSharedReceipt(): Promise<SharedReceiptPayload | null> {
  if (typeof window === 'undefined') return null;

  if (window.__TRIPLEDGER_SHARED_RECEIPT__) {
    const payload = window.__TRIPLEDGER_SHARED_RECEIPT__;
    delete window.__TRIPLEDGER_SHARED_RECEIPT__;
    return {
      ...payload,
      source: 'android',
    };
  }

  const params = new URLSearchParams(window.location.search);
  const hasSharedFlag = params.get('shared-receipt') === '1';
  const sharedTextParam = params.get('shared-text')?.trim() || '';

  if (hasSharedFlag || sharedTextParam) {
    params.delete('shared-receipt');
    params.delete('shared-text');
    const cleanSearch = params.toString();
    const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }

  const fromIdb = await takePendingPwaReceipt();
  if (fromIdb) return fromIdb;

  if (sharedTextParam) {
    return {
      id: `url-${Date.now()}`,
      source: 'url',
      text: sharedTextParam.slice(0, 4000),
    };
  }

  return null;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.includes('base64,')
    ? base64.slice(base64.indexOf('base64,') + 7)
    : base64;
  const binary = atob(clean.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'image/jpeg' });
}

/**
 * Prepares a UPI screenshot on-canvas for crisp offline OCR:
 * - Scales to a readable resolution (max 1400px)
 * - Auto-detects dark-mode screenshots (GPay/PhonePe/Paytm) and inverts them
 *   so Tesseract reads dark text on a light background
 * - Applies gentle grayscale contrast stretching
 */
async function preprocessReceiptForOcr(blob: Blob): Promise<HTMLCanvasElement | Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return blob;
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('decode-failed'));
      element.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return blob;

    const maxSide = Math.max(width, height);
    const scale = maxSide > MAX_OCR_DIM ? MAX_OCR_DIM / maxSide : maxSide < 750 ? 1.5 : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return blob;

    ctx.drawImage(img, 0, 0, targetW, targetH);

    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    const data = imgData.data;

    let lumSum = 0;
    const pixelCount = targetW * targetH;
    const step = pixelCount > 250_000 ? 4 : 1;
    let sampled = 0;
    for (let i = 0; i < data.length; i += 4 * step) {
      lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sampled += 1;
    }
    const isDarkTheme = sampled > 0 && lumSum / sampled < 120;

    let minL = 255;
    let maxL = 0;
    for (let i = 0; i < data.length; i += 4 * step) {
      let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (isDarkTheme) lum = 255 - lum;
      if (lum < minL) minL = lum;
      if (lum > maxL) maxL = lum;
    }
    const range = Math.max(40, maxL - minL);

    for (let i = 0; i < data.length; i += 4) {
      let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (isDarkTheme) lum = 255 - lum;
      const stretched = Math.max(0, Math.min(255, ((lum - minL) / range) * 255));
      // Gentle boost to keep thin digits clean without blowing out text
      const crisp = stretched > 195 ? 255 : stretched < 70 ? 0 : stretched;
      data[i] = crisp;
      data[i + 1] = crisp;
      data[i + 2] = crisp;
      data[i + 3] = 255;
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas;
  } catch {
    return blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function toValidIsoDate(year: number, month: number, day: number): string | null {
  const fullYear = year < 100 ? 2000 + year : year;
  if (fullYear < 2000 || fullYear > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(fullYear, month - 1, day));
  if (
    dt.getUTCFullYear() !== fullYear ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${fullYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function extractDateFromText(rawText: string): string | null {
  const isoMatch = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(rawText);
  if (isoMatch) {
    const valid = toValidIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (valid) return valid;
  }

  const dmyMatch = /\b(\d{1,2})\s*(?:[-/.])\s*(\d{1,2})\s*(?:[-/.])\s*(\d{2,4})\b/.exec(rawText);
  if (dmyMatch) {
    const valid = toValidIsoDate(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
    if (valid) return valid;
  }

  const namedDayFirst =
    /\b(\d{1,2})(?:st|nd|rd|th)?[\s,]+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,]+(\d{2,4})\b/i.exec(
      rawText,
    );
  if (namedDayFirst) {
    const month = MONTHS[namedDayFirst[2].toLowerCase()];
    if (month) {
      const valid = toValidIsoDate(Number(namedDayFirst[3]), month, Number(namedDayFirst[1]));
      if (valid) return valid;
    }
  }

  const namedMonthFirst =
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,]+(\d{1,2})(?:st|nd|rd|th)?[\s,]+(\d{2,4})\b/i.exec(
      rawText,
    );
  if (namedMonthFirst) {
    const month = MONTHS[namedMonthFirst[1].toLowerCase()];
    if (month) {
      const valid = toValidIsoDate(Number(namedMonthFirst[3]), month, Number(namedMonthFirst[2]));
      if (valid) return valid;
    }
  }

  return null;
}

function normalizeAmountCandidate(raw: string): number | null {
  const cleaned = raw.replace(/\s+/g, '').replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val <= 0 || val >= 10_000_000) return null;
  // Filter obvious 4-digit calendar years when no decimals are present
  if (!cleaned.includes('.') && val >= 2020 && val <= 2035) return null;
  return Math.round(val * 100) / 100;
}

function extractAmountFromLines(lines: string[], fullText: string): number | null {
  // Pass 1: Explicit currency symbol or code (₹, Rs, Rs., INR, $)
  const explicitPatterns = [
    /(?:₹|rs\.?|inr)\s*([\d,]{1,12}(?:\.\d{1,2})?)/gi,
    /(?:amount|total|paid|sent|debited)[:\s]+(?:₹|rs\.?|inr|\$)?\s*([\d,]{1,12}(?:\.\d{1,2})?)/gi,
  ];
  const explicitCandidates: number[] = [];
  for (const pattern of explicitPatterns) {
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(fullText)) !== null) {
      const val = normalizeAmountCandidate(m[1]);
      if (val !== null) explicitCandidates.push(val);
    }
  }
  if (explicitCandidates.length > 0) {
    return explicitCandidates[0];
  }

  // Pass 2: Look on standalone amount lines (common when Tesseract drops ₹ in GPay/PhonePe/Paytm)
  const moneyLineCandidates: Array<{ score: number; value: number }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || line.length > 28) continue;
    // Skip lines that look like UTR, phone, time, or bank account masks
    if (/(utr|ref|txn|id|upi|order|account|a\/c|xxxx|\d{10,}|:|@|\b20\d{2}\b)/i.test(line)) {
      continue;
    }

    // Tesseract occasionally reads "₹1,250" as "21,250" or "Z1,250" or "F1,250" or "71,250"
    const cleanLine = line.replace(/^[₹FZtTY€£$*•·|]+\s*/, '');
    const match = /^([\d,]{1,10}(?:\.\d{1,2})?)$/.exec(cleanLine);
    if (!match) continue;

    const val = normalizeAmountCandidate(match[1]);
    if (val === null) continue;

    const prevLine = lines[i - 1] || '';
    const nextLine = lines[i + 1] || '';
    const context = `${prevLine} ${nextLine}`;
    let score = 1;
    if (match[1].includes('.')) score += 3;
    if (match[1].includes(',')) score += 2;
    if (/paid|payment|completed|successful|sent|debited|money|amount|total/i.test(context)) {
      score += 4;
    }
    if (i <= Math.min(8, lines.length - 1)) score += 2;
    if (line !== cleanLine) score += 2;
    moneyLineCandidates.push({ score, value: val });
  }

  if (moneyLineCandidates.length > 0) {
    moneyLineCandidates.sort((a, b) => b.score - a.score);
    return moneyLineCandidates[0].value;
  }

  return null;
}

function extractUpiRef(lines: string[], fullText: string): string {
  const labelRegex =
    /(?:upi\s*(?:transaction|txn|ref(?:erence)?)\s*(?:id|no\.?|number)?|utr(?:\s*no\.?|\s*number)?|transaction\s*id|txn\s*id|ref(?:erence)?\s*(?:id|no\.?))/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!labelRegex.test(line)) continue;

    const afterLabel = line.replace(labelRegex, '').replace(/^[\s:#-]+/, '').trim();
    const inlineMatch = /^([A-Za-z0-9]{8,24})\b/.exec(afterLabel);
    if (inlineMatch && /\d{6,}/.test(inlineMatch[1])) {
      return inlineMatch[1];
    }

    const nextLine = (lines[i + 1] || '').trim();
    const nextMatch = /^([A-Za-z0-9]{8,24})\b/.exec(nextLine);
    if (nextMatch && /\d{6,}/.test(nextMatch[1])) {
      return nextMatch[1];
    }
  }

  const phonePeTxn = /\b(T\d{18,22})\b/.exec(fullText);
  if (phonePeTxn) return phonePeTxn[1];

  const twelveDigit = /\b(\d{12})\b/.exec(fullText);
  if (twelveDigit) return twelveDigit[1];

  return '';
}

function detectPaymentApp(fullText: string): string {
  if (/google\s*pay|\bgpay\b|\bg\s*pay\b|@ok(?:axis|hdfcbank|icici|sbi)/i.test(fullText)) {
    return 'Google Pay';
  }
  if (/phone\s*pe|@(?:ybl|ibl|axl)\b/i.test(fullText)) {
    return 'PhonePe';
  }
  if (/paytm|@paytm\b/i.test(fullText)) {
    return 'Paytm';
  }
  if (/\bbhim\b/i.test(fullText)) {
    return 'BHIM';
  }
  if (/\bcred\s*pay\b|\bcred\b/i.test(fullText)) {
    return 'CRED';
  }
  if (/amazon\s*pay|@apl\b/i.test(fullText)) {
    return 'Amazon Pay';
  }
  return '';
}

function cleanPayeeName(raw: string): string {
  return raw
    .replace(/[@#]\S+/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\b(verified|completed|successful|paid|via|on)\b.*$/i, '')
    .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.&')]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 60);
}

function extractPayeeName(lines: string[], fullText: string): string {
  const inlineMatch =
    /(?:paid\s+to|sent\s+to|transferred\s+to|payment\s+to|banking\s+name)\s*[:\-]?\s*([A-Za-z][A-Za-z0-9&.'\s-]{1,50}?)(?:\s+(?:via|on|utr|ref|upi|for|at|from|\d{1,2}[/-])|[.,;\n]|$)/i.exec(
      fullText,
    );
  if (inlineMatch) {
    const cleaned = cleanPayeeName(inlineMatch[1]);
    if (cleaned.length >= 2) return cleaned;
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (/^(?:paid to|sent to|to|banking name|recipient|payment to)\s*:?$/i.test(line)) {
      const next = cleanPayeeName(lines[i + 1] || '');
      if (next.length >= 2 && !/^\d+$/.test(next)) return next;
    }
    const prefixMatch = /^(?:to|paid to|sent to|banking name)\s+(.+)$/i.exec(line);
    if (prefixMatch) {
      const cleaned = cleanPayeeName(prefixMatch[1]);
      if (cleaned.length >= 2 && !/^\d+$/.test(cleaned)) return cleaned;
    }
  }

  const upiHandle = /\b([a-zA-Z0-9._-]{3,40}@[a-zA-Z]{2,20})\b/.exec(fullText);
  return upiHandle ? upiHandle[1] : '';
}

const CATEGORY_KEYWORDS: Array<{ match: RegExp; categoryHints: RegExp }> = [
  {
    match:
      /\b(hotel|resort|villa|airbnb|oyo|stay|lodge|homestay|room|inn|hostel|cottage|booking)\b/i,
    categoryHints: /stay|hotel|room|lodg|accomm/i,
  },
  {
    match:
      /\b(petrol|diesel|fuel|hpcl|bpcl|iocl|indian\s*oil|bharat\s*petroleum|shell|cng|pump|filling)\b/i,
    categoryHints: /fuel|petrol|diesel|gas|travel|transport|vehicle/i,
  },
  {
    match:
      /\b(toll|fastag|nhai|uber|ola|rapido|cab|taxi|auto|bus|train|irctc|metro|flight|indigo|spicejet|air\s*india|makemytrip|redbus)\b/i,
    categoryHints: /travel|transport|cab|toll|flight|train|commute/i,
  },
  {
    match:
      /\b(restaurant|cafe|dhaba|bakery|pizza|burger|biryani|chai|tea|coffee|lunch|dinner|breakfast|food|zomato|swiggy|bar|shack|kitchen|sweet|juice)\b/i,
    categoryHints: /food|meal|dining|snack|drink|eat|cafe/i,
  },
  {
    match:
      /\b(ticket|entry|safari|boat|ferry|museum|park|ride|activity|water\s*sports|scuba|trek|tour)\b/i,
    categoryHints: /activit|ticket|entry|fun|tour|sight|adventure/i,
  },
  {
    match: /\b(pharmacy|medical|chemist|hospital|clinic|apollo|medplus)\b/i,
    categoryHints: /medic|health|misc|other/i,
  },
];

function guessCategoryFromText(text: string, categories: string[]): string {
  if (!categories.length || !text.trim()) return '';
  for (const rule of CATEGORY_KEYWORDS) {
    if (!rule.match.test(text)) continue;
    const found = categories.find((cat) => rule.categoryHints.test(cat));
    if (found) return found;
  }
  return '';
}

export function parseReceiptText(
  rawText: string,
  categories: string[] = [],
): ParsedReceiptResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean);
  const fullText = lines.join('\n');

  const amount = extractAmountFromLines(lines, fullText);
  const date = extractDateFromText(fullText);
  const upiRef = extractUpiRef(lines, fullText);
  const paymentApp = detectPaymentApp(fullText);
  const payeeName = extractPayeeName(lines, fullText);
  const suggestedCategory = guessCategoryFromText(`${payeeName}\n${fullText}`, categories);

  const noteParts: string[] = [];
  if (paymentApp) noteParts.push(paymentApp);
  if (payeeName) noteParts.push(`Paid to ${payeeName}`);
  if (upiRef) noteParts.push(`UTR ${upiRef}`);

  return {
    amount,
    date,
    payeeName,
    upiRef,
    paymentApp,
    notes: noteParts.join(' · ').slice(0, 180),
    suggestedCategory,
    currencyHint: /₹|rs\.?|inr|upi|gpay|phonepe|paytm|bhim/i.test(fullText) ? 'INR' : '',
    rawSummary: fullText.replace(/\n+/g, ' ').slice(0, 140),
  };
}

export async function parseSharedReceipt(
  payload: SharedReceiptPayload,
  options: {
    currency: string;
    categories: string[];
    onProgress?: (progress: number) => void;
  },
): Promise<ParsedReceiptResult> {
  const combinedText = [payload.title, payload.text]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join('\n')
    .trim()
    .slice(0, 4000);

  let imageBlob: Blob | null = payload.fileBlob ?? null;
  if (!imageBlob && payload.imageBase64?.trim()) {
    imageBlob = base64ToBlob(payload.imageBase64, payload.mimeType || 'image/jpeg');
  }

  // Fast path: plain text share without an image (instant, zero download)
  if (!imageBlob) {
    if (!combinedText) {
      throw new Error('The shared receipt did not contain an image or payment text.');
    }
    return parseReceiptText(combinedText, options.categories);
  }

  // On-device OCR path (100% free, zero API key, runs locally in browser / WebView)
  const prepared = await preprocessReceiptForOcr(imageBlob);
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (msg) => {
      if (msg.status === 'recognizing text' && typeof msg.progress === 'number') {
        options.onProgress?.(Math.round(msg.progress * 100));
      }
    },
  });

  try {
    const result = await worker.recognize(prepared);
    const ocrText = result.data?.text || '';
    const mergedText = [combinedText, ocrText].filter(Boolean).join('\n');
    if (!mergedText.trim()) {
      throw new Error('Could not find readable text in this screenshot. Enter details manually.');
    }
    return parseReceiptText(mergedText, options.categories);
  } finally {
    await worker.terminate();
  }
}
