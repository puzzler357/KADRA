/**
 * Списки архива: уволенные сотрудники и личные карточки.
 *
 * Отбор по букве, по датам и сортировка по ФИО одинаковы в обоих списках,
 * поэтому собраны здесь. Сравнение строк — по правилам языка интерфейса:
 * в туркменском алфавите Ç идёт после C, Ň — после N, Ý — после Y, и
 * простое сравнение кодов символов их перемешало бы.
 */
import type { Employee, EmployeeCard, Movement } from '../data/types';
import { alphabetLetterOf, splitFullName } from './personName';

export function makeCollator(lang: string): Intl.Collator {
  try {
    return new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  } catch {
    return new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
  }
}

/** Буква картотеки: из личной карточки, иначе первая буква фамилии. */
export function employeeLetter(employee: Pick<Employee, 'fullName'>, card?: Pick<EmployeeCard, 'alphabetLetter'>): string {
  return (card?.alphabetLetter || alphabetLetterOf(splitFullName(employee.fullName).lastName)).toLocaleUpperCase();
}

/** Буквы, которые встречаются в списке, — в порядке алфавита. */
export function lettersOf(letters: string[], collator: Intl.Collator): string[] {
  return Array.from(new Set(letters.filter(Boolean))).sort(collator.compare);
}

/** Последняя операция «Увольнение» сотрудника. */
export function lastDismissal(movements: Movement[], employeeId: string): Movement | undefined {
  return movements
    .filter((m) => m.employeeId === employeeId && m.type === 'dismissal')
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}

/** Дата в периоде [from; to]; пустая граница не ограничивает. */
export const inRange = (date: string | null | undefined, from: string, to: string): boolean => {
  if (!from && !to) return true;
  if (!date) return false;
  return (!from || date >= from) && (!to || date <= to);
};

/** Поиск по ФИО и табельному номеру без учёта регистра. */
export const matchesSearch = (employee: Pick<Employee, 'fullName' | 'tabNumber'>, query: string): boolean => {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return true;
  return employee.fullName.toLocaleLowerCase().includes(q) || (employee.tabNumber ?? '').toLocaleLowerCase().includes(q);
};
