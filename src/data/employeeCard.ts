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
import { ENTITY_BY_TABLE, insertSql, objectToValues } from './entities';
import type { EmployeeCard, EmployeeCardPayload, EmployeeEducation, EmployeeFamilyMember } from './types';
import { newId } from '../lib/id';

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
