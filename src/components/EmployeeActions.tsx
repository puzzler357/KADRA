import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal, Edit, Trash, FileText, Printer, X, History, IdCard } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useDatabaseStore, Employee, EmployeeCardPayload, Template } from '../store/useDatabaseStore';
import EmployeeForm from './EmployeeForm';
import EmployeeHistory from './EmployeeHistory';
import { PrintPortal, TemplateDocument, useTemplateValues } from './TemplateDocument';
import { isT2Template, templateDisplayName } from '../lib/templateBlocks';
import { deletionBlocker } from '../data/employeeCard';
import { isAutoHire } from '../data/movements';
import { useNotify } from './Toasts';

// Ширина меню (w-64) и запас до края окна, в пикселях.
const MENU_WIDTH = 256;
const MENU_GAP = 8;

type MenuPosition = { top: number; left: number; maxHeight: number };

// Меню рисуется в document.body с position: fixed. Внутри таблицы
// (overflow-auto) абсолютное меню обрезалось краем прокрутки, и у последней
// строки были видны только «Редактировать». Если снизу не хватает места,
// меню открывается вверх от кнопки.
function menuPosition(anchor: DOMRect, menuHeight: number): MenuPosition {
  const viewportH = window.innerHeight;
  const viewportW = window.innerWidth;
  const left = Math.min(
    Math.max(MENU_GAP, anchor.right - MENU_WIDTH),
    viewportW - MENU_WIDTH - MENU_GAP,
  );
  const spaceBelow = viewportH - anchor.bottom - MENU_GAP * 2;
  const spaceAbove = anchor.top - MENU_GAP * 2;
  if (menuHeight <= spaceBelow || spaceBelow >= spaceAbove) {
    return { top: anchor.bottom + MENU_GAP, left, maxHeight: Math.max(spaceBelow, 120) };
  }
  const height = Math.min(menuHeight, spaceAbove);
  return { top: anchor.top - MENU_GAP - height, left, maxHeight: spaceAbove };
}

