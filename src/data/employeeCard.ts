/**
 * Сохранение личной карточки (форма Т-2).
 *
 * Карточка, образование и семья пишутся одним целым вместе с самим
 * сотрудником: половина карточки в базе хуже, чем никакой. Как и с кадровыми
 * операциями (movements.ts), список запросов строится здесь один раз для
 * обеих веток доступа к данным — веб-сервера и нативного режима.
 *
 * Повторяющиеся разделы перезаписываются целиком: форма всегда присылает
 * полный список, и сверять строки по одной незачем.
 */
import { ENTITY_BY_TABLE, insertSql, objectToValues, rowToObject } from './entities';
import type { EmployeeCard, EmployeeCardPayload, EmployeeEducation, EmployeeFamilyMember } from './types';
import { newId } from '../lib/id';
import { AUTO_HIRE_REASON } from './movements';

export interface CardStatement {
  sql: string;
  params: unknown[];
}

export const CARD_TABLES = ['employee_cards', 'employee_education', 'employee_family_members'] as const;

const entity = (table: (typeof CARD_TABLES)[number]) => ENTITY_BY_TABLE.get(table)!;

const filled = (v: unknown) => v !== undefined && v !== null && v !== '';

/** Строки — без крайних пробелов, пустые — «не указано». */
function clean<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj ?? {})) {
    const v = typeof value === 'string' ? value.trim() : value;
    if (filled(v)) out[key] = v;
  }
  return out as T;
}

/**
 * Приводит присланную карточку к виду для записи: убирает пустые строки и
 * пустые записи разделов, назначает id новым строкам, оставляет одно
 * основное образование (первое отмеченное, а если не отмечено ни одно —
 * первое в списке).
 */
export function normalizeCardPayload(payload: EmployeeCardPayload): EmployeeCardPayload {
  const card = clean(payload?.card ?? {});

  const education = (Array.isArray(payload?.education) ? payload.education : [])
    .map((row) => clean(row))
    .filter((row) => Object.keys(row).some((key) => key !== 'id' && key !== 'isMain'));
  const mainIndex = Math.max(0, education.findIndex((row) => row.isMain));
  const educationRows = education.map((row, i) => ({ ...row, id: row.id || newId(), isMain: i === mainIndex }));

  const family = (Array.isArray(payload?.family) ? payload.family : [])
    .map((row) => clean(row))
    .filter((row) => Object.keys(row).some((key) => key !== 'id' && key !== 'relation'))
    .map((row) => ({ ...row, id: row.id || newId() }));

  return { card, education: educationRows, family } as EmployeeCardPayload;
}

/** Строки трёх таблиц в том виде, в каком они окажутся в базе и в сторе. */
export function materializeCard(employeeId: string, payload: EmployeeCardPayload): {
  card: EmployeeCard;
  education: EmployeeEducation[];
  family: EmployeeFamilyMember[];
} {
  return {
    card: { ...payload.card, id: employeeId, employeeId },
    education: payload.education.map((row, i) => ({ ...row, id: row.id || newId(), employeeId, orderIndex: i, isMain: Boolean(row.isMain) })),
    family: payload.family.map((row, i) => ({ ...row, id: row.id || newId(), employeeId, orderIndex: i })),
  };
}

/** Удаление карточки сотрудника со всеми разделами. */
export function cardDeleteStatements(employeeId: string): CardStatement[] {
  return CARD_TABLES.map((table) => ({ sql: `DELETE FROM ${table} WHERE employee_id = ?`, params: [employeeId] }));
}

/**
 * Запросы записи карточки: прежняя удаляется, новая вставляется. Ожидает
 * уже нормализованную карточку (normalizeCardPayload).
 */
export function cardStatements(employeeId: string, payload: EmployeeCardPayload): CardStatement[] {
  const rows = materializeCard(employeeId, payload);
  const cards = entity('employee_cards');
  const education = entity('employee_education');
  const family = entity('employee_family_members');
  return [
    ...cardDeleteStatements(employeeId),
    { sql: insertSql(cards), params: [employeeId, ...objectToValues(cards, rows.card)] },
    ...rows.education.map((row) => ({ sql: insertSql(education), params: [row.id, ...objectToValues(education, row)] })),
    ...rows.family.map((row) => ({ sql: insertSql(family), params: [row.id, ...objectToValues(family, row)] })),
  ];
}

// ---- Защита от удаления ----
//
// Личная карточка — архивный документ: её хранят и после увольнения.
// Поэтому сотрудника, у которого карточка заполнена или по которому
// проведены кадровые операции, удалить нельзя — только уволить. Стереть
// такие данные можно лишь полным сбросом системы. Удаление остаётся для
// ошибочно заведённых записей.

/**
 * Поля, которые карточка получает сама: части ФИО, буква картотеки, дата
 * заполнения, адрес по умолчанию из настроек. По ним одним карточка ещё не
 * считается заполненной — иначе нельзя было бы удалить даже дубль,
 * заведённый по ошибке минуту назад.
 */
const AUTO_FIELDS = new Set(['id', 'employeeId', 'lastName', 'firstName', 'middleName', 'alphabetLetter', 'cardFilledDate', 'homeAddress']);

/** Заполнена ли личная карточка кадровиком. */
export function cardHasData(card: Partial<EmployeeCard> | null | undefined, educationCount = 0, familyCount = 0): boolean {
  if (educationCount > 0 || familyCount > 0) return true;
  if (!card) return false;
  return Object.entries(card).some(([key, value]) => !AUTO_FIELDS.has(key) && filled(typeof value === 'string' ? value.trim() : value));
}

/** Запросы для проверки перед удалением; параметр у всех — id сотрудника. */
export const DELETE_GUARD_SQL = {
  card: 'SELECT * FROM employee_cards WHERE employee_id = ?',
  education: 'SELECT count(*) AS c FROM employee_education WHERE employee_id = ?',
  family: 'SELECT count(*) AS c FROM employee_family_members WHERE employee_id = ?',
  // Запись «Приём», созданная вместе с карточкой, удалению не мешает.
  movements: `SELECT count(*) AS c FROM movements WHERE employee_id = ? AND NOT (type = 'hire' AND reason = '${AUTO_HIRE_REASON}')`,
} as const;

/**
 * Почему сотрудника нельзя удалить (код errors.*), или null. card — строка
 * employee_cards как есть из базы (snake_case) либо уже объект приложения.
 */
export function deletionBlocker(facts: { card?: Record<string, unknown> | null; education: number; family: number; movements: number }): string | null {
  const raw = facts.card;
  const card = raw && 'employee_id' in raw ? rowToObject(entity('employee_cards'), raw) : raw;
  if (cardHasData(card as Partial<EmployeeCard> | null, facts.education, facts.family)) return 'emp.hasCard';
  if (facts.movements > 0) return 'emp.hasMovements';
  return null;
}
