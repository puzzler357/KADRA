import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, IdCard } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useDatabaseStore } from '../../store/useDatabaseStore';
import { useDates, fileStamp } from '../../lib/dates';
import { exportSheet } from '../../lib/excel';
import { inRange, employeeLetter, lastDismissal, lettersOf, makeCollator, matchesSearch } from '../../lib/archiveLists';
import { isT2Template } from '../../lib/templateBlocks';
import EmployeeActions from '../../components/EmployeeActions';
import { LetterBar, filterInput } from './LetterBar';

type Sort = 'nameAsc' | 'nameDesc' | 'dismissedDesc' | 'dismissedAsc' | 'hiredDesc' | 'hiredAsc';

/**
 * Уволенные сотрудники. Уволенный не удаляется: карточка, личная карточка
 * (Т-2), кадровые операции и табели остаются, и из этого списка их можно
 * открыть, исправить и распечатать.
 */
export default function DismissedEmployees() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const dates = useDates();
  const { employees, employeeCards, movements, templates } = useDatabaseStore();
  const collator = useMemo(() => makeCollator(i18n.language), [i18n.language]);

  const [search, setSearch] = useState('');
  const [letter, setLetter] = useState('');
  const [department, setDepartment] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<Sort>('dismissedDesc');

  const rows = useMemo(() => employees
    .filter((e) => e.status === 'dismissed')
    .map((e) => {
      const dismissal = lastDismissal(movements, e.id);
      return {
        employee: e,
        letter: employeeLetter(e, employeeCards.find((c) => c.employeeId === e.id)),
        dismissalDate: e.dismissalDate || dismissal?.date || '',
        reason: [dismissal?.reason, dismissal?.orderNo ? t('t2.orderBasis', { no: dismissal.orderNo }) : ''].filter(Boolean).join(', '),
      };
    }), [employees, employeeCards, movements, t]);

  const letters = useMemo(() => lettersOf(rows.map((r) => r.letter), collator), [rows, collator]);
  const departments = useMemo(() => Array.from(new Set(rows.map((r) => r.employee.department))).sort(collator.compare), [rows, collator]);

  const visible = useMemo(() => {
    const byName = (a: typeof rows[number], b: typeof rows[number]) => collator.compare(a.employee.fullName, b.employee.fullName);
    const compare: Record<Sort, (a: typeof rows[number], b: typeof rows[number]) => number> = {
      nameAsc: byName,
      nameDesc: (a, b) => byName(b, a),
      dismissedDesc: (a, b) => b.dismissalDate.localeCompare(a.dismissalDate) || byName(a, b),
      dismissedAsc: (a, b) => a.dismissalDate.localeCompare(b.dismissalDate) || byName(a, b),
      hiredDesc: (a, b) => b.employee.hireDate.localeCompare(a.employee.hireDate) || byName(a, b),
      hiredAsc: (a, b) => a.employee.hireDate.localeCompare(b.employee.hireDate) || byName(a, b),
    };
    return rows
      .filter((r) => matchesSearch(r.employee, search))
      .filter((r) => !letter || collator.compare(r.letter, letter) === 0)
      .filter((r) => department === 'all' || r.employee.department === department)
      .filter((r) => inRange(r.dismissalDate, from, to))
      .sort(compare[sort]);
  }, [rows, search, letter, department, from, to, sort, collator]);

  const filtersActive = Boolean(search || letter || from || to) || department !== 'all';
  const reset = () => { setSearch(''); setLetter(''); setDepartment('all'); setFrom(''); setTo(''); };

  const t2Template = templates.find((tpl) => isT2Template(tpl));
  const printT2 = (employeeId: string) => {
    const query = new URLSearchParams({ employee: employeeId, ...(t2Template ? { template: t2Template.id } : {}) });
    navigate(`/generate?${query}`);
  };

  const exportExcel = () => {
    void exportSheet(visible.map((r) => ({
      [t('employees.col.fullName')]: r.employee.fullName,
      [t('employees.col.tabNumber')]: r.employee.tabNumber ?? '',
      [t('employees.col.department')]: r.employee.department,
      [t('employees.col.position')]: r.employee.position,
      [t('archive.dismissed.colHired')]: dates.date(r.employee.hireDate),
      [t('archive.dismissed.colDismissed')]: dates.date(r.dismissalDate),
      [t('archive.dismissed.colReason')]: r.reason,
    })), t('archive.dismissed.sheetName'), `${t('archive.dismissed.sheetName')}_${fileStamp()}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <p className="text-muted text-sm">{t('archive.dismissed.subtitle')}</p>

      <div className="bg-surface border border-subtle rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('archive.filters.search')}
            aria-label={t('archive.filters.search')}
            className={`${filterInput} flex-1 min-w-[20rem]`}
          />
          <select aria-label={t('employees.col.department')} value={department} onChange={(e) => setDepartment(e.target.value)} className={filterInput}>
            <option value="all">{t('employees.allDepartments')}</option>
            {departments.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-secondary">
            {t('archive.dismissed.from')}
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={filterInput} aria-label={t('archive.dismissed.from')} />
          </label>
          <label className="flex items-center gap-2 text-sm text-secondary">
            {t('archive.dismissed.to')}
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={filterInput} aria-label={t('archive.dismissed.to')} />
          </label>
          <select aria-label={t('archive.filters.sort')} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={filterInput}>
            {(['dismissedDesc', 'dismissedAsc', 'nameAsc', 'nameDesc', 'hiredDesc', 'hiredAsc'] as const).map((key) => (
              <option key={key} value={key}>{t(`archive.filters.sort${key[0].toUpperCase()}${key.slice(1)}`)}</option>
            ))}
          </select>
          {filtersActive && (
            <button type="button" onClick={reset} className="text-sm text-accent-700 dark:text-accent-300 hover:underline">{t('archive.filters.reset')}</button>
          )}
          <button
            type="button"
            onClick={exportExcel}
            disabled={visible.length === 0}
            className="ml-auto flex items-center gap-2 px-4 py-2 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/25 disabled:opacity-50 transition-colors text-sm"
          >
            <Download className="w-4 h-4" /> Excel
          </button>
        </div>
        <LetterBar letters={letters} value={letter} onChange={setLetter} />
      </div>

      <div className="bg-[var(--sidebar-bg)] border border-[var(--border-color)] rounded-xl">
        <div className="px-4 py-2 text-xs text-muted border-b border-[var(--border-color)]">{t('archive.dismissed.count', { count: visible.length })}</div>
        {/* На широком экране без прокрутки: иначе меню действий обрезалось бы краем таблицы. */}
        <div className="overflow-x-auto lg:overflow-visible">
          <table className="w-full text-left">
            <thead className="bg-surface-3 text-secondary">
              <tr>
                <th className="p-table text-table font-medium">{t('employees.col.fullName')}</th>
                <th className="p-table text-table font-medium">{t('employees.col.tabNumber')}</th>
                <th className="p-table text-table font-medium">{t('employees.col.department')}</th>
                <th className="p-table text-table font-medium">{t('employees.col.position')}</th>
                <th className="p-table text-table font-medium">{t('archive.dismissed.colHired')}</th>
                <th className="p-table text-table font-medium">{t('archive.dismissed.colDismissed')}</th>
                <th className="p-table text-table font-medium">{t('archive.dismissed.colReason')}</th>
                <th className="p-table text-table font-medium w-px" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)] text-secondary">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-table text-table text-center text-muted py-8">
                    {rows.length === 0 ? t('archive.dismissed.empty') : t('archive.dismissed.noMatch')}
                  </td>
                </tr>
              ) : visible.map((r) => (
                <tr key={r.employee.id} className="hover:bg-surface-hover transition-colors">
                  <td className="p-table text-table font-medium text-primary">{r.employee.fullName}</td>
                  <td className="p-table text-table tabular-nums">{r.employee.tabNumber ?? ''}</td>
                  <td className="p-table text-table">{r.employee.department}</td>
                  <td className="p-table text-table">{r.employee.position}</td>
                  <td className="p-table text-table tabular-nums">{dates.date(r.employee.hireDate)}</td>
                  <td className="p-table text-table tabular-nums">{dates.date(r.dismissalDate)}</td>
                  <td className="p-table text-table">{r.reason}</td>
                  <td className="p-table text-table">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => printT2(r.employee.id)}
                        title={t('employees.actions.t2Card')}
                        aria-label={`${t('employees.actions.t2Card')}: ${r.employee.fullName}`}
                        className="p-1.5 rounded-lg text-muted hover:text-accent-700 dark:hover:text-accent-300 hover:bg-surface-hover"
                      >
                        <IdCard className="w-4 h-4" />
                      </button>
                      <EmployeeActions employee={r.employee} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
