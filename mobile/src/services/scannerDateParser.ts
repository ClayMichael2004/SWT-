// Pure TypeScript date parser for scanned receipts and invoices.
// Supports years 1990-2099, ISO dates, textual months, and unambiguous DD/MM vs MM/DD slash dates.

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function detectUsDatePreference(rawText: string): boolean {
  if (!rawText) return false;
  // Explicit US locale cues: USD / $ without KSh/KES/EUR/GBP, or US ZIP / state abbreviations, or "MM/DD" hint
  const hasUsCurrency = /\bUSD\b|\$/i.test(rawText) && !/\b(?:KES|KSh|EUR|GBP)\b|€|£/i.test(rawText);
  const hasUsAddress = /\b(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\s+\d{5}(?:-\d{4})?\b/.test(rawText);
  const hasExplicitMmDd = /\bMM\s*\/\s*DD\b/i.test(rawText);
  return hasExplicitMmDd || hasUsAddress || hasUsCurrency;
}

export function parseReceiptDates(rawText: string, preferUS?: boolean): string[] {
  if (!rawText) return [];
  const results: string[] = [];
  const seen = new Set<string>();
  const usHint = preferUS !== undefined ? preferUS : detectUsDatePreference(rawText);

  const pushIfValid = (y: number, m: number, d: number) => {
    if (!isValidCalendarDate(y, m, d)) return;
    const iso = formatYmd(y, m, d);
    if (!seen.has(iso)) {
      seen.add(iso);
      results.push(iso);
    }
  };

  // 1. ISO YYYY-MM-DD or YYYY/MM/DD (1990-2099)
  const isoMatches = rawText.matchAll(/\b(199\d|20\d{2})[/-](0?[1-9]|1[0-2])[/-](0?[1-9]|[12]\d|3[01])\b/g);
  for (const m of isoMatches) {
    pushIfValid(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
  }

  // 2. Textual month "Nov 3, 2026", "November 01 2031"
  const textMonthFirst = rawText.matchAll(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(199\d|20\d{2})\b/gi
  );
  for (const m of textMonthFirst) {
    const mon = MONTH_MAP[m[1].slice(0, 3).toLowerCase()];
    if (mon) {
      pushIfValid(parseInt(m[3], 10), mon, parseInt(m[2], 10));
    }
  }

  // 3. Textual day-first "03 Nov 2026" or "12 March, 2030"
  const textDayFirst = rawText.matchAll(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?),?\s+(199\d|20\d{2})\b/gi
  );
  for (const m of textDayFirst) {
    const mon = MONTH_MAP[m[2].slice(0, 3).toLowerCase()];
    if (mon) {
      pushIfValid(parseInt(m[3], 10), mon, parseInt(m[1], 10));
    }
  }

  // 4. Numeric slash/dash dates: DD/MM/YYYY or MM/DD/YYYY (supports 4-digit year 1990-2099)
  const slashMatches = rawText.matchAll(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|[12]\d|3[01])[/-](199\d|20\d{2})\b/g);
  for (const m of slashMatches) {
    const first = parseInt(m[1], 10);
    const second = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);

    if (first > 12 && second <= 12) {
      // Unambiguously DD/MM/YYYY (e.g. 28/05/2026)
      pushIfValid(year, second, first);
    } else if (second > 12 && first <= 12) {
      // Unambiguously MM/DD/YYYY (e.g. 05/28/2026)
      pushIfValid(year, first, second);
    } else if (first <= 12 && second <= 12) {
      // Ambiguous: honor US hint if present, otherwise default DD/MM/YYYY
      if (usHint) {
        pushIfValid(year, first, second);
      } else {
        pushIfValid(year, second, first);
      }
    }
    // Note: if both first > 12 and second > 12, impossible date -> safely ignored!
  }

  return results;
}

export function parseSingleDateFromText(rawText: string, preferUS?: boolean): string | undefined {
  const dates = parseReceiptDates(rawText, preferUS);
  return dates.length > 0 ? dates[0] : undefined;
}
