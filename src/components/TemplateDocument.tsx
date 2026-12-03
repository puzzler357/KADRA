import { useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import type { Employee, Template } from '../data/types';
import { useAppStore } from '../store/useAppStore';
import { useDatabaseStore } from '../store/useDatabaseStore';
import { useMoney } from '../lib/money';
import { formatDate, localDateISO } from '../lib/dates';
import { canonicalName, renderTemplate } from '../lib/templateVars';
import type { TemplateValues } from '../lib/templateVars';
import { isT2Template, parseT2Settings, renderTable } from '../lib/templateBlocks';
import { buildT2Data, cardTemplateValues, emptyT2Data } from '../lib/t2Data';
import type { DocLang, T2Source, TemplateCollections } from '../lib/t2Data';
import T2Card from './T2Card';
import type { T2PrintMode } from './T2Card';

/**
 * Язык документа: выбранный при генерации, иначе язык интерфейса (если он
 * из трёх поддерживаемых), иначе русский.
 */
export function defaultDocLang(): DocLang {
  const lang = i18n.language as DocLang;
  return ['tk', 'ru', 'en'].includes(lang) ? lang : 'ru';
}

/**
 * Исходные данные личной карточки сотрудника из сторов — для бланка Т-2 и
 * для переменных обычных шаблонов.
 */
function useT2Source(employee: Employee | null | undefined, lang: DocLang): T2Source {
  const money = useMoney();
  const orgName = useAppStore((s) => s.orgName);
  const { employeeCards, employeeEducation, employeeFamily, movements, timeOffRequests } = useDatabaseStore();
  return useMemo(() => ({
    employee: employee ?? null,
    card: employee ? employeeCards.find((c) => c.employeeId === employee.id) : undefined,
    education: employeeEducation,
    family: employeeFamily,
    movements,
    timeOff: timeOffRequests,
    orgName,
    today: localDateISO(),
    t: i18n.getFixedT(lang) as T2Source['t'],
    money: (amount: number) => money.format(amount),
  }), [employee, employeeCards, employeeEducation, employeeFamily, movements, timeOffRequests, orgName, lang, money]);
}

/**
 * Значения переменных документа.
 *
 * auto — то, что заполняется само: карточка сотрудника, личная карточка
 * (Т-2), «Настройки → Общие», сегодняшняя дата. Введённое вручную важнее:
 * человек правит поле именно тогда, когда карточка его не устраивает.
 * collections — записи для строк-циклов таблиц (семья, образование…).
 */
const NO_MANUAL: Record<string, string> = {};

export function useTemplateValues(
  employee?: Employee | null,
  manual: Record<string, string> = NO_MANUAL,
  lang: DocLang = defaultDocLang(),
): { values: TemplateValues; auto: TemplateValues; collections: TemplateCollections } {
  const money = useMoney();
  const { orgName, orgDirector, orgInn, dateFormat } = useAppStore();
  const source = useT2Source(employee, lang);
  return useMemo(() => {
    const card = cardTemplateValues(source);
    const auto: TemplateValues = {
      orgName,
      today: formatDate(localDateISO(), dateFormat),
      ...(orgDirector ? { director: orgDirector } : {}),
      ...(orgInn ? { inn: orgInn } : {}),
      ...card.values,
      ...(employee ? {
        fullName: employee.fullName,
        position: employee.position,
        department: employee.department,
        salary: money.format(employee.salary ?? 0),
        hireDate: formatDate(employee.hireDate, dateFormat),
      } : {}),
    };
    const values: TemplateValues = { ...auto };
    for (const [name, value] of Object.entries(manual)) {
      if (value !== '') values[canonicalName(name)] = value;
    }
    return { values, auto, collections: card.collections };
  }, [employee, manual, money, orgName, orgDirector, orgInn, dateFormat, source]);
}

/** Как печатать личную карточку (Т-2). */
export interface T2Options {
  lang?: DocLang;
  mode?: T2PrintMode;
  /** Пустой бланк для заполнения от руки. */
  blank?: boolean;
  /** Экранное превью (не область печати). */
  preview?: boolean;
}

/** Бланк Т-2 для сотрудника (или пустой). */
function T2Document({ template, employee, options }: { template: Template; employee?: Employee | null; options: T2Options }) {
  const lang = options.lang ?? defaultDocLang();
  const source = useT2Source(options.blank ? null : employee, lang);
  const data = useMemo(() => (source.employee ? buildT2Data(source) : emptyT2Data(source.orgName)), [source]);
  const block = template.blocks.find((b) => b.type === 't2');
  const { rotation } = parseT2Settings(block?.content);
  return <T2Card data={data} t={source.t} mode={options.mode ?? 'both'} rotation={rotation} preview={options.preview} />;
}

/**
 * Документ по шаблону: белый лист с чёрным текстом в любой теме.
 * Текст выводится React-узлами, а не HTML-строкой: ФИО из импорта с «<» и
 * прочими символами больше не может сломать разметку документа.
 *
 * Шаблон с блоком «Форма Т-2» печатается бланком личной карточки: ему нужны
 * сотрудник и параметры печати (t2), остальные блоки такого шаблона не
 * выводятся.
 */
export function TemplateDocument({ template, values, collections, className = '', employee, t2 = {} }: {
  template: Template;
  values: TemplateValues;
  collections?: TemplateCollections;
  className?: string;
  employee?: Employee | null;
  t2?: T2Options;
}) {
  const { t } = useTranslation();
  if (isT2Template(template)) {
    return <T2Document template={template} employee={employee} options={t2} />;
  }
  return (
    <article className={`template-document bg-white text-black ${className}`}>
      <h1 className="text-2xl font-bold mb-8 text-center">{template.name}</h1>
      <div className="text-sm leading-relaxed">
        {template.blocks.map((block) => {
          if (block.type === 'signature') {
            return (
              <div key={block.id} className="flex justify-between gap-8 mt-16 mb-8">
                <div className="w-[30%] border-t border-black pt-2 text-center text-sm">{t('builder.employeeSignature')}</div>
                <div className="w-[30%] border-t border-black pt-2 text-center text-sm">
                  {t('builder.headSignature')}
                  {values.director && <div className="mt-1">{values.director}</div>}
                </div>
              </div>
            );
          }
          if (block.type === 'table') {
            const table = renderTable(block, values, t, collections);
            return (
              <table key={block.id} className="w-full border-collapse mb-6">
                <thead>
                  <tr>
                    {table.columns.map((col, i) => (
                      <th key={i} className="border border-[#cbd5e1] bg-[#f1f5f9] px-3 py-2 text-left font-semibold">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => <td key={c} className="border border-[#cbd5e1] px-3 py-2 align-top whitespace-pre-wrap">{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          }
          if (block.type !== 'text') return null;
          const text = renderTemplate(block.content || '', values);
          return text.trim() === '' ? null : <p key={block.id} className="mb-4 whitespace-pre-wrap">{text}</p>;
        })}
      </div>
    </article>
  );
}

/**
 * Область печати поверх приложения. Пока она смонтирована, при печати
 * выводится только она — без меню, кнопок и фона темы. Так печатают и
 * «Генерация документов», и «Документ» из списка сотрудников, и конструктор
 * шаблонов; раньше карточка сотрудника печатала через отдельное окно, которое
 * в настольной версии могло не открыться.
 */
export function PrintPortal({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.body.classList.add('has-print-portal');
    return () => document.body.classList.remove('has-print-portal');
  }, []);
  return createPortal(<div className="print-portal">{children}</div>, document.body);
}
