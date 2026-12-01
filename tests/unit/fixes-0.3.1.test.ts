import { describe, expect, it } from 'vitest';
import i18n from '../../src/i18n';
import { employeeErrors } from '../../src/lib/validation';
import { employeesOutsideStaffing, positionStats, staffingSummary } from '../../src/lib/staffing';
import {
  AUTO_HIRE_REASON, autoHireMovement, autoHireParams, isAutoHire, movementReasonText,
} from '../../src/data/movements';
import { DELETE_GUARD_SQL, deletionBlocker } from '../../src/data/employeeCard';
import { buildT2Data } from '../../src/lib/t2Data';
import type { T2Source } from '../../src/lib/t2Data';
import type { Department, Employee, Movement, Position } from '../../src/data/types';

// Проверки к исправлениям по ручному тестированию 0.3.0 (01.12.2026).

const employee = (over: Partial<Employee> = {}): Employee => ({
  id: 'e1', fullName: 'Annaýew Aman', position: 'ishci', department: 'mehanizasiya bolumi',
  status: 'active', hireDate: '2025-03-03', salary: 0, rate: 1, ...over,
});

describe('дата рождения', () => {
  const today = '2026-12-01';

  it('в будущем — ошибка', () => {
    expect(employeeErrors(employee({ birthDate: '2099-01-01' }), today)).toHaveProperty('birthDate', 'emp.birthDateFuture');
  });

  it('позже даты приёма — ошибка', () => {
    expect(employeeErrors(employee({ birthDate: '2025-05-01' }), today)).toHaveProperty('birthDate', 'emp.hireBeforeBirth');
  });

  it('обычная дата рождения проходит', () => {
    expect(employeeErrors(employee({ birthDate: '1980-04-01' }), today)).toEqual({});
  });

  it('несуществующая дата — «неверная дата», а не «не заполнено»', () => {
    expect(employeeErrors(employee({ birthDate: '2026-02-31' }), today)).toHaveProperty('birthDate', 'emp.dateInvalid');
  });
});

describe('сотрудники вне штатного расписания', () => {
  const departments: Department[] = [
    { id: 'd1', name: 'mehanizasiya bolumi', parentId: null },
    { id: 'd2', name: 'suw ulag bolumi', parentId: null },
  ];

  it('пустое расписание: сотрудник вне штата, сводка нулевая', () => {
    const staff = [employee()];
    expect(staffingSummary(positionStats([], staff, departments)).total).toBe(0);
    expect(employeesOutsideStaffing([], staff, departments).map((e) => e.id)).toEqual(['e1']);
  });

  it('должность есть в расписании своего подразделения — сотрудник в штате', () => {
    const positions: Position[] = [{ id: 'p1', departmentId: 'd1', title: 'ishci', maxCount: 2, salary: 0 }];
    expect(employeesOutsideStaffing(positions, [employee()], departments)).toEqual([]);
  });

  it('та же должность в другом подразделении не засчитывается', () => {
    const positions: Position[] = [{ id: 'p1', departmentId: 'd2', title: 'ishci', maxCount: 2, salary: 0 }];
    expect(employeesOutsideStaffing(positions, [employee()], departments)).toHaveLength(1);
  });

  it('уволенные и сотрудники вне выбранных подразделений не учитываются', () => {
    const staff = [employee(), employee({ id: 'e2', status: 'dismissed' }), employee({ id: 'e3', department: 'suw ulag bolumi' })];
    expect(employeesOutsideStaffing([], staff, departments, new Set(['suw ulag bolumi'])).map((e) => e.id)).toEqual(['e3']);
  });
});

describe('приём при заведении карточки', () => {
  it('для работающего сотрудника создаётся запись «Приём» на дату приёма', () => {
    const m = autoHireMovement('e1', employee({ salary: 5000 }));
    expect(m).toMatchObject({
      id: 'hire-e1', employeeId: 'e1', type: 'hire', date: '2025-03-03',
      toPosition: 'ishci', toDepartment: 'mehanizasiya bolumi', toSalary: 5000, reason: AUTO_HIRE_REASON,
    });
    expect(isAutoHire(m!)).toBe(true);
    // Порядок параметров совпадает с колонками INSERT_AUTO_HIRE_SQL.
    expect(autoHireParams(m!)).toEqual(['hire-e1', 'e1', 'hire', '2025-03-03', 'ishci', 'mehanizasiya bolumi', 0, 5000, AUTO_HIRE_REASON, 'Annaýew Aman']);
  });

  it('уволенному (например, из импорта архива) запись не нужна', () => {
    expect(autoHireMovement('e1', employee({ status: 'dismissed', dismissalDate: '2026-01-01' }))).toBeNull();
  });

  it('в журнале вместо служебного кода — подпись', () => {
    const t = i18n.getFixedT('ru') as (key: string) => string;
    expect(movementReasonText({ type: 'hire', reason: AUTO_HIRE_REASON }, t)).toBe('Заведение карточки сотрудника');
    expect(movementReasonText({ type: 'transfer', reason: 'Заявление' }, t)).toBe('Заявление');
  });

  it('автоматический приём не мешает удалить ошибочно заведённого сотрудника', () => {
    expect(DELETE_GUARD_SQL.movements).toContain(AUTO_HIRE_REASON);
    expect(deletionBlocker({ card: null, education: 0, family: 0, movements: 0 })).toBeNull();
  });
});

describe('личная карточка Т-2: номер', () => {
  const source = (card: Partial<NonNullable<T2Source['card']>> = {}): T2Source => ({
    employee: employee({ tabNumber: '1', birthDate: '1980-04-01' }),
    card: { id: 'e1', employeeId: 'e1', ...card },
    education: [],
    family: [],
    movements: [] as Movement[],
    timeOff: [],
    orgName: 'KADRA',
    today: '2026-12-01',
    t: i18n.getFixedT('ru') as T2Source['t'],
    money: (n) => String(n),
  });

  it('без отдельного номера карточки печатается табельный номер', () => {
    expect(buildT2Data(source()).cardNumber).toBe('1');
  });

  it('заполненный номер карточки важнее табельного', () => {
    expect(buildT2Data(source({ personalCardNumber: 'ЛК-7' })).cardNumber).toBe('ЛК-7');
  });
});

describe('год даты приёма', () => {
  it('опечатка в годе (22026) — ошибка, следующий год — можно', () => {
    expect(employeeErrors(employee({ hireDate: '22026-10-03' }), '2026-12-01')).toHaveProperty('hireDate');
    expect(employeeErrors(employee({ hireDate: '2027-01-10' }), '2026-12-01')).toEqual({});
    expect(employeeErrors(employee({ hireDate: '1899-12-31' }), '2026-12-01')).toHaveProperty('hireDate', 'emp.hireDateRange');
  });
});
