import { describe, expect, it } from 'vitest';
import i18n from '../../src/i18n';
import { buildT2Data, cardTemplateValues, emptyT2Data, T2_FAMILY_LINES } from '../../src/lib/t2Data';
import type { T2Source } from '../../src/lib/t2Data';
import { renderTable } from '../../src/lib/templateBlocks';
import type { Employee, EmployeeFamilyMember, Movement } from '../../src/data/types';

const employee: Employee = {
  id: 'e1', fullName: 'Annaýew Aman Berdi ogly', position: 'Inžener', department: 'IT', status: 'active',
  hireDate: '2020-01-15', birthDate: '1990-03-12', tabNumber: '017', salary: 5000,
};

const family = (n: number): EmployeeFamilyMember[] => Array.from({ length: n }, (_, i) => ({
  id: `f${i}`, employeeId: 'e1', relation: i === 0 ? 'spouse_wife' : 'son', fullName: `Agza ${i + 1}`, birthYear: 2000 + i, orderIndex: i,
}));

function source(lang: 'ru' | 'tk' | 'en', patch: Partial<T2Source> = {}): T2Source {
  return {
    employee,
    card: {
      id: 'e1', employeeId: 'e1', gender: 'female', maritalStatus: 'married', alphabetLetter: 'A',
      tradeUnionMember: true, totalExperience: 'P5Y3M10D', passportSeries: 'I-MR', passportNumber: '123456',
      passportIssueDate: '2010-06-01',
    },
    education: [
      { id: 'ed1', employeeId: 'e1', level: 'higher', institutionName: 'TDU', graduationYear: 2012, studyForm: 'evening', isMain: true, orderIndex: 0, documentType: 'diploma', documentNumber: 'A-1' },
      { id: 'ed2', employeeId: 'e1', level: 'vocational_school', institutionName: 'Hünärment', graduationYear: 2008, isMain: false, orderIndex: 1 },
    ],
    family: family(2),
    movements: [],
    timeOff: [
      { id: 'v1', employeeId: 'e1', type: 'vacation', dateFrom: '2024-07-01', dateTo: '2024-07-24', days: 24, status: 'approved' },
      { id: 'v2', employeeId: 'e1', type: 'vacation', dateFrom: '2025-07-01', dateTo: '2025-07-10', days: 10, status: 'pending' },
      { id: 's1', employeeId: 'e1', type: 'sick', dateFrom: '2024-02-01', dateTo: '2024-02-05', days: 5, status: 'approved' },
    ],
    orgName: 'Baýramaly pagta arassalaýyş',
    today: '2026-10-30',
    t: i18n.getFixedT(lang) as T2Source['t'],
    money: (n) => String(n),
    ...patch,
  };
}

