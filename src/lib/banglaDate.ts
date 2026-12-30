/**
 * Revised 2019 Bangladesh Bangla Calendar (Bangla Academy revision)
 * and exact Asia/Dhaka (BST, UTC+6) timestamp formatting.
 *
 * Pure TypeScript, zero external dependencies — works identically in
 * browsers, Node.js, and Cloudflare Workers.
 */

export const BANGLA_MONTHS_EN = [
  'Boishakh',
  'Joishtho',
  'Asharh',
  'Srabon',
  'Bhadro',
  'Ashwin',
  'Kartik',
  'Ogrohayon',
  'Poush',
  'Magh',
  'Falgun',
  'Chaitra',
] as const;

export const BANGLA_MONTHS_BN = [
  'বৈশাখ',
  'জ্যৈষ্ঠ',
  'আষাঢ়',
  'শ্রাবণ',
  'ভাদ্র',
  'আশ্বিন',
  'কার্তিক',
  'অগ্রহায়ণ',
  'পৌষ',
  'মাঘ',
  'ফাল্গুন',
  'চৈত্র',
] as const;

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function isGregorianLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export interface DhakaParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour24: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
}

export interface BanglaCalendarDate {
  day: number;
  monthIndex: number; // 0..11 (Boishakh..Chaitra)
  monthEn: string;
  monthBn: string;
  year: number;
  formattedEn: string; // e.g. "15 Poush 1433 BS"
  formattedBn: string; // e.g. "১৫ পৌষ ১৪৩৩ বঙ্গাব্দ"
}

export interface DualCalendarTimestamp {
  isoUtc: string;
  gregorianDateEn: string; // e.g. "30 December 2026"
  gregorianShortEn: string; // e.g. "2026-12-30"
  bangla: BanglaCalendarDate;
  dhakaTimeEn: string; // e.g. "11:42:05 AM BST"
  dhakaTime24En: string; // e.g. "11:42 BST"
  dhakaParts: DhakaParts;
}

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

const GREGORIAN_MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function parseDateInput(input: Date | string | number | null | undefined): Date {
  if (input instanceof Date && !Number.isNaN(input.getTime())) return input;
  if (typeof input === 'number' || typeof input === 'string') {
    const parsed = new Date(input);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export function getDhakaParts(input: Date | string | number | null | undefined): DhakaParts {
  const d = parseDateInput(input);
  const shifted = new Date(d.getTime() + DHAKA_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour24: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

/**
 * Returns Revised 2019 Bangladesh Bangla Calendar month lengths for a given Bangla year.
 * Boishakh–Ashwin = 31 days; Kartik–Magh = 30 days;
 * Falgun = 30 days if the Gregorian year containing February (banglaYear + 594) is a leap year, else 29;
 * Chaitra = 30 days.
 */
export function getBanglaMonthLengths(banglaYear: number): readonly number[] {
  const febGregorianYear = banglaYear + 594;
  const falgunDays = isGregorianLeapYear(febGregorianYear) ? 30 : 29;
  return [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, falgunDays, 30];
}

/**
 * Converts a timestamp (evaluated in Asia/Dhaka BST) into the Revised 2019
 * Bangladesh Bangla Calendar date.
 */
export function toBanglaDate(input: Date | string | number | null | undefined): BanglaCalendarDate {
  const { year: gYear, month: gMonth, day: gDay } = getDhakaParts(input);

  // Pohela Boishakh (1 Boishakh) is permanently fixed on April 14 in the 2019 revision.
  const isOnOrAfterPohelaBoishakh = gMonth > 4 || (gMonth === 4 && gDay >= 14);
  const startGregYear = isOnOrAfterPohelaBoishakh ? gYear : gYear - 1;
  const banglaYear = startGregYear - 593;

  const currentUtcMs = Date.UTC(gYear, gMonth - 1, gDay);
  const pohelaBoishakhUtcMs = Date.UTC(startGregYear, 3, 14); // April 14
  let daysElapsed = Math.floor((currentUtcMs - pohelaBoishakhUtcMs) / 86_400_000);

  const monthLengths = getBanglaMonthLengths(banglaYear);
  let monthIndex = 0;
  while (monthIndex < 11 && daysElapsed >= monthLengths[monthIndex]) {
    daysElapsed -= monthLengths[monthIndex];
    monthIndex += 1;
  }

  const day = daysElapsed + 1;
  const monthEn = BANGLA_MONTHS_EN[monthIndex];
  const monthBn = BANGLA_MONTHS_BN[monthIndex];

  return {
    day,
    monthIndex,
    monthEn,
    monthBn,
    year: banglaYear,
    formattedEn: `${day} ${monthEn} ${banglaYear} BS`,
    formattedBn: `${toBanglaDigits(day)} ${monthBn} ${toBanglaDigits(banglaYear)} বঙ্গাব্দ`,
  };
}

export function formatDhakaTimeEn(parts: DhakaParts, includeSeconds = true): string {
  const period = parts.hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = parts.hour24 % 12 === 0 ? 12 : parts.hour24 % 12;
  const mm = String(parts.minute).padStart(2, '0');
  if (!includeSeconds) {
    return `${hour12}:${mm} ${period} BST`;
  }
  const ss = String(parts.second).padStart(2, '0');
  return `${hour12}:${mm}:${ss} ${period} BST`;
}

export function formatDualCalendarTimestamp(
  input: Date | string | number | null | undefined
): DualCalendarTimestamp {
  const dateObj = parseDateInput(input);
  const parts = getDhakaParts(dateObj);
  const bangla = toBanglaDate(dateObj);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const gregorianShortEn = `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
  const gregorianDateEn = `${parts.day} ${GREGORIAN_MONTHS_EN[parts.month - 1]} ${parts.year}`;

  return {
    isoUtc: dateObj.toISOString(),
    gregorianDateEn,
    gregorianShortEn,
    bangla,
    dhakaTimeEn: formatDhakaTimeEn(parts, true),
    dhakaTime24En: `${pad2(parts.hour24)}:${pad2(parts.minute)} BST`,
    dhakaParts: parts,
  };
}
