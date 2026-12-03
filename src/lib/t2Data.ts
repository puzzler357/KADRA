/**
 * Данные личной карточки (форма Т-2) в печатном виде.
 *
 * Из карточки, образования, семьи, кадровых операций и отпусков собираются
 * готовые строки на языке документа (не интерфейса): подписи справочников,
 * названия месяцев, «ý./г.», стаж. Свободный текст — ФИО, адрес, названия
 * учебных заведений — печатается как введён.
 *
 * Отсюда же берутся значения переменных для обычных шаблонов конструктора,
 * чтобы {{maritalStatus}} в справке и п. 15 карточки не разошлись.
 */
import type {
  Employee, EmployeeCard, EmployeeEducation, EmployeeFamilyMember, Movement, TimeOffRequest,
} from '../data/types';
import { parsePeriod, periodBetween } from './period';
import type { Period } from './period';
import { splitFullName } from './personName';
import { isIsoDate } from './validation';
import { isAutoHire } from '../data/movements';

export type DocLang = 'tk' | 'ru' | 'en';
export const DOC_LANGS: DocLang[] = ['tk', 'ru', 'en'];

export type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Строк назначений и отпусков на обороте — как в бумажном бланке. */
export const T2_TABLE_ROWS = 13;
/** Строк «состав семьи» на лицевой стороне (пп. 16–19). */
export const T2_FAMILY_LINES = 4;

export interface T2Source {
  employee: Employee | null;
  card?: EmployeeCard;
  education: EmployeeEducation[];
  family: EmployeeFamilyMember[];
  movements: Movement[];
  timeOff: TimeOffRequest[];
  orgName: string;
  /** Дата печати, ГГГГ-ММ-ДД: от неё считается стаж на предприятии. */
  today: string;
  /** Переводчик, привязанный к языку документа. */
  t: Translate;
  money: (amount: number) => string;
}

export interface DateParts { day: string; month: string; year: string }

export interface T2Appointment { date: string; department: string; position: string; salary: string; basis: string }
export interface T2Leave { type: string; period: string; from: string; to: string; basis: string }

export interface T2Data {
  orgName: string;
  cardNumber: string;
  sex: string;
  tabNumber: string;
  letter: string;
  lastName: string;
  firstName: string;
  middleName: string;
  birth: DateParts;
  birthPlace: string;
  nationality: string;
  party: string;
  partyYear: string;
  youth: string;
  youthSince: string;
  tradeUnion: string;
  eduLevel: string;
  eduHigher: string;
  eduVocational: string;
  /** Код формы обучения: остальные варианты на бланке зачёркиваются. */
  studyForm: string;
  eduNote: string;
  specialty: string;
  diplomaNumber: string;
  diplomaDate: DateParts;
  qualification: string;
  mainProfession: string;
  professionExperience: string;
  totalExperience: string;
  continuousExperience: string;
  experienceHere: string;
  lastWork: string;
  lastDismissal: string;
  marital: string;
  familyLines: string[];
  passport: string;
  issuedBy: string;
  issueDate: string;
  address: string;
  phone: string;
  filled: DateParts;
  military: {
    group: string; category: string; composition: string; rank: string;
    specialty: string; fitness: string; office: string; special: string;
  };
  appointments: T2Appointment[];
  leaves: T2Leave[];
  additional: string;
  termination: string;
}

const EMPTY_DATE: DateParts = { day: '', month: '', year: '' };

/** Пустой бланк: все графы пустые, таблицы без строк. */
export function emptyT2Data(orgName = ''): T2Data {
  return {
    orgName, cardNumber: '', sex: '', tabNumber: '', letter: '', lastName: '', firstName: '', middleName: '',
    birth: EMPTY_DATE, birthPlace: '', nationality: '', party: '', partyYear: '', youth: '', youthSince: '',
    tradeUnion: '', eduLevel: '', eduHigher: '', eduVocational: '', studyForm: '', eduNote: '', specialty: '',
    diplomaNumber: '', diplomaDate: EMPTY_DATE, qualification: '', mainProfession: '', professionExperience: '',
    totalExperience: '', continuousExperience: '', experienceHere: '', lastWork: '', lastDismissal: '', marital: '',
    familyLines: [], passport: '', issuedBy: '', issueDate: '', address: '', phone: '', filled: EMPTY_DATE,
    military: { group: '', category: '', composition: '', rank: '', specialty: '', fitness: '', office: '', special: '' },
    appointments: [], leaves: [], additional: '', termination: '',
  };
}

