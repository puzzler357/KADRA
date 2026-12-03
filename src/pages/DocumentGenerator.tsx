import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText, Download, Printer } from 'lucide-react';
import { useDatabaseStore } from '../store/useDatabaseStore';
import { useAppStore } from '../store/useAppStore';
import { generateDocx } from '../lib/docx';
import { localDateISO, useDates } from '../lib/dates';
import { documentParagraphs, isT2Template, safeFileName, templateDisplayName, templateVariables } from '../lib/templateBlocks';
import { DOC_LANGS } from '../lib/t2Data';
import type { DocLang } from '../lib/t2Data';
import { useNotify } from '../components/Toasts';
import { PrintPortal, TemplateDocument, defaultDocLang, useTemplateValues } from '../components/TemplateDocument';
import type { T2PrintMode } from '../components/T2Card';

// Лист A4 (210 мм ≈ 794 px) с полями предпросмотра. Масштаб подбирается
// под ширину колонки: при фиксированном 0,85 правый край бланка Т-2
// уходил за границу и обрезался в окне стандартной ширины.
const T2_SHEET_PX = 794 + 96;

function useFitZoom(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.85);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const update = () => {
      const styles = getComputedStyle(el);
      const available = el.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
      if (available > 0) setZoom(Math.min(1, Math.max(0.4, available / T2_SHEET_PX)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled]);
  return { ref, zoom };
}

