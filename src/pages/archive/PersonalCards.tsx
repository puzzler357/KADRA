import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IdCard } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useDatabaseStore } from '../../store/useDatabaseStore';
import { useDates } from '../../lib/dates';
import { employeeLetter, lettersOf, makeCollator, matchesSearch } from '../../lib/archiveLists';
import { cardHasData } from '../../data/employeeCard';
import { isT2Template } from '../../lib/templateBlocks';
import EmployeeActions from '../../components/EmployeeActions';
import { LetterBar, filterInput } from './LetterBar';

type Group = 'active' | 'dismissed';
type State = 'all' | 'filled' | 'empty';
type Sort = 'nameAsc' | 'nameDesc' | 'cardNumber' | 'filledDesc';

/**
 * Личные карточки (форма Т-2) всех сотрудников. Карточки уволенных — отдельным
 * списком: они хранятся бессрочно и печатаются по запросу так же, как у
 * работающих.
 */
export default function PersonalCards({ initialGroup = 'active' }: { initialGroup?: Group }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const dates = useDates();
  const { employees, employeeCards, employeeEducation, employeeFamily, templates } = useDatabaseStore();
  const collator = useMemo(() => makeCollator(i18n.language), [i18n.language]);

  const [group, setGroup] = useState<Group>(initialGroup);
  const [search, setSearch] = useState('');
  const [letter, setLetter] = useState('');
  const [department, setDepartment] = useState('all');
  const [state, setState] = useState<State>('all');
  const [sort, setSort] = useState<Sort>('nameAsc');

  const all = useMemo(() => employees.map((e) => {
    const card = employeeCards.find((c) => c.employeeId === e.id);
    const filled = cardHasData(
      card,
      employeeEducation.filter((r) => r.employeeId === e.id).length,
      employeeFamily.filter((r) => r.employeeId === e.id).length,
    );
    return {
      employee: e,
      group: (e.status === 'dismissed' ? 'dismissed' : 'active') as Group,
      letter: employeeLetter(e, card),
      number: card?.personalCardNumber ?? '',
      filledDate: card?.cardFilledDate || e.hireDate,
      filled,
    };
  }), [employees, employeeCards, employeeEducation, employeeFamily]);

  const counts = { active: all.filter((r) => r.group === 'active').length, dismissed: all.filter((r) => r.group === 'dismissed').length };
  const rows = useMemo(() => all.filter((r) => r.group === group), [all, group]);
  const letters = useMemo(() => lettersOf(rows.map((r) => r.letter), collator), [rows, collator]);
  const departments = useMemo(() => Array.from(new Set(rows.map((r) => r.employee.department))).sort(collator.compare), [rows, collator]);

  const visible = useMemo(() => {
    const byName = (a: typeof rows[number], b: typeof rows[number]) => collator.compare(a.employee.fullName, b.employee.fullName);
    const compare: Record<Sort, (a: typeof rows[number], b: typeof rows[number]) => number> = {
      nameAsc: byName,
      nameDesc: (a, b) => byName(b, a),
      // Карточки без номера — в конце.
      cardNumber: (a, b) => (a.number ? 0 : 1) - (b.number ? 0 : 1) || collator.compare(a.number, b.number) || byName(a, b),
      filledDesc: (a, b) => b.filledDate.localeCompare(a.filledDate) || byName(a, b),
    };
    return rows
      .filter((r) => matchesSearch(r.employee, search))
      .filter((r) => !letter || collator.compare(r.letter, letter) === 0)
      .filter((r) => department === 'all' || r.employee.department === department)
      .filter((r) => state === 'all' || (state === 'filled') === r.filled)
      .sort(compare[sort]);
  }, [rows, search, letter, department, state, sort, collator]);

  const switchGroup = (next: Group) => {
    setGroup(next);
    setLetter('');
    setDepartment('all');
  };

  const t2Template = templates.find((tpl) => isT2Template(tpl));
  const printT2 = (employeeId: string) => {
    const query = new URLSearchParams({ employee: employeeId, ...(t2Template ? { template: t2Template.id } : {}) });
    navigate(`/generate?${query}`);
  };

  return (
    <div className="space-y-4">
      <p className="text-muted text-sm">{t('archive.cards.subtitle')}</p>

      <div role="tablist" aria-label={t('archive.tabs.cards')} className="inline-flex rounded-xl border border-line p-1 bg-surface-3">
        {(['active', 'dismissed'] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={group === key}
            onClick={() => switchGroup(key)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${group === key ? 'bg-accent-600 text-white' : 'text-secondary hover:bg-surface-hover'}`}
          >
            {t(`archive.cards.${key}`, { count: counts[key] })}
          </button>
        ))}
      </div>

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
          <select aria-label={t('archive.cards.colState')} value={state} onChange={(e) => setState(e.target.value as State)} className={filterInput}>
            <option value="all">{t('archive.cards.anyState')}</option>
            <option value="filled">{t('archive.cards.stateFilled')}</option>
            <option value="empty">{t('archive.cards.stateEmpty')}</option>
          </select>
          <select aria-label={t('archive.filters.sort')} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={filterInput}>
            {(['nameAsc', 'nameDesc', 'cardNumber', 'filledDesc'] as const).map((key) => (
              <option key={key} value={key}>{t(`archive.filters.sort${key[0].toUpperCase()}${key.slice(1)}`)}</option>
            ))}
          </select>
        </div>
        <LetterBar letters={letters} value={letter} onChange={setLetter} />
      </div>

      <div className="bg-[var(--sidebar-bg)] border border-[var(--border-color)] rounded-xl">
        {/* На широком экране без прокрутки: иначе меню действий обрезалось бы краем таблицы. */}
        <div className="overflow-x-auto lg:overflow-visible">
          <table className="w-full text-left">
            <thead className="bg-surface-3 text-secondary">
              <tr>
                <th className="p-table text-table font-medium">{t('archive.cards.colNumber')}</th>
                <th className="p-table text-table font-medium">{t('archive.cards.colLetter')}</th>
                <th className="p-table text-table font-medium">{t('employees.col.fullName')}</th>
                <th className="p-table text-table font-medium">{t('employees.col.department')}</th>
                <th className="p-table text-table font-medium">{t('employees.col.position')}</th>
                <th className="p-table text-table font-medium">{t('archive.cards.colFilled')}</th>
                <th className="p-table text-table font-medium">{t('archive.cards.colState')}</th>
                <th className="p-table text-table font-medium w-px" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)] text-secondary">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-table text-table text-center text-muted py-8">
                    {rows.length === 0 ? t('archive.cards.empty') : t('archive.dismissed.noMatch')}
                  </td>
                </tr>
              ) : visible.map((r) => (
                <tr key={r.employee.id} className="hover:bg-surface-hover transition-colors">
                  <td className="p-table text-table tabular-nums">{r.number}</td>
                  <td className="p-table text-table font-semibold">{r.letter}</td>
                  <td className="p-table text-table font-medium text-primary">{r.employee.fullName}</td>
                  <td className="p-table text-table">{r.employee.department}</td>
                  <td className="p-table text-table">{r.employee.position}</td>
                  <td className="p-table text-table tabular-nums">{dates.date(r.filledDate)}</td>
                  <td className="p-table text-table">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${r.filled
                      ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'}`}
                    >
                      {r.filled ? t('archive.cards.stateFilled') : t('archive.cards.stateEmpty')}
                    </span>
                  </td>
                  <td className="p-table text-table">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => printT2(r.employee.id)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm text-accent-700 dark:text-accent-300 hover:bg-surface-hover whitespace-nowrap"
                      >
                        <IdCard className="w-4 h-4" /> {t('archive.cards.print')}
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
