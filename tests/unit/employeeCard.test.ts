import { describe, expect, it } from 'vitest';
import { parsePeriod, periodBetween, toPeriod } from '../../src/lib/period';
import { alphabetLetterOf, joinFullName, splitFullName } from '../../src/lib/personName';
import { cardErrors } from '../../src/lib/validation';
import { cardHasData, deletionBlocker, normalizeCardPayload } from '../../src/data/employeeCard';
import { employeeLetter, inRange, lettersOf, makeCollator } from '../../src/lib/archiveLists';
import { cardDraftFrom, cardPayloadFrom, sectionOfError } from '../../src/lib/cardDraft';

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

describe('черновик карточки в форме', () => {
  it('новая карточка: ФИО разобрано, буква и адрес по умолчанию', () => {
    const draft = cardDraftFrom(undefined, [], [], 'Şirow Serdar Annaýewiç', { homeAddress: 'ş. Baýramaly' });
    expect(draft.fields).toMatchObject({ lastName: 'Şirow', firstName: 'Serdar', middleName: 'Annaýewiç', alphabetLetter: 'Ş', homeAddress: 'ş. Baýramaly' });
    expect(draft.letterTouched).toBe(false);
  });

  it('сохранённая карточка проходит через форму без потерь', () => {
    const card = {
      id: 'e1', employeeId: 'e1', lastName: 'Иванов', firstName: 'Иван', alphabetLetter: 'Я',
      partyJoinYear: 2001, youthUnionMember: false, totalExperience: 'P3Y0M5D', gender: 'male' as const,
    };
    const education = [{ id: 'ed1', employeeId: 'e1', level: 'higher' as const, graduationYear: 2005, isMain: true, orderIndex: 0 }];
    const family = [{ id: 'f1', employeeId: 'e1', relation: 'son' as const, fullName: 'Иванов Пётр', birthYear: 2010, orderIndex: 0 }];
    const draft = cardDraftFrom(card, education, family, 'Иванов Иван');
    // Буква отличается от первой буквы фамилии — значит, правили руками.
    expect(draft.letterTouched).toBe(true);
    const payload = cardPayloadFrom(draft);
    expect(payload.card).toMatchObject({ lastName: 'Иванов', firstName: 'Иван', alphabetLetter: 'Я', partyJoinYear: 2001, youthUnionMember: false, totalExperience: 'P3Y0M5D', gender: 'male' });
    expect(payload.card.tradeUnionMember).toBeUndefined();
    expect(payload.card.continuousExperience).toBeUndefined();
    expect(payload.education).toEqual([expect.objectContaining({ id: 'ed1', level: 'higher', graduationYear: 2005, isMain: true })]);
    expect(payload.family).toEqual([{ id: 'f1', relation: 'son', fullName: 'Иванов Пётр', birthYear: 2010 }]);
  });

  it('ошибка указывает на нужный раздел формы', () => {
    expect(sectionOfError('education.1.graduationYear')).toBe('education');
    expect(sectionOfError('passportIssueDate')).toBe('passport');
    expect(sectionOfError('totalExperience')).toBe('experience');
    expect(sectionOfError('partyJoinYear')).toBe('personal');
    expect(sectionOfError('family.0.fullName')).toBe('family');
  });
});

describe('защита от удаления', () => {
  it('карточка с одними автоматическими полями — не заполнена', () => {
    expect(cardHasData({ lastName: 'A', firstName: 'B', alphabetLetter: 'A', cardFilledDate: '2020-01-01', homeAddress: 'ş. Baýramaly' })).toBe(false);
    expect(cardHasData({ lastName: 'A', passportNumber: '123' })).toBe(true);
    expect(cardHasData({ lastName: 'A' }, 1, 0)).toBe(true);
    expect(cardHasData(undefined, 0, 1)).toBe(true);
    expect(cardHasData(undefined)).toBe(false);
  });

  it('причина отказа — карточка, затем кадровые операции', () => {
    expect(deletionBlocker({ card: { employee_id: 'e', passport_number: '1' }, education: 0, family: 0, movements: 0 })).toBe('emp.hasCard');
    expect(deletionBlocker({ card: { employee_id: 'e', last_name: 'A' }, education: 0, family: 0, movements: 2 })).toBe('emp.hasMovements');
    expect(deletionBlocker({ card: null, education: 0, family: 0, movements: 0 })).toBeNull();
  });
});

describe('списки архива', () => {
  it('буквы по туркменскому алфавиту и отбор по датам', () => {
    const tk = makeCollator('tk');
    expect(lettersOf(['Ş', 'A', 'Ç', 'S', 'C', 'A'], tk)).toEqual(['A', 'C', 'Ç', 'S', 'Ş']);
    expect(employeeLetter({ fullName: 'şirow Serdar' })).toBe('Ş');
    expect(employeeLetter({ fullName: 'Иванов Иван' }, { alphabetLetter: 'Я' })).toBe('Я');
    expect(inRange('2024-05-01', '2024-01-01', '')).toBe(true);
    expect(inRange('2023-05-01', '2024-01-01', '')).toBe(false);
    expect(inRange('', '', '')).toBe(true);
    expect(inRange('', '2024-01-01', '')).toBe(false);
  });
});