export default function DocumentGenerator() {
  const { t } = useTranslation();
  const { templates, employees } = useDatabaseStore();
  const docxTemplatePath = useAppStore((s) => s.docxTemplatePath);
  const dates = useDates();
  const notify = useNotify();
  // Шаблон и сотрудника можно передать в адресе: так из меню сотрудника
  // сразу открывается его личная карточка (Т-2).
  const [searchParams] = useSearchParams();
  const [selectedTemplate, setSelectedTemplate] = useState(() => searchParams.get('template') ?? '');
  const [selectedEmployee, setSelectedEmployee] = useState(() => searchParams.get('employee') ?? '');
  const [variables, setVariables] = useState<Record<string, string>>({});
  // Язык документа не обязан совпадать с языком интерфейса: справку на
  // туркменском печатают и из русского интерфейса.
  const [docLang, setDocLang] = useState<DocLang>(defaultDocLang);
  const [printMode, setPrintMode] = useState<T2PrintMode>('both');
  const [blank, setBlank] = useState(false);

  const template = templates.find(item => item.id === selectedTemplate);
  const employee = employees.find(e => e.id === selectedEmployee);
  const t2 = isT2Template(template);
  const { ref: fitRef, zoom: fitZoom } = useFitZoom(t2);
  const { values, auto, collections } = useTemplateValues(employee, variables, docLang);
  const t2Options = { lang: docLang, mode: printMode, blank };
  const t2Ready = !t2 || blank || Boolean(employee);
  const sortedEmployees = useMemo(
    () => employees.slice().sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru')),
    [employees],
  );

  // Переменные шаблона — из текста и из ячеек таблиц, в каноническом виде:
  // {{ФИО}} и {{fullName}} — одно поле.
  // Поля коллекций ({{family.fullName}}) заполняются строками таблицы, а не
  // вручную — в списке для ввода им не место.
  const templateVars = template && !t2 ? templateVariables(template, t).filter(name => !name.includes('.')) : [];
  const fileName = template
    ? `${safeFileName(employee ? `${template.name} — ${employee.fullName}` : template.name)}.docx`
    : '';

  const handleDownloadDocx = async () => {
    if (!template) return;
    try {
      await generateDocx(docxTemplatePath, {
        orgName: values.orgName ?? '',
        title: template.name,
        date: dates.date(localDateISO()),
        paragraphs: documentParagraphs(template, values, t, collections),
      }, fileName);
      notify.success(t('docgen.docxSaved', { file: fileName }));
    } catch {
      // generateDocx уже пишет причину в консоль; пользователю нужен факт.
      notify.error(t('docgen.docxFailed'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3 no-print">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-primary">{t('docgen.title')}</h2>
          <p className="text-muted mt-1">{t('docgen.subtitle')}</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleDownloadDocx}
            disabled={!template || t2}
            title={t2 ? t('docgen.docxT2') : undefined}
            className="bg-surface-3 border border-line hover:bg-surface-hover disabled:opacity-50 text-secondary px-4 py-2 rounded-xl flex items-center gap-2 text-sm font-medium transition-colors"
          >
            <Download className="w-4 h-4" />
            {t('docgen.downloadDocx')}
          </button>
          <button
            onClick={() => window.print()}
            disabled={!template || !t2Ready}
            className="bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white px-4 py-2 rounded-xl flex items-center gap-2 text-sm font-medium transition-colors"
          >
            <Printer className="w-4 h-4" />
            {t('docgen.printPdf')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 space-y-6 no-print">
          <div className="bg-surface border border-line rounded-2xl p-6">
            <h3 className="font-medium text-primary mb-4">{t('docgen.docSettings')}</h3>

            <div className="space-y-4">
              <div>
                <label htmlFor="docgen-template" className="block text-sm font-medium text-muted mb-1">{t('docgen.template')}</label>
                <select
                  id="docgen-template"
                  className="w-full bg-app border border-line rounded-xl px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent-500"
                  value={selectedTemplate}
                  onChange={e => setSelectedTemplate(e.target.value)}
                >
                  <option value="">{t('docgen.chooseTemplate')}</option>
                  {templates.map(item => (
                    <option key={item.id} value={item.id}>{templateDisplayName(item, t)}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="docgen-employee" className="block text-sm font-medium text-muted mb-1">{t('docgen.employeeOptional')}</label>
                <select
                  id="docgen-employee"
                  className="w-full bg-app border border-line rounded-xl px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent-500"
                  value={selectedEmployee}
                  onChange={e => setSelectedEmployee(e.target.value)}
                >
                  <option value="">{t('docgen.noEmployee')}</option>
                  {sortedEmployees.map(e => (
                    <option key={e.id} value={e.id}>
                      {e.fullName} — {e.position}{e.status === 'dismissed' ? ` (${t('employees.status.dismissed')})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="docgen-lang" className="block text-sm font-medium text-muted mb-1">{t('docgen.docLanguage')}</label>
                <select
                  id="docgen-lang"
                  className="w-full bg-app border border-line rounded-xl px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent-500"
                  value={docLang}
                  onChange={e => setDocLang(e.target.value as DocLang)}
                >
                  {DOC_LANGS.map(lang => <option key={lang} value={lang}>{t(`docgen.languages.${lang}`)}</option>)}
                </select>
              </div>

              {t2 && (
                <>
                  <div>
                    <label htmlFor="docgen-mode" className="block text-sm font-medium text-muted mb-1">{t('docgen.printMode')}</label>
                    <select
                      id="docgen-mode"
                      className="w-full bg-app border border-line rounded-xl px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent-500"
                      value={printMode}
                      onChange={e => setPrintMode(e.target.value as T2PrintMode)}
                    >
                      {(['both', 'front', 'back'] as const).map(mode => <option key={mode} value={mode}>{t(`docgen.printModes.${mode}`)}</option>)}
                    </select>
                    <p className="text-xs text-muted mt-1">
                      {printMode === 'both' ? t('docgen.printDuplexHint') : t('docgen.printBackHint')}
                    </p>
                  </div>
                  <label className="flex items-start gap-2 text-sm text-secondary">
                    <input type="checkbox" checked={blank} onChange={e => setBlank(e.target.checked)} className="mt-0.5 rounded" />
                    {t('docgen.blankForm')}
                  </label>
                  {!t2Ready && <p className="text-xs text-amber-700 dark:text-amber-400">{t('docgen.t2NeedsEmployee')}</p>}
                </>
              )}
            </div>
          </div>

          {template && !t2 && (
            <div className="bg-surface border border-line rounded-2xl p-6">
              <h3 className="font-medium text-primary mb-1">{t('templates.variables')}</h3>
              <p className="text-xs text-muted mb-4">{t('docgen.fillFields')}</p>

              <div className="space-y-3">
                {templateVars.map((name, index) => (
                  <div key={name}>
                    <label htmlFor={`docgen-var-${index}`} className="block text-xs font-medium text-muted mb-1">
                      {t(`docgen.vars.${name}`, { defaultValue: name })}
                    </label>
                    <input
                      id={`docgen-var-${index}`}
                      type="text"
                      className="w-full bg-app border border-line rounded-xl px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent-500"
                      value={variables[name] ?? ''}
                      onChange={e => setVariables({ ...variables, [name]: e.target.value })}
                      // Подсказка — значение, которое подставится само; если
                      // его нет — просьба ввести.
                      placeholder={auto[name] || t('docgen.enterValue')}
                    />
                  </div>
                ))}
                {templateVars.length === 0 && <p className="text-sm text-muted">{t('docgen.noVariables')}</p>}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-2">
          {template ? (
            <>
              {/* Бланк Т-2 — лист A4 в натуральную величину; в колонке он уменьшен. */}
              <div ref={fitRef} className={t2 ? 'overflow-x-auto bg-surface-2 rounded-2xl p-4 no-print' : 'no-print'}>
                <div style={t2 ? { zoom: fitZoom } : undefined} data-testid="docgen-preview">
                  <TemplateDocument
                    template={template} values={values} collections={collections} employee={employee}
                    t2={{ ...t2Options, preview: true }}
                    className="p-12 min-h-[842px] shadow-lg rounded-sm"
                  />
                </div>
              </div>
              {t2Ready && (
                <PrintPortal>
                  <TemplateDocument template={template} values={values} collections={collections} employee={employee} t2={t2Options} className="p-0" />
                </PrintPortal>
              )}
            </>
          ) : (
            <div className="bg-surface-2 border-2 border-dashed border-line rounded-2xl p-12 flex flex-col items-center justify-center text-center h-[500px] no-print">
              <div className="w-16 h-16 bg-surface-3 rounded-2xl flex items-center justify-center mb-4 text-muted">
                <FileText className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-medium text-secondary">{t('employees.doc.selectTemplate')}</h3>
              <p className="text-muted text-sm mt-2 max-w-sm">
                {t('docgen.emptyDesc')}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