// ---- Форматирование на языке документа ----

export const numericDate = (iso: string | null | undefined): string =>
  isIsoDate(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '';

export function dateParts(iso: string | null | undefined, t: Translate, monthForm: 'monthsNom' | 'monthsGen' = 'monthsGen'): DateParts {
  if (!isIsoDate(iso)) return EMPTY_DATE;
  return {
    day: String(Number(iso.slice(8, 10))),
    month: t(`t2.${monthForm}.m${Number(iso.slice(5, 7))}`),
    year: iso.slice(0, 4),
  };
}

/** «12» марта 2020 г. / "12" mart 2020 ý. / 12 March 2020. */
export function longDate(iso: string | null | undefined, t: Translate): string {
  if (!isIsoDate(iso)) return '';
  const p = dateParts(iso, t);
  return t('t2.fmt.date', { d: p.day, m: p.month, y: p.year });
}

export const yearText = (year: number | string | null | undefined, t: Translate): string =>
  year === undefined || year === null || year === '' ? '' : t('t2.fmt.year', { y: year });

export const periodText = (period: Period | null, t: Translate): string =>
  period ? t('t2.fmt.period', { y: period.years, m: period.months, d: period.days }) : '';

const yesNo = (value: boolean | undefined, t: Translate): string =>
  value === undefined ? '' : t(`t2.dict.yesNo.${value ? 'yes' : 'no'}`);

const dict = (group: string, code: string | undefined, t: Translate): string =>
  code ? t(`t2.dict.${group}.${code}`, { defaultValue: code }) : '';

const join = (parts: (string | undefined)[], sep = ', '): string => parts.filter((p) => p && p.trim() !== '').join(sep);

function educationLevel(e: EmployeeEducation | undefined, t: Translate): string {
  if (!e?.level) return '';
  const level = dict('education', e.level, t);
  return e.level === 'incomplete_secondary' && e.gradesCompleted
    ? `${level} (${t('t2.fmt.grades', { n: e.gradesCompleted })})`
    : level;
}

const institutionLine = (e: EmployeeEducation | undefined, t: Translate): string =>
  e ? join([e.institutionName, yearText(e.graduationYear, t)]) : '';

// ---- Строки разделов ----

/** Раздел III: приём и переводы по возрастанию даты. */
export function appointmentRows(src: Pick<T2Source, 'employee' | 'movements' | 't' | 'money'>): T2Appointment[] {
  const { employee, t, money } = src;
  if (!employee) return [];
  const own = src.movements
    .filter((m) => m.employeeId === employee.id && (m.type === 'hire' || m.type === 'transfer'))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  const salary = (amount: number | undefined) => (amount && amount > 0 ? money(amount) : '');
  // У приёма, заведённого вместе с карточкой, приказа нет — графа остаётся пустой.
  const basis = (m: Movement) => (m.orderNo ? t('t2.orderBasis', { no: m.orderNo }) : isAutoHire(m) ? '' : m.reason ?? '');

  const rows: T2Appointment[] = own.map((m) => ({
    date: numericDate(m.date),
    department: m.toDepartment || m.fromDepartment || '',
    position: m.toPosition || m.fromPosition || '',
    salary: salary(m.toSalary > 0 ? m.toSalary : m.fromSalary),
    basis: basis(m),
  }));

  // Приём, проведённый до появления журнала операций, — из карточки:
  // первая строка раздела III должна быть всегда.
  if (!own.some((m) => m.type === 'hire')) {
    const firstTransfer = own[0];
    rows.unshift({
      date: numericDate(employee.hireDate),
      department: firstTransfer?.fromDepartment || employee.department,
      position: firstTransfer?.fromPosition || employee.position,
      salary: salary(firstTransfer ? firstTransfer.fromSalary : employee.salary),
      basis: '',
    });
  }
  return rows;
}

/** Раздел IV: утверждённые ежегодные отпуска. */
export function leaveRows(src: Pick<T2Source, 'employee' | 'timeOff' | 't'>): T2Leave[] {
  const { employee, t } = src;
  if (!employee) return [];
  return src.timeOff
    .filter((r) => r.employeeId === employee.id && r.type === 'vacation' && r.status === 'approved')
    .slice()
    .sort((a, b) => a.dateFrom.localeCompare(b.dateFrom))
    .map((r) => ({
      type: dict('leave', r.type, t),
      period: t('t2.leaveFor', { year: r.dateFrom.slice(0, 4) }),
      from: numericDate(r.dateFrom),
      to: numericDate(r.dateTo),
      basis: r.comment ?? '',
    }));
}

function familyLine(f: EmployeeFamilyMember, t: Translate): string {
  const name = join([dict('relation', f.relation, t), f.fullName], ' ');
  return f.birthYear ? t('t2.fmt.personYear', { name, year: f.birthYear }) : name;
}

/** Все данные карточки для печати. */
export function buildT2Data(src: T2Source): T2Data {
  const { employee, card: c, t } = src;
  if (!employee) return emptyT2Data(src.orgName);

  const names = c?.lastName || c?.firstName || c?.middleName
    ? { lastName: c.lastName ?? '', firstName: c.firstName ?? '', middleName: c.middleName ?? '' }
    : splitFullName(employee.fullName);

  const education = src.education.filter((e) => e.employeeId === employee.id).sort((a, b) => a.orderIndex - b.orderIndex);
  const main = education.find((e) => e.isMain) ?? education[0];
  const higher = [main, ...education].find((e) => e && (e.level === 'higher' || e.level === 'secondary_vocational'));
  const vocational = [main, ...education].find((e) => e && e.level === 'vocational_school');
  const used = new Set([main, higher, vocational].filter(Boolean));
  const otherEducation = education
    .filter((e) => !used.has(e))
    .map((e) => join([educationLevel(e, t), institutionLine(e, t)], ' — '));

  const family = src.family.filter((f) => f.employeeId === employee.id).sort((a, b) => a.orderIndex - b.orderIndex);
  const familyLines = family.map((f) => familyLine(f, t));

  const dismissal = src.movements
    .filter((m) => m.employeeId === employee.id && m.type === 'dismissal')
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const termination = employee.dismissalDate
    ? join([dismissal?.reason, dismissal?.orderNo ? t('t2.orderBasis', { no: dismissal.orderNo }) : '', longDate(employee.dismissalDate, t)])
    : '';

  // То, что не уместилось на лицевой стороне, переносится в раздел V.
  const additional = [
    c?.additionalInfo ?? '',
    familyLines.length > T2_FAMILY_LINES ? `${t('t2.familyMore')}: ${familyLines.slice(T2_FAMILY_LINES).join('; ')}` : '',
  ].filter(Boolean).join('\n');

  const gender = c?.gender;
  const end = employee.dismissalDate && employee.dismissalDate < src.today ? employee.dismissalDate : src.today;

  return {
    orgName: src.orgName,
    // Отдельный номер карточки заводят не везде; без него в бланк идёт
    // табельный номер, а не пустая графа.
    cardNumber: c?.personalCardNumber || employee.tabNumber || '',
    sex: gender ? t(`t2.dict.sexShort.${gender}`) : '',
    tabNumber: employee.tabNumber ?? '',
    letter: c?.alphabetLetter ?? '',
    ...names,
    birth: dateParts(employee.birthDate, t, 'monthsNom'),
    birthPlace: c?.birthPlace ?? '',
    nationality: c?.nationality ?? '',
    party: c?.partyMembership ?? '',
    partyYear: yearText(c?.partyJoinYear, t),
    youth: yesNo(c?.youthUnionMember, t),
    youthSince: yearText(c?.youthUnionSinceYear, t),
    tradeUnion: yesNo(c?.tradeUnionMember, t),
    eduLevel: educationLevel(main, t),
    eduHigher: institutionLine(higher, t),
    eduVocational: institutionLine(vocational, t),
    studyForm: main?.studyForm ?? '',
    eduNote: join([main?.note, ...otherEducation], '; '),
    specialty: main?.specialty ?? '',
    // Вид документа уже в подписи графы: «Dip. / Şahadatnama №».
    diplomaNumber: main?.documentNumber ?? '',
    diplomaDate: dateParts(main?.documentDate, t),
    qualification: main?.qualification ?? '',
    mainProfession: c?.mainProfession ?? '',
    professionExperience: periodText(parsePeriod(c?.experienceInProfession), t),
    totalExperience: periodText(parsePeriod(c?.totalExperience), t),
    continuousExperience: periodText(parsePeriod(c?.continuousExperience), t),
    experienceHere: isIsoDate(employee.hireDate) ? periodText(periodBetween(employee.hireDate, end), t) : '',
    lastWork: join([c?.lastWorkplace, c?.lastPosition]),
    lastDismissal: join([c?.lastDismissalReason, longDate(c?.lastDismissalDate, t)]),
    marital: c?.maritalStatus ? t(`t2.dict.marital.${c.maritalStatus}.${gender ?? 'any'}`) : '',
    familyLines: familyLines.slice(0, T2_FAMILY_LINES),
    passport: join([c?.passportSeries, c?.passportNumber], ' '),
    issuedBy: c?.passportIssuedBy ?? '',
    issueDate: longDate(c?.passportIssueDate, t),
    address: c?.homeAddress ?? '',
    phone: c?.phone ?? '',
    filled: dateParts(c?.cardFilledDate || employee.hireDate, t),
    military: {
      group: c?.militaryGroup ?? '',
      category: c?.militaryCategory ?? '',
      composition: dict('composition', c?.militaryComposition, t),
      rank: c?.militaryRank ?? '',
      specialty: c?.militarySpecialtyNumber ?? '',
      fitness: dict('fitness', c?.militaryFitness, t),
      office: c?.militaryOffice ?? '',
      special: c?.specialRegistrationNumber ?? '',
    },
    appointments: appointmentRows(src).slice(0, T2_TABLE_ROWS),
    leaves: leaveRows(src).slice(0, T2_TABLE_ROWS),
    additional,
    termination,
  };
}

// ---- Переменные для шаблонов конструктора ----

export type TemplateCollections = Record<string, Record<string, string>[]>;

/**
 * Значения {{переменных}} личной карточки и коллекции для строк-циклов
 * таблиц ({{family.fullName}} и т. п.).
 */
export function cardTemplateValues(src: T2Source): { values: Record<string, string>; collections: TemplateCollections } {
  const { employee, card: c, t } = src;
  if (!employee) return { values: {}, collections: {} };
  const d = buildT2Data(src);

  const education = src.education.filter((e) => e.employeeId === employee.id).sort((a, b) => a.orderIndex - b.orderIndex);
  const main = education.find((e) => e.isMain) ?? education[0];
  const family = src.family.filter((f) => f.employeeId === employee.id).sort((a, b) => a.orderIndex - b.orderIndex);
  const appointments = appointmentRows(src);
  const leaves = leaveRows(src);
  const dismissal = src.movements
    .filter((m) => m.employeeId === employee.id && m.type === 'dismissal')
    .sort((a, b) => b.date.localeCompare(a.date))[0];

  const collections: TemplateCollections = {
    education: education.map((e) => ({
      level: educationLevel(e, t),
      institution: e.institutionName ?? '',
      year: yearText(e.graduationYear, t),
      studyForm: dict('studyForm', e.studyForm, t),
      specialty: e.specialty ?? '',
      qualification: e.qualification ?? '',
      document: join([dict('document', e.documentType, t), e.documentNumber, longDate(e.documentDate, t)], ' '),
    })),
    family: family.map((f) => ({
      relation: dict('relation', f.relation, t),
      fullName: f.fullName,
      birthYear: yearText(f.birthYear, t),
    })),
    appointments: appointments.map((a) => ({ date: a.date, department: a.department, position: a.position, salary: a.salary, basis: a.basis })),
    leaves: leaves.map((l) => ({ type: l.type, period: l.period, from: l.from, to: l.to, basis: l.basis })),
  };

  const values: Record<string, string> = {
    tabNumber: d.tabNumber,
    birthDate: longDate(employee.birthDate, t),
    personalCardNumber: d.cardNumber,
    gender: c?.gender ? t(`t2.dict.gender.${c.gender}`) : '',
    alphabetLetter: d.letter,
    lastName: d.lastName,
    firstName: d.firstName,
    middleName: d.middleName,
    birthPlace: d.birthPlace,
    nationality: d.nationality,
    partyMembership: d.party,
    partyJoinYear: d.partyYear,
    youthUnionMember: d.youth,
    youthUnionSinceYear: d.youthSince,
    tradeUnionMember: d.tradeUnion,
    educationLevel: d.eduLevel,
    institutionName: main?.institutionName ?? '',
    graduationYear: yearText(main?.graduationYear, t),
    studyForm: dict('studyForm', main?.studyForm, t),
    specialty: d.specialty,
    qualification: d.qualification,
    diplomaNumber: main?.documentNumber ?? '',
    diplomaDate: longDate(main?.documentDate, t),
    mainProfession: d.mainProfession,
    experienceInProfession: d.professionExperience,
    totalExperience: d.totalExperience,
    continuousExperience: d.continuousExperience,
    experienceHere: d.experienceHere,
    lastWorkplace: c?.lastWorkplace ?? '',
    lastPosition: c?.lastPosition ?? '',
    lastDismissalDate: longDate(c?.lastDismissalDate, t),
    lastDismissalReason: c?.lastDismissalReason ?? '',
    maritalStatus: d.marital,
    childrenCount: String(family.filter((f) => f.relation === 'son' || f.relation === 'daughter').length),
    passportSeries: c?.passportSeries ?? '',
    passportNumber: c?.passportNumber ?? '',
    passportIssuedBy: d.issuedBy,
    passportIssueDate: d.issueDate,
    homeAddress: d.address,
    phone: d.phone,
    militaryGroup: d.military.group,
    militaryCategory: d.military.category,
    militaryComposition: d.military.composition,
    militaryRank: d.military.rank,
    militarySpecialtyNumber: d.military.specialty,
    militaryFitness: d.military.fitness,
    militaryOffice: d.military.office,
    specialRegistrationNumber: d.military.special,
    additionalInfo: c?.additionalInfo ?? '',
    cardFilledDate: longDate(c?.cardFilledDate || employee.hireDate, t),
    dismissalDate: longDate(employee.dismissalDate, t),
    dismissalReason: dismissal?.reason ?? '',
    educationList: collections.education.map((e) => join([e.level, e.institution, e.year])).join('\n'),
    familyList: family.map((f) => familyLine(f, t)).join('\n'),
    appointmentsList: appointments.map((a) => `${a.date} — ${join([a.department, a.position, a.salary])}${a.basis ? ` (${a.basis})` : ''}`).join('\n'),
    leavesList: leaves.map((l) => `${join([l.type, l.period])}: ${l.from} – ${l.to}`).join('\n'),
  };
  // Пустое значение не подставляется: переменная останется видимым маркером.
  for (const key of Object.keys(values)) if (values[key] === '') delete values[key];
  return { values, collections };
}

/** Переменные личной карточки — для списка вставки в конструкторе. */
export const CARD_VARIABLES = [
  'tabNumber', 'birthDate', 'personalCardNumber', 'gender', 'alphabetLetter', 'lastName', 'firstName', 'middleName',
  'birthPlace', 'nationality', 'partyMembership', 'partyJoinYear', 'youthUnionMember', 'youthUnionSinceYear',
  'tradeUnionMember', 'educationLevel', 'institutionName', 'graduationYear', 'studyForm', 'specialty', 'qualification',
  'diplomaNumber', 'diplomaDate', 'mainProfession', 'experienceInProfession', 'totalExperience', 'continuousExperience',
  'experienceHere', 'lastWorkplace', 'lastPosition', 'lastDismissalDate', 'lastDismissalReason', 'maritalStatus',
  'childrenCount', 'passportSeries', 'passportNumber', 'passportIssuedBy', 'passportIssueDate', 'homeAddress', 'phone',
  'militaryGroup', 'militaryCategory', 'militaryComposition', 'militaryRank', 'militarySpecialtyNumber', 'militaryFitness',
  'militaryOffice', 'specialRegistrationNumber', 'additionalInfo', 'cardFilledDate', 'dismissalDate', 'dismissalReason',
] as const;

export const LIST_VARIABLES = ['educationList', 'familyList', 'appointmentsList', 'leavesList'] as const;

/** Поля коллекций для строк-циклов таблиц. */
export const LOOP_VARIABLES: Record<string, string[]> = {
  education: ['level', 'institution', 'year', 'studyForm', 'specialty', 'qualification', 'document'],
  family: ['relation', 'fullName', 'birthYear'],
  appointments: ['date', 'department', 'position', 'salary', 'basis'],
  leaves: ['type', 'period', 'from', 'to', 'basis'],
};