export default function EmployeeActions({ employee }: { employee: Employee }) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const closeMenu = useCallback((returnFocus = false) => {
    setIsOpen(false);
    setPosition(null);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  const place = useCallback(() => {
    const anchor = buttonRef.current?.getBoundingClientRect();
    if (!anchor) return;
    setPosition(menuPosition(anchor, menuRef.current?.offsetHeight ?? 0));
  }, []);

  // Позиция считается после отрисовки, когда известна высота меню.
  useLayoutEffect(() => {
    if (isOpen) place();
  }, [isOpen, place]);

  // Escape закрывает меню. Прокрутка и изменение окна сдвигают кнопку:
  // меню едет за ней, а если строка ушла из видимой области — закрывается.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      }
    };
    const follow = () => {
      const anchor = buttonRef.current?.getBoundingClientRect();
      if (!anchor || anchor.bottom < 0 || anchor.top > window.innerHeight) {
        closeMenu();
        return;
      }
      place();
    };
    const onScroll = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) return;
      follow();
    };
    const onResize = follow;
    // Фаза перехвата: обёртка строки гасит всплытие, и до document
    // нажатие иначе не доходит.
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [isOpen, closeMenu, place]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const notify = useNotify();
  const navigate = useNavigate();

  const { deleteEmployee, updateEmployee, templates, employeeCards, employeeEducation, employeeFamily, movements } = useDatabaseStore();
  // Те же правила, что у слоя данных: с заполненной личной карточкой или
  // кадровыми операциями сотрудник не удаляется, только увольняется.
  const deleteBlocker = deletionBlocker({
    card: employeeCards.find((c) => c.employeeId === employee.id) as Record<string, unknown> | undefined,
    education: employeeEducation.filter((r) => r.employeeId === employee.id).length,
    family: employeeFamily.filter((r) => r.employeeId === employee.id).length,
    movements: movements.filter((m) => m.employeeId === employee.id && !isAutoHire(m)).length,
  });

  const toggleDropdown = () => (isOpen ? closeMenu() : setIsOpen(true));

  const handleDelete = async () => {
    closeMenu();
    const ok = await notify.confirm(t('employees.actions.deleteConfirm', { name: employee.fullName }), { danger: true });
    if (!ok) return;
    try {
      await deleteEmployee(employee.id);
      notify.success(t('employees.deleted'));
    } catch (e) {
      notify.error(e instanceof Error ? e.message : String(e));
    }
  };

  // Личная карточка печатается в любой момент — и у работающего, и у
  // уволенного: генерация открывается сразу с шаблоном Т-2 и сотрудником.
  const openT2 = () => {
    closeMenu();
    const t2 = templates.find(item => isT2Template(item));
    const query = new URLSearchParams({ employee: employee.id, ...(t2 ? { template: t2.id } : {}) });
    navigate(`/generate?${query}`);
  };

  const openDocModal = () => {
    setIsDocModalOpen(true);
    closeMenu();
  };

  // Ошибка сохранения уходит в форму: она её покажет и не закроется.
  const handleEdit = async (data: Omit<Employee, 'id'>, card: EmployeeCardPayload) => {
    await updateEmployee(employee.id, data, card);
    setIsEditOpen(false);
    notify.success(t('employees.saved'));
  };

  return (
    // Щелчок внутри ячейки действий не должен открывать карточку строки.
    <div className="relative" onClick={(e) => e.stopPropagation()} role="presentation">
      <button
        ref={buttonRef}
        onClick={toggleDropdown}
        aria-label={t('employees.actions.menu', { name: employee.fullName })}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="p-1 rounded hover:bg-surface-hover dark:hover:bg-slate-800 text-muted transition-colors"
      >
        <MoreHorizontal className="w-5 h-5" />
      </button>

      {isOpen && createPortal(
        <>
          {/* Щелчок мимо меню закрывает его; с клавиатуры — Escape. */}
          <div role="presentation" className="fixed inset-0 z-40" onMouseDown={() => closeMenu()} />
          <div
            ref={menuRef}
            role="menu"
            data-testid="employee-actions-menu"
            className="fixed w-64 bg-white dark:bg-slate-900 border border-[var(--border-color)] rounded-xl shadow-lg z-50 py-1 overflow-y-auto"
            style={position
              ? { top: position.top, left: position.left, maxHeight: position.maxHeight }
              : { top: 0, left: 0, visibility: 'hidden' }}
          >
            <button
              role="menuitem"
              className="w-full text-left px-4 py-2 text-sm text-secondary dark:text-slate-300 hover:bg-surface-hover dark:hover:bg-slate-800 flex items-center gap-2"
              onClick={() => { setIsEditOpen(true); closeMenu(); }}
            >
              <Edit className="w-4 h-4" />
              {t('employees.form.editTitle')}
            </button>
            <button
              role="menuitem"
              className="w-full text-left px-4 py-2 text-sm text-secondary dark:text-slate-300 hover:bg-surface-hover dark:hover:bg-slate-800 flex items-center gap-2"
              onClick={openDocModal}
            >
              <FileText className="w-4 h-4" />
              {t('employees.actions.genDoc')}
            </button>
            <button
              role="menuitem"
              className="w-full text-left px-4 py-2 text-sm text-secondary dark:text-slate-300 hover:bg-surface-hover dark:hover:bg-slate-800 flex items-center gap-2"
              onClick={openT2}
            >
              <IdCard className="w-4 h-4" />
              {t('employees.actions.t2Card')}
            </button>
            <button
              role="menuitem"
              className="w-full text-left px-4 py-2 text-sm text-secondary dark:text-slate-300 hover:bg-surface-hover dark:hover:bg-slate-800 flex items-center gap-2"
              onClick={() => { setIsHistoryOpen(true); closeMenu(); }}
            >
              <History className="w-4 h-4" />
              {t('movements.history')}
            </button>
            <div className="border-t border-[var(--border-color)] my-1"></div>
            <button
              role="menuitem"
              className="w-full text-left px-4 py-2 text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/20 flex items-start gap-2 disabled:opacity-60 disabled:hover:bg-transparent disabled:cursor-not-allowed"
              onClick={handleDelete}
              disabled={Boolean(deleteBlocker)}
              title={deleteBlocker ? t(`errors.${deleteBlocker}`) : undefined}
            >
              <Trash className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                {t('common.delete')}
                {deleteBlocker && <span className="block text-xs text-muted">{t('employees.actions.deleteLocked')}</span>}
              </span>
            </button>
          </div>
        </>,
        document.body,
      )}

      {isDocModalOpen && (
        <DocModal 
          employee={employee} 
          templates={templates} 
          onClose={() => setIsDocModalOpen(false)} 
        />
      )}

      {isHistoryOpen && (
        <EmployeeHistory employee={employee} onClose={() => setIsHistoryOpen(false)} />
      )}

      {isEditOpen && (
        <EmployeeForm 
          initialData={employee}
          onClose={() => setIsEditOpen(false)}
          onSubmit={handleEdit}
        />
      )}
    </div>
  );
}

