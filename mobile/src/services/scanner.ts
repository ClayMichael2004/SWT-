import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import pako from 'pako';
import { Platform } from 'react-native';
import { ScannedReceiptData } from '../types';
import { formatLocalIsoDate } from './reminderScheduler';
import { detectUsDatePreference, parseReceiptDates, parseSingleDateFromText } from './scannerDateParser';

// Built-in active OCR keys for automatic multi-key failover
const BUILTIN_OCR_KEYS = ['helloworld', 'K87899142388957'];
const OCR_ENDPOINT = 'https://api.ocr.space/parse/image';

let userConfiguredOcrKey: string | null = null;

export const setOcrApiKey = (key: string | null) => {
  userConfiguredOcrKey = key ? key.trim() : null;
};

export type ScanStage = 'selecting' | 'preparing' | 'ocr' | 'parsing' | 'complete';

export interface ScanProgressCallback {
  (stage: ScanStage, statusText: string): void;
}

export interface SmartReceiptAnalysis extends ScannedReceiptData {
  itemType: 'subscription' | 'warranty';
  category: string;
  billingCycle: 'weekly' | 'monthly' | 'quarterly' | 'yearly';
  nextBillingDate: string;
  brand: string;
  expiryDate: string;
  fileType?: 'image' | 'pdf';
  fileName?: string;
  ocrSucceeded?: boolean;
}

// Pure JS PDF Text Stream Extractor (Instant, works 100% offline with zero external network needed)
export function extractTextFromPdfBytes(bytes: Uint8Array): string {
  let fullText = '';
  const len = bytes.length;
  let i = 0;

  function findBytes(needle: number[], start: number): number {
    const nLen = needle.length;
    for (let pos = start; pos <= len - nLen; pos++) {
      let found = true;
      for (let k = 0; k < nLen; k++) {
        if (bytes[pos + k] !== needle[k]) {
          found = false;
          break;
        }
      }
      if (found) return pos;
    }
    return -1;
  }

  const STREAM = [115, 116, 114, 101, 97, 109]; // 'stream'
  const ENDSTREAM = [101, 110, 100, 115, 116, 114, 101, 97, 109]; // 'endstream'

  while (i < len) {
    const streamIdx = findBytes(STREAM, i);
    if (streamIdx === -1) break;

    let contentStart = streamIdx + 6;
    if (contentStart < len && bytes[contentStart] === 13) contentStart++;
    if (contentStart < len && bytes[contentStart] === 10) contentStart++;

    const endstreamIdx = findBytes(ENDSTREAM, contentStart);
    if (endstreamIdx === -1) break;

    let contentEnd = endstreamIdx;
    if (contentEnd > contentStart && bytes[contentEnd - 1] === 10) contentEnd--;
    if (contentEnd > contentStart && bytes[contentEnd - 1] === 13) contentEnd--;

    const streamSlice = bytes.subarray(contentStart, contentEnd);
    let decodedChunk = '';

    try {
      const decompressed = pako.inflate(streamSlice);
      decodedChunk = new TextDecoder('utf-8', { fatal: false }).decode(decompressed);
    } catch {
      try {
        decodedChunk = new TextDecoder('latin1', { fatal: false }).decode(streamSlice);
      } catch {}
    }

    if (decodedChunk) {
      // 1. (text) Tj or ' or "
      const tjRegex = /\(([^)]*)\)\s*(?:Tj|\x27|\x22)/g;
      let m: RegExpExecArray | null;
      while ((m = tjRegex.exec(decodedChunk)) !== null) {
        fullText += ' ' + m[1];
      }

      // 2. [(str1) 20 (str2)] TJ
      const tjArrayRegex = /\[(.*?)\]\s*TJ/g;
      let mArr: RegExpExecArray | null;
      while ((mArr = tjArrayRegex.exec(decodedChunk)) !== null) {
        const innerRegex = /\(([^)]*)\)/g;
        let innerM: RegExpExecArray | null;
        while ((innerM = innerRegex.exec(mArr[1])) !== null) {
          fullText += ' ' + innerM[1];
        }
      }
      fullText += '\n';
    }

    i = endstreamIdx + 9;
  }

  return fullText
    .replace(/\\([\\()])/g, '$1')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '')
    .replace(/\\t/g, ' ')
    .trim();
}

