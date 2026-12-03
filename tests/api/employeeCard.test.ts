import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { api, startApi, stopApi, ensureOwner } from './helpers';

beforeAll(async () => {
  await startApi();
  await ensureOwner();
});
afterAll(stopApi);

const employee = {
  fullName: 'Annaýew Aman Berdi ogly',
  position: 'Инженер',
  department: 'IT',
  status: 'active',
  hireDate: '2024-03-01',
  birthDate: '1990-05-12',
};

const card = {
  card: {
    gender: 'male',
    lastName: 'Annaýew',
    firstName: 'Aman',
    middleName: 'Berdi ogly',
    birthPlace: '  ş. Baýramaly  ',
    partyJoinYear: 2010,
    tradeUnionMember: false,
    totalExperience: 'P5Y3M10D',
    maritalStatus: 'married',
    passportSeries: 'I-MR',
    passportNumber: '123456',
    passportIssueDate: '2010-06-01',
    phone: '+993 65 123456',
  },
  education: [
    { level: 'higher', institutionName: 'TDU', graduationYear: 2012, studyForm: 'full_time', isMain: false },
    { level: 'vocational_school', institutionName: 'Hünärment mekdebi', graduationYear: 2008, isMain: false },
  ],
  family: [
    { relation: 'spouse_wife', fullName: 'Annaýewa Maýsa', birthYear: 1992 },
    { relation: 'son', fullName: 'Annaýew Merdan', birthYear: 2015 },
    // Пустая строка формы — в базу не попадает.
    { relation: 'son', fullName: '' },
  ],
};

const rowsOf = async (route: string, employeeId: string) =>
  ((await api('GET', `/api/${route}`)).body as any[]).filter((r) => r.employeeId === employeeId);

describe('личная карточка (Т-2) вместе с сотрудником', () => {
  it('сохраняется при создании, перезаписывается при правке и не даёт удалить сотрудника', async () => {
    const created = await api('POST', '/api/employees', { ...employee, card });
    expect(created.status).toBe(200);
    const id: string = created.body.id;

    const [saved] = await rowsOf('employee-cards', id);
    expect(saved).toMatchObject({
      id, gender: 'male', birthPlace: 'ş. Baýramaly', partyJoinYear: 2010, tradeUnionMember: false,
      totalExperience: 'P5Y3M10D', passportNumber: '123456',
    });
    // Не заполненное — не указано, а не «нет» и не ноль.
    expect(saved.youthUnionMember).toBeUndefined();
    expect(saved.youthUnionSinceYear).toBeUndefined();

    const education = await rowsOf('employee-education', id);
    expect(education.map((e) => e.institutionName)).toEqual(['TDU', 'Hünärment mekdebi']);
    // Основное не отмечено — основным становится первое.
    expect(education.map((e) => e.isMain)).toEqual([true, false]);

    const family = await rowsOf('employee-family', id);
    expect(family.map((f) => f.fullName)).toEqual(['Annaýewa Maýsa', 'Annaýew Merdan']);

    // Правка без card карточку не трогает.
    expect((await api('PUT', `/api/employees/${id}`, { position: 'Старший инженер' })).status).toBe(200);
    expect(await rowsOf('employee-family', id)).toHaveLength(2);

    // Правка с card перезаписывает разделы целиком.
    const edited = { ...card, family: [card.family[1]] };
    expect((await api('PUT', `/api/employees/${id}`, { card: edited })).status).toBe(200);
    expect((await rowsOf('employee-family', id)).map((f) => f.fullName)).toEqual(['Annaýew Merdan']);

    // Заполненная карточка — архивный документ: сотрудник не удаляется.
    const refused = await api('DELETE', `/api/employees/${id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('emp.hasCard');
    expect((await api('GET', '/api/employees')).body.some((e: any) => e.id === id)).toBe(true);
    expect(await rowsOf('employee-cards', id)).toHaveLength(1);
    expect(await rowsOf('employee-family', id)).toHaveLength(1);
  });

  it('уволенный сохраняет карточку, удалить его нельзя', async () => {
    const { body } = await api('POST', '/api/employees', employee);
    const id: string = body.id;
    const dismissal = await api('POST', '/api/movements/apply', { employeeId: id, type: 'dismissal', date: '2025-01-10', reason: 'по собственному желанию' });
    expect(dismissal.status).toBe(200);
    const refused = await api('DELETE', `/api/employees/${id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('emp.hasMovements');
    const saved = (await api('GET', '/api/employees')).body.find((e: any) => e.id === id);
    expect(saved).toMatchObject({ status: 'dismissed', dismissalDate: '2025-01-10' });
  });

  it('ошибочно заведённого — без карточки и операций — удалить можно, пустая карточка уходит с ним', async () => {
    const created = await api('POST', '/api/employees', {
      ...employee,
      card: { card: { lastName: 'Annaýew', firstName: 'Aman', alphabetLetter: 'A', homeAddress: 'ş. Baýramaly' }, education: [], family: [] },
    });
    const id: string = created.body.id;
    expect(await rowsOf('employee-cards', id)).toHaveLength(1);
    expect((await api('DELETE', `/api/employees/${id}`)).status).toBe(200);
    expect(await rowsOf('employee-cards', id)).toHaveLength(0);
  });

  it('сотрудник сохраняется и без карточки — только с прежними обязательными полями', async () => {
    const created = await api('POST', '/api/employees', employee);
    expect(created.status).toBe(200);
    expect(await rowsOf('employee-cards', created.body.id)).toHaveLength(0);
    await api('DELETE', `/api/employees/${created.body.id}`);
  });

  it('карточка с ошибками не записывается, и сотрудник тоже', async () => {
    const before = (await api('GET', '/api/employees')).body.length;
    const bad = {
      ...card,
      card: { ...card.card, partyJoinYear: 3010, passportIssueDate: '1980-01-01', phone: 'abc' },
      family: [{ relation: 'son', fullName: '', birthYear: 2015 }],
    };
    const res = await api('POST', '/api/employees', { ...employee, card: bad });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('card.validation');
    expect(res.body.fields).toMatchObject({
      partyJoinYear: 'card.yearInvalid',
      passportIssueDate: 'card.passportBeforeBirth',
      phone: 'card.phoneInvalid',
      'family.0.fullName': 'card.familyNameRequired',
    });
    expect((await api('GET', '/api/employees')).body.length).toBe(before);
  });
});
