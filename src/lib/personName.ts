/**
 * ФИО одной строкой и по частям.
 *
 * Карточка сотрудника хранит ФИО одной строкой — по ней ищут, сортируют и
 * печатают справки. Личной карточке Т-2 нужны фамилия, имя и отчество
 * раздельно. Правило разбора то же, что в миграции 10 (src/data/schema.ts):
 * первое слово — фамилия, второе — имя, остаток целиком — отчество
 * («Berdi ogly» остаётся вместе).
 */

export interface NameParts {
  lastName: string;
  firstName: string;
  middleName: string;
}

export function splitFullName(fullName: string | null | undefined): NameParts {
  const words = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    lastName: words[0] ?? '',
    firstName: words[1] ?? '',
    middleName: words.slice(2).join(' '),
  };
}

export function joinFullName(parts: Partial<NameParts>): string {
  return [parts.lastName, parts.firstName, parts.middleName]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ');
}

/** Буква картотеки по умолчанию — первая буква фамилии. */
export function alphabetLetterOf(lastName: string | null | undefined): string {
  const first = Array.from(String(lastName ?? '').trim())[0] ?? '';
  return first.toLocaleUpperCase();
}
