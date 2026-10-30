/**
 * Личная карточка в форме сотрудника.
 *
 * Поля формы — строки: пустая строка значит «не указано», годы вводятся
 * текстом, «да/нет» — выбором с третьим вариантом «не указано», стаж — три
 * числа. Здесь черновик собирается из сохранённой карточки и превращается
 * обратно в EmployeeCardPayload для записи.
 */
import type { EmployeeCard, EmployeeCardPayload, EmployeeEducation, EmployeeFamilyMember } from '../data/types';
import { newId } from './id';
import { parsePeriod, toPeriod } from './period';
import { alphabetLetterOf, splitFullName } from './personName';

/** Текстовые поля карточки — вводятся как есть. */
export const CARD_TEXT_FIELDS = [
  'personalCardNumber', 'gender', 'alphabetLetter', 'lastName', 'firstName', 'middleName',
  'birthPlace', 'nationality', 'partyMembership', 'mainProfession',
  'lastWorkplace', 'lastPosition', 'lastDismissalDate', 'lastDismissalReason', 'maritalStatus',
  'passportSeries', 'passportNumber', 'passportIssuedBy', 'passportIssueDate', 'homeAddress', 'phone',
  'militaryGroup', 'militaryCategory', 'militaryComposition', 'militaryRank', 'militarySpecialtyNumber',
  'militaryFitness', 'militaryOffice', 'specialRegistrationNumber', 'additionalInfo', 'cardFilledDate',
] as const;
export const CARD_YEAR_FIELDS = ['partyJoinYear', 'youthUnionSinceYear'] as const;
export const CARD_BOOL_FIELDS = ['youthUnionMember', 'tradeUnionMember'] as const;
export const CARD_PERIOD_FIELDS = ['experienceInProfession', 'totalExperience', 'continuousExperience'] as const;

export type CardTextField = (typeof CARD_TEXT_FIELDS)[number];
export type CardYearField = (typeof CARD_YEAR_FIELDS)[number];
export type CardBoolField = (typeof CARD_BOOL_FIELDS)[number];
export type CardPeriodField = (typeof CARD_PERIOD_FIELDS)[number];
export type CardField = CardTextField | CardYearField | CardBoolField;

export interface PeriodDraft { years: string; months: string; days: string }

export interface EducationDraft {
  /** Ключ строки в форме; совпадает с id записи, если она уже сохранена. */
  key: string;
  level: string;
  gradesCompleted: string;
  institutionName: string;
  graduationYear: string;
  studyForm: string;
  specialty: string;
  qualification: string;
  documentType: string;
  documentNumber: string;
  documentDate: string;
  isMain: boolean;
  note: string;
}

export interface FamilyDraft {
  key: string;
  relation: string;
  fullName: string;
  birthYear: string;
}

export interface CardDraft {
  /** Текстовые поля, годы и «да/нет» ('' | 'yes' | 'no'). */
  fields: Record<CardField, string>;
  periods: Record<CardPeriodField, PeriodDraft>;
  education: EducationDraft[];
  family: FamilyDraft[];
  /**
   * Букву картотеки правили руками — больше не подставляем первую букву
   * фамилии при её изменении.
   */
  letterTouched: boolean;
}

const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v));

export function emptyEducation(isMain = false): EducationDraft {
  return {
    key: newId(), level: '', gradesCompleted: '', institutionName: '', graduationYear: '', studyForm: '',
    specialty: '', qualification: '', documentType: '', documentNumber: '', documentDate: '', isMain, note: '',
  };
}

export function emptyFamily(): FamilyDraft {
  return { key: newId(), relation: 'son', fullName: '', birthYear: '' };
}

/**
 * Черновик из сохранённой карточки. Нет карточки — фамилия, имя и отчество
 * разбираются из ФИО, адрес берётся из настроек организации.
 */