// Cross-platform helper to read bytes & base64 from a PDF URI
async function readPdfBytesAndBase64(
  uri: string,
  webFile?: File
): Promise<{ bytes: Uint8Array; base64: string }> {
  if (Platform.OS === 'web' && webFile) {
    const arrayBuffer = await webFile.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = typeof btoa !== 'undefined' ? btoa(binary) : '';
    return { bytes, base64 };
  }

  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const binaryStr = typeof atob !== 'undefined' ? atob(base64) : '';
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i) & 0xff;
    }
    return { bytes, base64 };
  } catch (err) {
    const res = await fetch(uri);
    const arrayBuffer = await res.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = typeof btoa !== 'undefined' ? btoa(binary) : '';
    return { bytes, base64 };
  }
}

// Resizes and compresses image so it stays within OCR Space's 1024KB limit
async function optimizeImageForOcr(uri: string): Promise<{ uri: string; base64: string }> {
  try {
    const manipResult = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 1200 } }], // 1200px maintains pin-sharp text while reducing size by 90%
      { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );
    return {
      uri: manipResult.uri,
      base64: manipResult.base64 || '',
    };
  } catch (e) {
    console.warn('Image manipulation fallback to original:', e);
    return { uri, base64: '' };
  }
}

const RECEIPT_DIR_NAME = 'swt_receipts';

