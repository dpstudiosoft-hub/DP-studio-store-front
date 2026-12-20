// Reusable Bangladesh mobile phone validation & normalization helpers.
// Pure TypeScript with zero browser/Node globals so both src/ and workers/ share the exact same logic.

const BENGALI_DIGIT_OFFSET = 0x09e6; // '০'

export const BD_PHONE_ERROR_EN =
  'Please enter a valid Bangladesh mobile number: 11 digits (01XXXXXXXXX), 13 digits (8801XXXXXXXXX), or +8801XXXXXXXXX. Bengali numerals (০-৯) are also accepted.';

export const BD_PHONE_ERROR_BN =
  'সঠিক বাংলাদেশি মোবাইল নম্বর লিখুন: ১১ ডিজিট (01XXXXXXXXX), ১৩ ডিজিট (8801XXXXXXXXX), অথবা +8801XXXXXXXXX। বাংলা সংখ্যা (০-৯) গ্রহণযোগ্য।';

export function getBdPhoneErrorMessage(lang: 'bn' | 'en' = 'en'): string {
  return lang === 'bn' ? BD_PHONE_ERROR_BN : BD_PHONE_ERROR_EN;
}

/**
 * Converts Bengali digits (০-৯) to standard ASCII digits (0-9).
 */
export function toAsciiDigits(raw: string): string {
  if (!raw) return '';
  return String(raw).replace(/[\u09E6-\u09EF]/g, (ch) =>
    String(ch.charCodeAt(0) - BENGALI_DIGIT_OFFSET)
  );
}

/**
 * Strips whitespace, dashes, dots, and parentheses after converting Bengali digits.
 */
function cleanPhonePunctuation(raw: string): string {
  return toAsciiDigits(raw)
    .trim()
    .replace(/[\s\-().]+/g, '');
}

/**
 * Accepts valid Bangladesh mobile numbers in any of these formats:
 *  - 11 digits: 01XXXXXXXXX (operator prefix 013-019)
 *  - 13 digits: 8801XXXXXXXXX
 *  - +88 followed by 11 digits: +8801XXXXXXXXX
 * Bengali numerals (০-৯) are converted automatically before matching.
 *
 * Returns canonical 11-digit format `01XXXXXXXXX`, or `null` when invalid.
 */
export function normalizeBdPhone(raw: string): string | null {
  const cleaned = cleanPhonePunctuation(raw);
  if (!cleaned) return null;
  const match = /^(\+?88)?(01[3-9]\d{8})$/.exec(cleaned);
  return match ? match[2] : null;
}

/**
 * Returns true if the input represents a valid Bangladesh mobile number
 * in 11-digit, 13-digit, or +8801... format (ASCII or Bengali numerals).
 */
export function isValidBdPhone(raw: string): boolean {
  return normalizeBdPhone(raw) !== null;
}

/**
 * Best-effort digit normalization for legacy database records, partial search,
 * and order tracking comparisons. Converts Bengali numerals first.
 */
export function normalizeBdPhoneDigits(raw: string): string {
  const digits = toAsciiDigits(raw || '').replace(/\D+/g, '');
  if (digits.startsWith('880') && digits.length >= 13) return digits.slice(2);
  if (digits.startsWith('88') && digits.length >= 12) return digits.slice(2);
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`;
  return digits;
}

/**
 * Returns a canonical deduplication key for client merging:
 * canonical 11-digit BD mobile if valid, else normalized digits (>= 6 digits), else ''.
 */
export function getBdPhoneDedupeKey(raw: string): string {
  const canonical = normalizeBdPhone(raw);
  if (canonical) return canonical;
  const digits = normalizeBdPhoneDigits(raw);
  return digits.length >= 6 ? digits : '';
}

/**
 * Compares an input phone (ASCII or Bengali digits, any BD format) against a stored phone.
 */
export function phonesMatchForTracking(inputPhone: string, storedPhone: string): boolean {
  const canonA = normalizeBdPhone(inputPhone);
  const canonB = normalizeBdPhone(storedPhone);
  if (canonA && canonB) {
    return canonA === canonB;
  }
  const a = normalizeBdPhoneDigits(inputPhone);
  const b = normalizeBdPhoneDigits(storedPhone);
  if (a.length < 6 || b.length < 6) return false;
  if (a === b) return true;
  return a.slice(-8) === b.slice(-8);
}
