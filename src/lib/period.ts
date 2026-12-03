/**
 * Стаж: годы, месяцы, дни.
 *
 * В базе хранится ISO-периодом «P5Y3M10D» — одна колонка вместо трёх, и
 * значение однозначно читается без знания о том, как его вводили.
 */

export interface Period {
  years: number;
  months: number;
  days: number;
}

const PERIOD_PATTERN = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?$/;

/** ISO-период -> годы/месяцы/дни. null — значения нет или оно испорчено. */
export function parsePeriod(value: string | null | undefined): Period | null {
  if (!value) return null;
  const match = PERIOD_PATTERN.exec(value.trim());
  if (!match || value.trim() === 'P') return null;
  return {
    years: Number(match[1] ?? 0),
    months: Number(match[2] ?? 0),
    days: Number(match[3] ?? 0),
  };
}

export const isValidPeriod = (value: string | null | undefined): boolean =>
  !value || parsePeriod(value) !== null;

/**
 * Годы/месяцы/дни из формы -> ISO-период. Пустые поля — ноль; все три
 * пустые — стаж не указан (undefined), а не «0 дней».
 */
export function toPeriod(parts: { years?: number | string | null; months?: number | string | null; days?: number | string | null }): string | undefined {
  const raw = [parts.years, parts.months, parts.days];
  if (raw.every((v) => v === undefined || v === null || v === '')) return undefined;
  const [years, months, days] = raw.map((v) => Math.max(0, Math.trunc(Number(v) || 0)));
  return `P${years}Y${months}M${days}D`;
}

const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Календарная разница между датами ГГГГ-ММ-ДД: 2020-01-15 → 2021-03-10 —
 * 1 год 1 месяц 23 дня. Раньше начала — нулевой период.
 */
export function periodBetween(fromIso: string, toIso: string): Period {
  if (!fromIso || !toIso || toIso <= fromIso) return { years: 0, months: 0, days: 0 };
  const [fy, fm, fd] = fromIso.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = toIso.slice(0, 10).split('-').map(Number);
  let years = ty - fy;
  let months = tm - fm;
  let days = td - fd;
  if (days < 0) {
    months -= 1;
    // Занимаем месяц, предшествующий конечной дате. День начала не может
    // быть больше его длины: 31.01 → 01.03 — это 1 месяц 1 день.
    const prevMonth = tm - 1 === 0 ? 12 : tm - 1;
    const prevYear = tm - 1 === 0 ? ty - 1 : ty;
    const length = daysInMonth(prevYear, prevMonth);
    days = td + (length - Math.min(fd, length));
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days };
}