async function persistReceiptFile(tempUri: string, filename?: string): Promise<string> {
  if (!tempUri || Platform.OS === 'web' || !FileSystem.documentDirectory) {
    return tempUri;
  }
  try {
    const dirUri = `${FileSystem.documentDirectory}${RECEIPT_DIR_NAME}/`;
    const dirInfo = await FileSystem.getInfoAsync(dirUri);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(dirUri, { intermediates: true });
    }
    const extMatch = (filename || tempUri).match(/\.([a-zA-Z0-9]{2,5})(?:[?#].*)?$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
    const destUri = `${dirUri}rcpt_${Date.now()}_${Math.floor(Math.random() * 10000)}.${ext}`;
    await FileSystem.copyAsync({ from: tempUri, to: destUri });
    return destUri;
  } catch (e) {
    console.warn('Receipt persistence fallback to original URI:', e);
    return tempUri;
  }
}

export const scannerService = {
  // Remove a persisted receipt file when deleting a record
  deletePersistedReceipt: async (uri?: string): Promise<void> => {
    if (!uri || Platform.OS === 'web' || !uri.includes(`/${RECEIPT_DIR_NAME}/`)) {
      return;
    }
    try {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch {
      // ignore cleanup error
    }
  },

  // Capture photo with camera
  takePhoto: async (onProgress?: ScanProgressCallback): Promise<SmartReceiptAnalysis | null> => {
    try {
      onProgress?.('selecting', 'Opening camera viewfinder...');
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Camera permission is needed to scan receipts.');
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.7,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return null;
      }

      onProgress?.('preparing', 'Optimizing & saving receipt photo...');
      const asset = result.assets[0];
      const optimized = await optimizeImageForOcr(asset.uri);
      const persistentUri = await persistReceiptFile(
        optimized.uri,
        asset.fileName || 'Camera_Receipt.jpg'
      );

      return await scannerService.processReceipt(
        persistentUri,
        optimized.base64,
        asset.fileName || 'Camera_Receipt.jpg',
        onProgress,
        'IMAGE'
      );
    } catch (err: any) {
      console.warn('Camera error:', err.message);
      throw err;
    }
  },

  // Pick receipt from photo library
  pickImage: async (onProgress?: ScanProgressCallback): Promise<SmartReceiptAnalysis | null> => {
    try {
      onProgress?.('selecting', 'Opening photo library...');
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Photo library permission is needed to choose receipt images.');
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.7,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return null;
      }

      onProgress?.('preparing', 'Optimizing & saving receipt image...');
      const asset = result.assets[0];
      const optimized = await optimizeImageForOcr(asset.uri);
      const persistentUri = await persistReceiptFile(
        optimized.uri,
        asset.fileName || 'Library_Receipt.jpg'
      );

      return await scannerService.processReceipt(
        persistentUri,
        optimized.base64,
        asset.fileName || 'Library_Receipt.jpg',
        onProgress,
        'IMAGE'
      );
    } catch (err: any) {
      console.warn('Image picker error:', err.message);
      throw err;
    }
  },

  // Pick PDF invoice/receipt from device documents
  pickPdfDocument: async (onProgress?: ScanProgressCallback): Promise<SmartReceiptAnalysis | null> => {
    try {
      onProgress?.('selecting', 'Opening file picker to select PDF receipt...');
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return null;
      }

      const asset = result.assets[0];
      onProgress?.('preparing', `Saving & reading ${asset.name || 'PDF document'}...`);
      const persistentUri = await persistReceiptFile(asset.uri, asset.name || 'Invoice.pdf');

      const { bytes, base64 } = await readPdfBytesAndBase64(persistentUri, (asset as any).file);

      // 1. First attempt: Direct digital stream extraction (fast, 100% offline & sharp)
      onProgress?.('parsing', 'Analyzing PDF text content and invoice data...');
      const directText = extractTextFromPdfBytes(bytes);

      if (directText && directText.length > 20) {
        onProgress?.('complete', 'PDF invoice details extracted!');
        const analysis = scannerService.parseReceiptText(
          persistentUri,
          directText,
          asset.name || 'Invoice.pdf',
          'pdf'
        );
        return analysis;
      }

      // 2. Second attempt: Scanned raster PDF -> Pass to OCR with filetype=PDF
      if (base64) {
        onProgress?.('ocr', 'Connecting to OCR engine to scan PDF document...');
        return await scannerService.processReceipt(
          persistentUri,
          base64,
          asset.name || 'Invoice.pdf',
          onProgress,
          'PDF'
        );
      }

      // Fallback if no text could be extracted
      return scannerService.parseReceiptText(
        persistentUri,
        '',
        asset.name || 'Invoice.pdf',
        'pdf'
      );
    } catch (err: any) {
      console.warn('PDF document picker error:', err?.message || err);
      throw err;
    }
  },

  // Process receipt using Optical Character Recognition with multi-key failover
  processReceipt: async (
    uri: string,
    base64: string | undefined | null,
    filename: string,
    onProgress?: ScanProgressCallback,
    filetype: 'PDF' | 'IMAGE' = 'IMAGE'
  ): Promise<SmartReceiptAnalysis> => {
    let extractedText = '';

    // Keys to try in order: user-configured key first (if any), then built-in active keys
    const keysToTry = userConfiguredOcrKey
      ? [userConfiguredOcrKey, ...BUILTIN_OCR_KEYS.filter((k) => k !== userConfiguredOcrKey)]
      : BUILTIN_OCR_KEYS;

    if (base64) {
      onProgress?.('ocr', 'Connecting to OCR engine & scanning document...');

      for (const key of keysToTry) {
        try {
          const formData = new FormData();
          const mimePrefix = filetype === 'PDF' ? 'data:application/pdf;base64,' : 'data:image/jpeg;base64,';
          formData.append('base64Image', `${mimePrefix}${base64}`);
          if (filetype === 'PDF') {
            formData.append('filetype', 'PDF');
          }
          formData.append('apikey', key);
          formData.append('language', 'eng');
          formData.append('isTable', 'true');
          formData.append('scale', 'true');

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 15000); // 15s timeout

          const res = await fetch(OCR_ENDPOINT, {
            method: 'POST',
            body: formData,
            signal: controller.signal,
          });

          clearTimeout(timeoutId);

          if (res.ok) {
            const json = await res.json();
            if (json.ParsedResults && json.ParsedResults.length > 0) {
              const parsed = json.ParsedResults[0].ParsedText || '';
              if (parsed.trim().length > 0) {
                extractedText = parsed;
                break; // Succeeded!
              }
            }
          } else if (res.status === 429) {
            console.warn(`OCR key ${key} reached rate limit, switching to next key...`);
          }
        } catch (err) {
          console.warn(`OCR attempt with key ${key} failed:`, err);
        }
      }
    }

    onProgress?.('parsing', 'Extracting merchant, totals, billing cycle & serial numbers...');
    const result = scannerService.parseReceiptText(
      uri,
      extractedText,
      filename,
      filetype === 'PDF' ? 'pdf' : 'image'
    );
    onProgress?.('complete', 'Document analysis complete!');
    return result;
  },

  // Intelligent receipt text analyzer
  parseReceiptText: (
    uri: string,
    rawText: string,
    filename: string,
    fileType: 'image' | 'pdf' = 'image'
  ): SmartReceiptAnalysis => {
    const today = formatLocalIsoDate(new Date());
    const ocrSucceeded = rawText.trim().length > 0;
    const lines = rawText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const rawLower = rawText.toLowerCase();

    let merchant = '';
    let total: number | undefined;
    let detectedDate = today;
    let serial = '';
    let brand = '';
    let category = 'Work';
    let billingCycle: 'weekly' | 'monthly' | 'quarterly' | 'yearly' = 'monthly';
    let nextBillingDate = '';
    let expiryDate = '';
    let itemType: 'subscription' | 'warranty' = 'subscription';

    // 1. Known Subscription Services & Regular Expressions
    const subscriptionDirectory: Array<{
      regex: RegExp;
      name: string;
      category: string;
      defaultCycle: 'monthly' | 'yearly';
    }> = [
      { regex: /spotify/i, name: 'Spotify', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /netflix/i, name: 'Netflix', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /youtube(\s*premium)?/i, name: 'YouTube Premium', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /disney(\+)?/i, name: 'Disney+', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /hbo(\s*max)?/i, name: 'HBO Max', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /hulu/i, name: 'Hulu', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /amazon\s*prime|prime\s*video|prime\s*membership/i, name: 'Amazon Prime', category: 'Entertainment', defaultCycle: 'yearly' },
      { regex: /figma/i, name: 'Figma', category: 'Work', defaultCycle: 'monthly' },
      { regex: /adobe|creative\s*cloud/i, name: 'Adobe Creative Cloud', category: 'Work', defaultCycle: 'monthly' },
      { regex: /chatgpt|openai/i, name: 'ChatGPT Plus', category: 'Work', defaultCycle: 'monthly' },
      { regex: /claude\.ai|anthropic/i, name: 'Claude Pro', category: 'Work', defaultCycle: 'monthly' },
      { regex: /github/i, name: 'GitHub', category: 'Work', defaultCycle: 'monthly' },
      { regex: /google\s*(one|play|drive|workspace|cloud)?/i, name: 'Google One', category: 'Storage', defaultCycle: 'monthly' },
      { regex: /icloud(\+)?|apple\.com\/bill|apple\s*services/i, name: 'iCloud+', category: 'Storage', defaultCycle: 'monthly' },
      { regex: /apple\s*music/i, name: 'Apple Music', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /dropbox/i, name: 'Dropbox', category: 'Storage', defaultCycle: 'monthly' },
      { regex: /slack/i, name: 'Slack', category: 'Work', defaultCycle: 'monthly' },
      { regex: /notion/i, name: 'Notion', category: 'Work', defaultCycle: 'monthly' },
      { regex: /microsoft(\s*365)?|msft/i, name: 'Microsoft 365', category: 'Work', defaultCycle: 'yearly' },
      { regex: /canva/i, name: 'Canva', category: 'Work', defaultCycle: 'monthly' },
      { regex: /audible/i, name: 'Audible', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /duolingo/i, name: 'Duolingo', category: 'Learning', defaultCycle: 'yearly' },
      { regex: /coursera/i, name: 'Coursera', category: 'Learning', defaultCycle: 'monthly' },
      { regex: /gym|fitness|crossfit|planet\s*fitness|equinox/i, name: 'Gym Membership', category: 'Fitness', defaultCycle: 'monthly' },
      { regex: /safaricom|fibre|fiber|internet|wifi|broadband/i, name: 'Home Internet', category: 'Utilities', defaultCycle: 'monthly' },
      { regex: /playstation|ps\s*plus/i, name: 'PlayStation Plus', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /xbox(\s*game\s*pass)?/i, name: 'Xbox Game Pass', category: 'Entertainment', defaultCycle: 'monthly' },
      { regex: /crunchyroll/i, name: 'Crunchyroll', category: 'Entertainment', defaultCycle: 'monthly' },
    ];

    // Known Hardware Brands for Warranties
    const knownBrands = [
      'Apple',
      'Sony',
      'Samsung',
      'LG',
      'Dell',
      'HP',
      'Lenovo',
      'Asus',
      'Bose',
      'Canon',
      'Nikon',
      'Fujifilm',
      'Microsoft',
      'Google',
      'Dyson',
      'Nintendo',
      'Philips',
      'Panasonic',
      'Logitech',
      'Sonos',
      'Anker',
      'JBL',
      'Xiaomi',
      'OnePlus',
      'Fitbit',
      'Garmin',
    ];

    // Check for Brand
    for (const b of knownBrands) {
      if (new RegExp(`\\b${b}\\b`, 'i').test(rawText)) {
        brand = b;
        break;
      }
    }

    // Check for Known Subscription
    for (const sub of subscriptionDirectory) {
      if (sub.regex.test(rawText)) {
        merchant = sub.name;
        category = sub.category;
        billingCycle = sub.defaultCycle;
        itemType = 'subscription';
        break;
      }
    }

    // Check Cycle hints in text
    if (/annual|yearly|\/yr|per year|12 months|1 year/i.test(rawLower)) {
      billingCycle = 'yearly';
    } else if (/weekly|\/wk|per week|7 days/i.test(rawLower)) {
      billingCycle = 'weekly';
    } else if (/quarterly|\/qtr|3 months/i.test(rawLower)) {
      billingCycle = 'quarterly';
    } else if (/monthly|\/mo|per month|month to month|1 month/i.test(rawLower)) {
      billingCycle = 'monthly';
    }

    // 1. Merchant / Item Name extraction if not yet identified from directory
    if (!merchant && lines.length > 0) {
      for (let i = 0; i < Math.min(5, lines.length); i++) {
        const l = lines[i];
        if (
          !/receipt|date|order|tax|total|invoice|welcome|cashier|terminal|store\s*#|bill\s*to/i.test(l) &&
          l.length > 2 &&
          l.length < 35
        ) {
          merchant = l.replace(/store\s*#?\d+/i, '').replace(/[#*]/g, '').trim();
          break;
        }
      }
    }

    // 2. Amount / Price extraction
    // Look for lines containing total, amount, charge, price, balance, subtotal, dues, paid
    const amountRegex = /(?:total(?:\s*(?:paid|charged|due|amount))?|amount(?:\s*(?:paid|billed|due))?|charge|price|balance|subtotal|dues|fee)[\s:]*(?:[$€£]|USD|EUR|KES|KSh)?\s*(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})/i;
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = lines[i].match(amountRegex);
      if (m) {
        total = parseFloat(m[1].replace(/,/g, ''));
        break;
      }
    }

    if (!total) {
      // Find any currency figures ($11.99, KSh 2,999.00, €15.00, etc.)
      const matches = rawText.match(/(?:[$€£]|USD|EUR|KES|KSh)\s*(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})/gi);
      if (matches && matches.length > 0) {
        const nums = matches
          .map((s) => parseFloat(s.replace(/[^0-9.]/g, '')))
          .filter((n) => !isNaN(n) && n > 0 && n < 100000);
        if (nums.length > 0) {
          total = Math.max(...nums);
        }
      }
    }

    if (!total) {
      // Any floating point number with 2 decimals
      const decimalMatches = rawText.match(/\b(\d+\.\d{2})\b/g);
      if (decimalMatches && decimalMatches.length > 0) {
        const nums = decimalMatches
          .map((s) => parseFloat(s))
          .filter((n) => !isNaN(n) && n > 0 && n < 50000);
        if (nums.length > 0) {
          total = Math.max(...nums);
        }
      }
    }

    // 3. Dates parsing (ISO, Textual Month, and disambiguated Slash/Dash dates 1990-2099)
    const preferUS = detectUsDatePreference(rawText);
    const foundDates = parseReceiptDates(rawText, preferUS);

    if (foundDates.length > 0) {
      detectedDate = foundDates[0];
    }

    // 4. Next Billing Date detection / calculation for subscriptions
    const nextDateMatch = rawText.match(
      /(?:next\s*(?:billing|charge|payment|renewal|due|invoice)?(?:\s*date)?|renews(?:\s*on)?|due\s*date|valid\s*(?:through|until))[\s:]*([A-Za-z0-9, /-]+)/i
    );
    if (nextDateMatch) {
      const parsedNext = parseSingleDateFromText(nextDateMatch[1], preferUS);
      if (parsedNext) {
        nextBillingDate = parsedNext;
      }
    }

    // Calculate smart next billing date if not explicit in receipt
    const baseDate = new Date(detectedDate);
    const validBase = isNaN(baseDate.getTime()) ? new Date() : baseDate;

    if (!nextBillingDate) {
      const nextD = new Date(validBase.getTime());
      if (billingCycle === 'yearly') {
        nextD.setFullYear(nextD.getFullYear() + 1);
      } else if (billingCycle === 'weekly') {
        nextD.setDate(nextD.getDate() + 7);
      } else if (billingCycle === 'quarterly') {
        nextD.setMonth(nextD.getMonth() + 3);
      } else {
        // Monthly
        nextD.setMonth(nextD.getMonth() + 1);
      }
      nextBillingDate = nextD.toISOString().split('T')[0];
    }

    // 5. Serial number extraction
    const serialMatch = rawText.match(/(?:serial(?:\s*number)?|s\/n|sn|imei)[\s:#]*([A-Z0-9-]{6,25})/i);
    if (serialMatch) {
      serial = serialMatch[1].trim();
      itemType = 'warranty'; // If serial number is present, it's typically hardware
    }

    // 6. Warranty Expiry Date calculation
    const durationMatch = rawText.match(/(\d+)\s*(?:year|yr|month|mo)s?\s*(?:limited\s*)?warranty/i);
    let durationYears = 1;
    if (durationMatch) {
      itemType = 'warranty';
      const num = parseInt(durationMatch[1], 10);
      if (/month|mo/i.test(durationMatch[0])) {
        durationYears = Math.max(1, Math.round(num / 12));
      } else {
        durationYears = Math.max(1, num);
      }
    }

    const expD = new Date(validBase.getTime());
    expD.setFullYear(expD.getFullYear() + durationYears);
    expiryDate = expD.toISOString().split('T')[0];

    // Optional filename hints ONLY if OCR text succeeded or filename clearly names a service
    if (!merchant && ocrSucceeded) {
      const lf = filename.toLowerCase();
      if (lf.includes('spotify')) merchant = 'Spotify';
      else if (lf.includes('netflix')) merchant = 'Netflix';
      else if (lf.includes('apple')) merchant = 'Apple';
      else if (lf.includes('bestbuy')) merchant = 'Best Buy';
      else if (lf.includes('amazon')) merchant = 'Amazon';
    }

    return {
      imageUri: uri,
      fileType,
      fileName: filename,
      merchant: merchant || '',
      amount: total,
      date: detectedDate,
      serialNumber: serial,
      confidence: ocrSucceeded ? (lines.length > 0 ? 0.95 : 0.7) : 0,
      ocrSucceeded,
      rawText,
      itemType,
      category,
      billingCycle,
      nextBillingDate,
      brand: brand || (itemType === 'warranty' ? merchant : ''),
      expiryDate,
    };
  },
};
