import { describe, expect, it } from 'vitest';
import { parsePeriod, periodBetween, toPeriod } from '../../src/lib/period';
import { alphabetLetterOf, joinFullName, splitFullName } from '../../src/lib/personName';
import { cardErrors } from '../../src/lib/validation';
import { normalizeCardPayload } from '../../src/data/employeeCard';

describe('стаж как ISO-период', () => {
  it('читается и пишется', () => {
    expect(parsePeriod('P5Y3M10D')).toEqual({ years: 5, months: 3, days: 10 });
    expect(parsePeriod('P2Y')).toEqual({ years: 2, months: 0, days: 0 });
    expect(parsePeriod('P')).toBeNull();
    expect(parsePeriod('5 лет')).toBeNull();
    expect(toPeriod({ years: '5', months: '', days: 3 })).toBe('P5Y0M3D');
    expect(toPeriod({ years: '', months: '', days: '' })).toBeUndefined();
    expect(toPeriod({ years: -2 })).toBe('P0Y0M0D');
  });

  it('разница дат считается по календарю', () => {
    expect(periodBetween('2020-01-15', '2021-03-10')).toEqual({ years: 1, months: 1, days: 23 });
    expect(periodBetween('2024-01-31', '2024-03-01')).toEqual({ years: 0, months: 1, days: 1 });
    expect(periodBetween('2020-05-01', '2020-05-01')).toEqual({ years: 0, months: 0, days: 0 });
    expect(periodBetween('2021-01-01', '2020-01-01')).toEqual({ years: 0, months: 0, days: 0 });
    expect(periodBetween('2019-12-20', '2020-01-05')).toEqual({ years: 0, months: 0, days: 16 });
  });
});

describe('ФИО по частям', () => {
  it('разбирается так же, как в миграции', () => {
    expect(splitFullName('Иванов Иван Иванович')).toEqual({ lastName: 'Иванов', firstName: 'Иван', middleName: 'Иванович' });
    expect(splitFullName('  Annaýew  Aman Berdi ogly ')).toEqual({ lastName: 'Annaýew', firstName: 'Aman', middleName: 'Berdi ogly' });
    expect(splitFullName('Петров')).toEqual({ lastName: 'Петров', firstName: '', middleName: '' });
    expect(joinFullName({ lastName: ' Şirow ', firstName: 'Serdar', middleName: '' })).toBe('Şirow Serdar');
    expect(alphabetLetterOf('şirow')).toBe('Ş');
    expect(alphabetLetterOf('')).toBe('');
  });
});

describe('проверка личной карточки', () => {
  const empty = { card: {}, education: [], family: [] };

  it('пустая карточка — без ошибок', () => {
    expect(cardErrors(empty)).toEqual({});
  });

  it('годы четырёхзначные и не в будущем, паспорт не раньше рождения', () => {
    const errors = cardErrors({
      card: { partyJoinYear: 2030, youthUnionSinceYear: 85, passportIssueDate: '1999-01-01', totalExperience: '5 лет', phone: '12' },
      education: [{ graduationYear: 2027, gradesCompleted: 15, isMain: true, level: 'phd' as never }],
      family: [{ relation: 'son', fullName: ' ', birthYear: 2026 }],
    }, '2000-01-01', '2026-10-30');
    expect(errors).toEqual({
      partyJoinYear: 'card.yearInvalid',
      youthUnionSinceYear: 'card.yearInvalid',
      passportIssueDate: 'card.passportBeforeBirth',
      totalExperience: 'card.periodInvalid',
      phone: 'card.phoneInvalid',
      'education.0.graduationYear': 'card.yearInvalid',
      'education.0.gradesCompleted': 'card.gradesInvalid',
      'education.0.level': 'card.codeInvalid',
      'family.0.fullName': 'card.familyNameRequired',
    });
  });

  it('нормализация убирает пустое и оставляет одно основное образование', () => {
    const result = normalizeCardPayload({
      card: { birthPlace: '  ', nationality: ' türkmen ', tradeUnionMember: false },
      education: [{ isMain: false }, { level: 'higher', isMain: true }, { level: 'vocational_school', isMain: true }],
      family: [{ relation: 'son', fullName: '' }, { relation: 'daughter', fullName: 'Aýna', birthYear: 2012 }],
    });
    expect(result.card).toEqual({ nationality: 'türkmen', tradeUnionMember: false });
    expect(result.education.map((e) => [e.level, e.isMain])).toEqual([['higher', true], ['vocational_school', false]]);
    expect(result.family.map((f) => f.fullName)).toEqual(['Aýna']);
    expect(result.education.every((e) => typeof e.id === 'string' && e.id.length > 0)).toBe(true);
  });
});