describe('личная карточка Т-2: данные для печати', () => {
  it('печатается на языке документа', () => {
    const tk = buildT2Data(source('tk'));
    expect(tk.sex).toBe('A');
    expect(tk.marital).toBe('durmuşa çykan');
    expect(tk.tradeUnion).toBe('hawa');
    expect(tk.totalExperience).toBe('5 ý. 3 aý 10 gün');
    expect(tk.birth).toEqual({ day: '12', month: 'mart', year: '1990' });
    expect(tk.eduHigher).toBe('TDU, 2012 ý.');
    expect(tk.eduVocational).toBe('Hünärment, 2008 ý.');
    expect(tk.issueDate).toBe('"1" iýun 2010 ý.');

    const ru = buildT2Data(source('ru'));
    expect(ru.sex).toBe('Ж');
    expect(ru.marital).toBe('замужем');
    expect(ru.totalExperience).toBe('5 л. 3 мес. 10 дн.');
    expect(ru.issueDate).toBe('«1» июня 2010 г.');
    expect(ru.diplomaNumber).toBe('A-1');

    const en = buildT2Data(source('en'));
    expect(en.sex).toBe('F');
    expect(en.eduHigher).toBe('TDU, 2012');
  });

  it('семейное положение — по полу', () => {
    const male = buildT2Data(source('ru', { card: { id: 'e1', employeeId: 'e1', gender: 'male', maritalStatus: 'married' } }));
    expect(male.marital).toBe('женат');
    const unknown = buildT2Data(source('ru', { card: { id: 'e1', employeeId: 'e1', maritalStatus: 'single' } }));
    expect(unknown.marital).toBe('холост / не замужем');
  });

  it('стаж на предприятии — от приёма до даты печати или увольнения', () => {
    expect(buildT2Data(source('ru')).experienceHere).toBe('6 л. 9 мес. 15 дн.');
    const dismissed = buildT2Data(source('ru', { employee: { ...employee, status: 'dismissed', dismissalDate: '2021-01-15' } }));
    expect(dismissed.experienceHere).toBe('1 л. 0 мес. 0 дн.');
  });

  it('раздел III: приём из карточки, если операции приёма нет, затем переводы', () => {
    const transfer: Movement = {
      id: 'm1', employeeId: 'e1', type: 'transfer', date: '2023-05-01', fromPosition: 'Inžener', toPosition: 'Uly inžener',
      fromDepartment: 'IT', toDepartment: 'IT', fromSalary: 4000, toSalary: 6000, orderNo: '15-K',
    };
    const d = buildT2Data(source('tk', { movements: [transfer] }));
    expect(d.appointments).toEqual([
      { date: '15.01.2020', department: 'IT', position: 'Inžener', salary: '4000', basis: '' },
      { date: '01.05.2023', department: 'IT', position: 'Uly inžener', salary: '6000', basis: '№ 15-K buýruk' },
    ]);
  });

  it('раздел IV — только утверждённые ежегодные отпуска', () => {
    const d = buildT2Data(source('ru'));
    expect(d.leaves).toEqual([{ type: 'ежегодный отпуск', period: 'за 2024 г.', from: '01.07.2024', to: '24.07.2024', basis: '' }]);
  });

  it('лишние члены семьи переносятся в раздел V', () => {
    const d = buildT2Data(source('ru', { family: family(T2_FAMILY_LINES + 2) }));
    expect(d.familyLines).toHaveLength(T2_FAMILY_LINES);
    expect(d.familyLines[0]).toBe('жена Agza 1, 2000 г. р.');
    expect(d.additional).toContain('Состав семьи (продолжение): сын Agza 5, 2004 г. р.; сын Agza 6, 2005 г. р.');
  });

  it('форма обучения — код для зачёркивания остальных вариантов', () => {
    expect(buildT2Data(source('ru')).studyForm).toBe('evening');
  });

  it('пустой бланк — без данных', () => {
    const blank = buildT2Data(source('ru', { employee: null }));
    expect(blank).toEqual(emptyT2Data('Baýramaly pagta arassalaýyş'));
  });
});

describe('переменные личной карточки в шаблонах', () => {
  it('значения и строки-циклы таблицы', () => {
    const { values, collections } = cardTemplateValues(source('ru'));
    expect(values).toMatchObject({ maritalStatus: 'замужем', childrenCount: '1', passportNumber: '123456', tabNumber: '017' });
    // Пустое не подставляется — маркер останется виден.
    expect(values.phone).toBeUndefined();

    const t = i18n.getFixedT('ru') as (key: string) => string;
    const block = {
      id: '1', type: 'table',
      content: JSON.stringify({
        columns: ['Родство', 'ФИО', 'Год'],
        rows: [['{{family.relation}}', '{{family.fullName}}', '{{family.birthYear}}'], ['Итого детей', '{{childrenCount}}', '']],
      }),
    };
    const table = renderTable(block, values, t, collections);
    expect(table.rows).toEqual([
      ['жена', 'Agza 1', '2000 г.'],
      ['сын', 'Agza 2', '2001 г.'],
      ['Итого детей', '1', ''],
    ]);
    // Без сотрудника коллекций нет — строка остаётся с маркерами.
    expect(renderTable(block, {}, t).rows[0]).toEqual(['{{family.relation}}', '{{family.fullName}}', '{{family.birthYear}}']);
  });
});