export function cardDraftFrom(
  card: EmployeeCard | undefined,
  education: EmployeeEducation[],
  family: EmployeeFamilyMember[],
  fullName: string,
  defaults: { homeAddress?: string } = {},
): CardDraft {
  const fields = {} as Record<CardField, string>;
  for (const key of [...CARD_TEXT_FIELDS, ...CARD_YEAR_FIELDS]) fields[key] = str(card?.[key]);
  for (const key of CARD_BOOL_FIELDS) fields[key] = card?.[key] === undefined ? '' : card[key] ? 'yes' : 'no';

  if (!fields.lastName && !fields.firstName && !fields.middleName) {
    const parts = splitFullName(fullName);
    fields.lastName = parts.lastName;
    fields.firstName = parts.firstName;
    fields.middleName = parts.middleName;
  }
  const autoLetter = alphabetLetterOf(fields.lastName);
  const letterTouched = Boolean(fields.alphabetLetter) && fields.alphabetLetter !== autoLetter;
  if (!fields.alphabetLetter) fields.alphabetLetter = autoLetter;
  if (!card && !fields.homeAddress && defaults.homeAddress) fields.homeAddress = defaults.homeAddress;

  const periods = {} as Record<CardPeriodField, PeriodDraft>;
  for (const key of CARD_PERIOD_FIELDS) {
    const p = parsePeriod(card?.[key]);
    periods[key] = p ? { years: String(p.years), months: String(p.months), days: String(p.days) } : { years: '', months: '', days: '' };
  }

  return {
    fields,
    periods,
    education: education
      .slice()
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((e) => ({
        key: e.id,
        level: str(e.level), gradesCompleted: str(e.gradesCompleted), institutionName: str(e.institutionName),
        graduationYear: str(e.graduationYear), studyForm: str(e.studyForm), specialty: str(e.specialty),
        qualification: str(e.qualification), documentType: str(e.documentType), documentNumber: str(e.documentNumber),
        documentDate: str(e.documentDate), isMain: e.isMain, note: str(e.note),
      })),
    family: family
      .slice()
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((f) => ({ key: f.id, relation: f.relation, fullName: f.fullName, birthYear: str(f.birthYear) })),
    letterTouched,
  };
}

const optText = (v: string): string | undefined => (v.trim() === '' ? undefined : v.trim());
const optNumber = (v: string): number | undefined => (v.trim() === '' ? undefined : Number(v));

/** Черновик -> карточка для записи. Строгая проверка — cardErrors. */
export function cardPayloadFrom(draft: CardDraft): EmployeeCardPayload {
  const card: Record<string, unknown> = {};
  for (const key of CARD_TEXT_FIELDS) card[key] = optText(draft.fields[key]);
  for (const key of CARD_YEAR_FIELDS) card[key] = optNumber(draft.fields[key]);
  for (const key of CARD_BOOL_FIELDS) card[key] = draft.fields[key] === '' ? undefined : draft.fields[key] === 'yes';
  for (const key of CARD_PERIOD_FIELDS) card[key] = toPeriod(draft.periods[key]);

  return {
    card: card as EmployeeCardPayload['card'],
    education: draft.education.map((e) => ({
      id: e.key,
      level: optText(e.level) as EmployeeEducation['level'],
      gradesCompleted: e.level === 'incomplete_secondary' ? optNumber(e.gradesCompleted) : undefined,
      institutionName: optText(e.institutionName),
      graduationYear: optNumber(e.graduationYear),
      studyForm: optText(e.studyForm) as EmployeeEducation['studyForm'],
      specialty: optText(e.specialty),
      qualification: optText(e.qualification),
      documentType: optText(e.documentType) as EmployeeEducation['documentType'],
      documentNumber: optText(e.documentNumber),
      documentDate: optText(e.documentDate),
      isMain: e.isMain,
      note: optText(e.note),
    })),
    family: draft.family.map((f) => ({
      id: f.key,
      relation: f.relation as EmployeeFamilyMember['relation'],
      fullName: f.fullName.trim(),
      birthYear: optNumber(f.birthYear),
    })),
  };
}

/** Раздел формы, к которому относится ошибка с путём из cardErrors. */
export function sectionOfError(path: string): CardSection {
  if (path.startsWith('education.')) return 'education';
  if (path.startsWith('family.') || path === 'maritalStatus') return 'family';
  if (path.startsWith('passport') || path === 'phone' || path === 'homeAddress') return 'passport';
  if (path.startsWith('military') || path === 'specialRegistrationNumber') return 'military';
  if ((CARD_PERIOD_FIELDS as readonly string[]).includes(path) || path.startsWith('last') || path === 'mainProfession') return 'experience';
  if (path === 'additionalInfo' || path === 'cardFilledDate') return 'extra';
  return 'personal';
}

export const CARD_SECTIONS = ['personal', 'education', 'experience', 'family', 'passport', 'military', 'extra'] as const;
export type CardSection = (typeof CARD_SECTIONS)[number];
