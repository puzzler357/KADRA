import { useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Plus, Trash2, AlertCircle } from 'lucide-react';
import {
  EDUCATION_DOCUMENTS, EDUCATION_LEVELS, FAMILY_RELATIONS, GENDERS, MARITAL_STATUSES, MILITARY_COMPOSITIONS,
  MILITARY_FITNESS, STUDY_FORMS,
} from '../lib/validation';
import { CARD_SECTIONS, emptyEducation, emptyFamily, sectionOfError } from '../lib/cardDraft';
import type { CardDraft, CardField, CardPeriodField, CardSection, EducationDraft, FamilyDraft } from '../lib/cardDraft';
import { alphabetLetterOf } from '../lib/personName';
import type { NameParts } from '../lib/personName';

export const fieldClass = 'w-full bg-[var(--background)] border border-[var(--border-color)] rounded-xl px-4 py-2 text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent-500 aria-[invalid=true]:border-rose-500';

/**
 * Сворачиваемый раздел панели сотрудника. Свёрнутый раздел не теряет
 * введённого: значения живут в черновике формы, а не в полях.
 */
export function FormSection({ id, title, open, onToggle, hasErrors, children }: {
  id: string;
  title: string;
  open: boolean;
  onToggle: () => void;
  hasErrors?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section className="border border-[var(--border-color)] rounded-xl">
      <h3>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`${id}-body`}
          className="w-full flex items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-primary hover:bg-surface-hover rounded-xl"
        >
          <span className="flex items-center gap-2">
            {title}
            {hasErrors && (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-label={t('card.sectionHasErrors')} />
            )}
          </span>
          <ChevronDown className={`w-4 h-4 text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      </h3>
      {open && <div id={`${id}-body`} className="px-4 pb-4 pt-1 space-y-4">{children}</div>}
    </section>
  );
}

interface Props {
  draft: CardDraft;
  onChange: (draft: CardDraft) => void;
  /** Фамилия, имя или отчество изменены — форма пересобирает ФИО. */
  onNamesChange: (parts: NameParts) => void;
  /** Ошибки cardErrors: путь поля -> код errors.card.*. */
  errors: Record<string, string>;
  /** Какие разделы раскрыты; управляет форма, чтобы раскрыть раздел с ошибкой. */
  open: Set<string>;
  onToggle: (section: string) => void;
}

const currentYear = () => new Date().getFullYear();

export default function EmployeeCardSections({ draft, onChange, onNamesChange, errors, open, onToggle }: Props) {
  const { t } = useTranslation();
  const errorSections = new Set(Object.keys(errors).map(sectionOfError));

  const set = (key: CardField, value: string) => {
    const fields = { ...draft.fields, [key]: value };
    let letterTouched = draft.letterTouched;
    if (key === 'alphabetLetter') letterTouched = value.trim() !== '';
    if (key === 'lastName' && !letterTouched) fields.alphabetLetter = alphabetLetterOf(value);
    onChange({ ...draft, fields, letterTouched });
    if (key === 'lastName' || key === 'firstName' || key === 'middleName') {
      onNamesChange({ lastName: fields.lastName, firstName: fields.firstName, middleName: fields.middleName });
    }
  };
  const setPeriod = (key: CardPeriodField, part: 'years' | 'months' | 'days', value: string) =>
    onChange({ ...draft, periods: { ...draft.periods, [key]: { ...draft.periods[key], [part]: value } } });

  const setEducation = (index: number, patch: Partial<EducationDraft>) => {
    const education = draft.education.map((e, i) => {
      if (i === index) return { ...e, ...patch };
      // Основное образование одно: отметили другое — с этого снимаем.
      return patch.isMain ? { ...e, isMain: false } : e;
    });
    onChange({ ...draft, education });
  };
  const setFamily = (index: number, patch: Partial<FamilyDraft>) =>
    onChange({ ...draft, family: draft.family.map((f, i) => (i === index ? { ...f, ...patch } : f)) });

  const err = (path: string) => errors[path];
  const message = (path: string) => (err(path) ? t(`errors.${err(path)}`) : undefined);

  const field = (key: CardField, label: string, opts: { type?: string; placeholder?: string; hint?: string; multiline?: boolean; maxLength?: number } = {}) => (
    <Field id={`card-${key}`} label={label} error={message(key)} hint={opts.hint}>
      {opts.multiline ? (
        <textarea
          id={`card-${key}`}
          rows={3}
          value={draft.fields[key]}
          onChange={(e) => set(key, e.target.value)}
          className={`${fieldClass} resize-y`}
        />
      ) : (
        <input
          id={`card-${key}`}
          type={opts.type ?? 'text'}
          value={draft.fields[key]}
          onChange={(e) => set(key, e.target.value)}
          placeholder={opts.placeholder}
          maxLength={opts.maxLength}
          aria-invalid={Boolean(err(key))}
          className={fieldClass}
        />
      )}
    </Field>
  );

  const year = (key: CardField, label: string) => (
    <Field id={`card-${key}`} label={label} error={message(key)}>
      <YearInput id={`card-${key}`} value={draft.fields[key]} onChange={(v) => set(key, v)} invalid={Boolean(err(key))} placeholder={t('card.yearPh')} />
    </Field>
  );

  const select = (key: CardField, label: string, options: { value: string; label: string }[]) => (
    <Field id={`card-${key}`} label={label} error={message(key)}>
      <select id={`card-${key}`} value={draft.fields[key]} onChange={(e) => set(key, e.target.value)} aria-invalid={Boolean(err(key))} className={fieldClass}>
        <option value="">{t('card.notSpecified')}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  );

  const yesNo = (key: CardField, label: string) =>
    select(key, label, [{ value: 'yes', label: t('card.yes') }, { value: 'no', label: t('card.no') }]);

  const period = (key: CardPeriodField, label: string) => (
    <fieldset>
      <legend className="block text-sm font-medium mb-2">{label}</legend>
      <div className="grid grid-cols-3 gap-2">
        {(['years', 'months', 'days'] as const).map((part) => (
          <label key={part} className="flex items-center gap-1.5 text-xs text-muted">
            <input
              type="number"
              min={0}
              max={part === 'years' ? 80 : part === 'months' ? 11 : 30}
              inputMode="numeric"
              value={draft.periods[key][part]}
              onChange={(e) => setPeriod(key, part, e.target.value)}
              aria-invalid={Boolean(err(key))}
              aria-label={`${label}: ${t(`card.${part}`)}`}
              className={fieldClass}
            />
            <span aria-hidden>{t(`card.${part}`)}</span>
          </label>
        ))}
      </div>
      {message(key) && <p role="alert" className="text-rose-600 dark:text-rose-400 text-xs mt-1">{message(key)}</p>}
    </fieldset>
  );

  const dict = (group: string, codes: readonly string[], sub = '') =>
    codes.map((code) => ({ value: code, label: t(`t2.dict.${group}.${code}${sub}`) }));

  const children = draft.family.filter((f) => f.relation === 'son' || f.relation === 'daughter').length;

  const sectionProps = (section: CardSection) => ({
    id: `card-section-${section}`,
    title: t(`card.sections.${section}`),
    open: open.has(section),
    onToggle: () => onToggle(section),
    hasErrors: errorSections.has(section),
  });

  const body: Record<CardSection, ReactNode> = {
    personal: (
      <>
        <div className="grid grid-cols-2 gap-4">
          {field('personalCardNumber', t('card.personalCardNumber'))}
          {select('gender', t('card.gender'), dict('gender', GENDERS))}
        </div>
        <div className="grid grid-cols-3 gap-3">
          {field('lastName', t('card.lastName'))}
          {field('firstName', t('card.firstName'))}
          {field('middleName', t('card.middleName'))}
        </div>
        <p className="text-xs text-muted -mt-2">{t('card.namesHint')}</p>
        {field('alphabetLetter', t('card.alphabetLetter'), { hint: t('card.alphabetHint'), maxLength: 2 })}
        {field('birthPlace', t('card.birthPlace'))}
        {field('nationality', t('card.nationality'))}
        <div className="grid grid-cols-2 gap-4">
          {field('partyMembership', t('card.partyMembership'))}
          {year('partyJoinYear', t('card.partyJoinYear'))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          {yesNo('youthUnionMember', t('card.youthUnionMember'))}
          {year('youthUnionSinceYear', t('card.youthUnionSinceYear'))}
        </div>
        {yesNo('tradeUnionMember', t('card.tradeUnionMember'))}
      </>
    ),
    education: (
      <>
        {draft.education.length === 0 && <p className="text-sm text-muted">{t('card.edu.empty')}</p>}
        {draft.education.map((e, i) => {
          const p = (name: string) => `education.${i}.${name}`;
          const id = (name: string) => `card-edu-${i}-${name}`;
          return (
            <fieldset key={e.key} className="border border-dashed border-[var(--border-color)] rounded-xl p-3 space-y-3">
              <div className="flex items-center justify-between">
                <legend className="text-sm font-medium">{t('card.edu.item', { n: i + 1 })}</legend>
                <button
                  type="button"
                  onClick={() => onChange({ ...draft, education: draft.education.filter((_, j) => j !== i) })}
                  aria-label={t('card.edu.remove', { n: i + 1 })}
                  className="p-1.5 text-rose-700 dark:text-rose-400 rounded-lg hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field id={id('level')} label={t('card.edu.level')} error={message(p('level'))}>
                  <select id={id('level')} value={e.level} onChange={(ev) => setEducation(i, { level: ev.target.value })} className={fieldClass}>
                    <option value="">{t('card.notSpecified')}</option>
                    {dict('education', EDUCATION_LEVELS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                {e.level === 'incomplete_secondary' ? (
                  <Field id={id('grades')} label={t('card.edu.gradesCompleted')} error={message(p('gradesCompleted'))}>
                    <input id={id('grades')} type="number" min={1} max={12} value={e.gradesCompleted} onChange={(ev) => setEducation(i, { gradesCompleted: ev.target.value })} aria-invalid={Boolean(err(p('gradesCompleted')))} className={fieldClass} />
                  </Field>
                ) : (
                  <Field id={id('studyForm')} label={t('card.edu.studyForm')} error={message(p('studyForm'))}>
                    <select id={id('studyForm')} value={e.studyForm} onChange={(ev) => setEducation(i, { studyForm: ev.target.value })} className={fieldClass}>
                      <option value="">{t('card.notSpecified')}</option>
                      {dict('studyForm', STUDY_FORMS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                )}
              </div>
              <div className="grid grid-cols-[1fr_7rem] gap-3">
                <Field id={id('inst')} label={t('card.edu.institutionName')}>
                  <input id={id('inst')} value={e.institutionName} onChange={(ev) => setEducation(i, { institutionName: ev.target.value })} className={fieldClass} />
                </Field>
                <Field id={id('year')} label={t('card.edu.graduationYear')} error={message(p('graduationYear'))}>
                  <YearInput id={id('year')} value={e.graduationYear} onChange={(v) => setEducation(i, { graduationYear: v })} invalid={Boolean(err(p('graduationYear')))} placeholder={t('card.yearPh')} />
                </Field>
              </div>
              <Field id={id('spec')} label={t('card.edu.specialty')}>
                <input id={id('spec')} value={e.specialty} onChange={(ev) => setEducation(i, { specialty: ev.target.value })} className={fieldClass} />
              </Field>
              <Field id={id('qual')} label={t('card.edu.qualification')}>
                <input id={id('qual')} value={e.qualification} onChange={(ev) => setEducation(i, { qualification: ev.target.value })} className={fieldClass} />
              </Field>
              <div className="grid grid-cols-3 gap-3">
                <Field id={id('doc')} label={t('card.edu.documentType')}>
                  <select id={id('doc')} value={e.documentType} onChange={(ev) => setEducation(i, { documentType: ev.target.value })} className={fieldClass}>
                    <option value="">{t('card.notSpecified')}</option>
                    {dict('document', EDUCATION_DOCUMENTS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                <Field id={id('docNo')} label={t('card.edu.documentNumber')}>
                  <input id={id('docNo')} value={e.documentNumber} onChange={(ev) => setEducation(i, { documentNumber: ev.target.value })} className={fieldClass} />
                </Field>
                <Field id={id('docDate')} label={t('card.edu.documentDate')} error={message(p('documentDate'))}>
                  <input id={id('docDate')} type="date" value={e.documentDate} onChange={(ev) => setEducation(i, { documentDate: ev.target.value })} aria-invalid={Boolean(err(p('documentDate')))} className={fieldClass} />
                </Field>
              </div>
              <Field id={id('note')} label={t('card.edu.note')}>
                <input id={id('note')} value={e.note} onChange={(ev) => setEducation(i, { note: ev.target.value })} className={fieldClass} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={e.isMain} onChange={(ev) => setEducation(i, { isMain: ev.target.checked })} className="rounded" />
                {t('card.edu.isMain')}
              </label>
            </fieldset>
          );
        })}
        <AddButton onClick={() => onChange({ ...draft, education: [...draft.education, emptyEducation(draft.education.length === 0)] })}>
          {t('card.edu.add')}
        </AddButton>
      </>
    ),
    experience: (
      <>
        {field('mainProfession', t('card.mainProfession'))}
        {period('experienceInProfession', t('card.experienceInProfession'))}
        {period('totalExperience', t('card.totalExperience'))}
        {period('continuousExperience', t('card.continuousExperience'))}
        <p className="text-xs text-muted">{t('card.experienceHint')}</p>
        {field('lastWorkplace', t('card.lastWorkplace'))}
        {field('lastPosition', t('card.lastPosition'))}
        <div className="grid grid-cols-2 gap-4">
          {field('lastDismissalDate', t('card.lastDismissalDate'), { type: 'date' })}
          {field('lastDismissalReason', t('card.lastDismissalReason'))}
        </div>
      </>
    ),
    family: (
      <>
        {select('maritalStatus', t('card.maritalStatus'), dict('marital', MARITAL_STATUSES, '.any'))}
        {draft.family.length === 0 && <p className="text-sm text-muted">{t('card.fam.empty')}</p>}
        {draft.family.map((f, i) => {
          const p = (name: string) => `family.${i}.${name}`;
          const id = (name: string) => `card-fam-${i}-${name}`;
          return (
            <fieldset key={f.key} className="border border-dashed border-[var(--border-color)] rounded-xl p-3 space-y-3">
              <div className="flex items-center justify-between">
                <legend className="text-sm font-medium">{t('card.fam.item', { n: i + 1 })}</legend>
                <button
                  type="button"
                  onClick={() => onChange({ ...draft, family: draft.family.filter((_, j) => j !== i) })}
                  aria-label={t('card.fam.remove', { n: i + 1 })}
                  className="p-1.5 text-rose-700 dark:text-rose-400 rounded-lg hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-[1fr_7rem] gap-3">
                <Field id={id('relation')} label={t('card.fam.relation')} error={message(p('relation'))}>
                  <select id={id('relation')} value={f.relation} onChange={(ev) => setFamily(i, { relation: ev.target.value })} className={fieldClass}>
                    {dict('relation', FAMILY_RELATIONS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                <Field id={id('year')} label={t('card.fam.birthYear')} error={message(p('birthYear'))}>
                  <YearInput id={id('year')} value={f.birthYear} onChange={(v) => setFamily(i, { birthYear: v })} invalid={Boolean(err(p('birthYear')))} placeholder={t('card.yearPh')} />
                </Field>
              </div>
              <Field id={id('name')} label={t('card.fam.fullName')} error={message(p('fullName'))}>
                <input id={id('name')} value={f.fullName} onChange={(ev) => setFamily(i, { fullName: ev.target.value })} aria-invalid={Boolean(err(p('fullName')))} className={fieldClass} />
              </Field>
            </fieldset>
          );
        })}
        <div className="flex items-center justify-between gap-3">
          <AddButton onClick={() => onChange({ ...draft, family: [...draft.family, emptyFamily()] })}>{t('card.fam.add')}</AddButton>
          {children > 0 && <span className="text-xs text-muted">{t('card.fam.children', { count: children })}</span>}
        </div>
      </>
    ),
    passport: (
      <>
        <div className="grid grid-cols-2 gap-4">
          {field('passportSeries', t('card.passportSeries'))}
          {field('passportNumber', t('card.passportNumber'))}
        </div>
        {field('passportIssuedBy', t('card.passportIssuedBy'))}
        {field('passportIssueDate', t('card.passportIssueDate'), { type: 'date' })}
        {field('homeAddress', t('card.homeAddress'))}
        {field('phone', t('card.phone'), { type: 'tel', placeholder: t('card.phonePh') })}
      </>
    ),
    military: (
      <>
        <div className="grid grid-cols-2 gap-4">
          {field('militaryGroup', t('card.militaryGroup'))}
          {field('militaryCategory', t('card.militaryCategory'))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          {select('militaryComposition', t('card.militaryComposition'), dict('composition', MILITARY_COMPOSITIONS))}
          {field('militaryRank', t('card.militaryRank'))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          {field('militarySpecialtyNumber', t('card.militarySpecialtyNumber'))}
          {select('militaryFitness', t('card.militaryFitness'), dict('fitness', MILITARY_FITNESS))}
        </div>
        {field('militaryOffice', t('card.militaryOffice'))}
        {field('specialRegistrationNumber', t('card.specialRegistrationNumber'))}
      </>
    ),
    extra: (
      <>
        {field('additionalInfo', t('card.additionalInfo'), { multiline: true })}
        {field('cardFilledDate', t('card.cardFilledDate'), { type: 'date', hint: t('card.cardFilledHint') })}
        <p className="text-xs text-muted">{t('card.dismissalInfo')}</p>
      </>
    ),
  };

  return (
    <>
      {CARD_SECTIONS.map((section) => (
        <FormSection key={section} {...sectionProps(section)}>{body[section]}</FormSection>
      ))}
    </>
  );
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-2">{label}</label>
      {children}
      {error && <p role="alert" className="text-rose-600 dark:text-rose-400 text-xs mt-1">{error}</p>}
      {!error && hint && <p className="text-xs text-muted mt-1">{hint}</p>}
    </div>
  );
}

/** Год: четыре цифры; браузер не даст ввести букву или пятую цифру. */
function YearInput({ id, value, onChange, invalid, placeholder }: { id: string; value: string; onChange: (v: string) => void; invalid: boolean; placeholder?: string }) {
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      pattern="\d{4}"
      maxLength={4}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
      placeholder={placeholder}
      aria-invalid={invalid}
      title={`1900–${currentYear()}`}
      className={fieldClass}
    />
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1 text-sm text-accent-700 dark:text-accent-300 hover:underline">
      <Plus className="w-4 h-4" /> {children}
    </button>
  );
}

/** Раскрытые разделы: «Основное» открыто, остальные свёрнуты. */
export function useOpenSections() {
  const [open, setOpen] = useState<Set<string>>(() => new Set(['main']));
  const toggle = (section: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(section)) next.delete(section);
    else next.add(section);
    return next;
  });
  const reveal = (sections: Iterable<string>) => setOpen((prev) => new Set([...prev, ...sections]));
  return { open, toggle, reveal };
}