function DocModal({ employee, templates, onClose }: { employee: Employee, templates: Template[], onClose: () => void }) {
  const { t } = useTranslation();
  const [selectedTemplateId, setSelectedTemplateId] = useState(templates[0]?.id || '');
  const template = templates.find(item => item.id === selectedTemplateId);
  // Подстановка та же, что в «Генерации документов»: оклад, дата приёма в
  // формате из настроек, организация, таблицы и подписи.
  const { values, collections } = useTemplateValues(employee);
  const t2 = isT2Template(template);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="doc-modal-title">
      <div className="bg-surface border border-[var(--border-color)] rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between p-4 border-b border-[var(--border-color)]">
          <h3 id="doc-modal-title" className="text-lg font-semibold text-primary">{t('employees.doc.title')}</h3>
          <button onClick={onClose} aria-label={t('common.close')} className="p-1 rounded-lg hover:bg-surface-hover">
            <X className="w-5 h-5 text-muted" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          <label htmlFor="doc-template" className="block text-sm font-medium mb-2 text-secondary">{t('employees.doc.selectTemplate')}</label>
          <select
            id="doc-template"
            value={selectedTemplateId}
            onChange={e => setSelectedTemplateId(e.target.value)}
            className="w-full bg-[var(--background)] border border-[var(--border-color)] rounded-xl px-4 py-2 text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent-500 mb-6"
          >
            {templates.length === 0 && <option value="" disabled>{t('employees.doc.noTemplates')}</option>}
            {templates.map(item => (
              <option key={item.id} value={item.id}>{templateDisplayName(item, t)}</option>
            ))}
          </select>

          {template && (
            <div className={`border border-[var(--border-color)] rounded-xl overflow-hidden ${t2 ? 'bg-surface-2 p-3' : ''}`}>
              {/* Бланк Т-2 — лист A4 в натуральную величину; в окне он уменьшен. */}
              <div style={t2 ? { zoom: 0.72 } : undefined}>
                <TemplateDocument template={template} values={values} collections={collections} employee={employee} t2={{ preview: true }} className="p-8 font-serif" />
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-[var(--border-color)] flex justify-end gap-3 bg-surface-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-medium text-secondary hover:bg-surface-hover transition-colors border border-transparent">
            {t('common.cancel')}
          </button>
          <button
            disabled={!template}
            onClick={() => window.print()}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-white bg-accent-600 hover:bg-accent-700 transition-colors disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            {t('employees.doc.print')}
          </button>
        </div>
      </div>
      {template && (
        <PrintPortal>
          <TemplateDocument template={template} values={values} collections={collections} employee={employee} className="font-serif" />
        </PrintPortal>
      )}
    </div>
  );
}
