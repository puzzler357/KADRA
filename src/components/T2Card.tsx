import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { DateParts, T2Data, Translate } from '../lib/t2Data';
import { T2_FAMILY_LINES, T2_TABLE_ROWS } from '../lib/t2Data';
import { STUDY_FORMS } from '../lib/validation';
import './t2card.css';

export type T2PrintMode = 'both' | 'front' | 'back';

/**
 * Личная карточка (форма Т-2): лицевая и оборотная стороны листа A4.
 *
 * Обе страницы физически книжные. Оборот на бумаге альбомный, поэтому его
 * содержимое — блок 277×190 мм, повёрнутый на 90° в одну или другую
 * сторону: смешанная ориентация страниц в одном задании печати у части
 * драйверов ломает дуплекс. Направление поворота — настройка шаблона.
 *
 * Значения печатаются над линией, подсказки — мелко под ней, как на бланке.
 * Длинное значение уменьшается шрифтом, пока не влезет (FitText); страница
 * не растёт никогда, поэтому третьего листа не бывает.
 */
export default function T2Card({ data, t, mode, rotation, preview = false }: {
  data: T2Data;
  /** Переводчик на языке документа. */
  t: Translate;
  mode: T2PrintMode;
  rotation: 90 | -90;
  /** Экранное превью: страницы с тенью, без правил печати. */
  preview?: boolean;
}) {
  useEffect(() => {
    if (preview) return;
    // Поля задаёт сам бланк (10 мм внутри страницы). Нулевые поля @page
    // заодно не оставляют браузеру места под колонтитулы с датой и адресом.
    const style = document.createElement('style');
    style.dataset.t2 = 'page';
    style.textContent = '@page { size: A4 portrait; margin: 0; } @media print { html, body { margin: 0 !important; padding: 0 !important; } }';
    document.head.appendChild(style);
    return () => style.remove();
  }, [preview]);

  return (
    <div className={`t2-sheet${preview ? ' t2-preview' : ''}`}>
      {mode !== 'back' && <FrontPage data={data} t={t} />}
      {mode !== 'front' && <BackPage data={data} t={t} rotation={rotation} />}
    </div>
  );
}

// ---- Примитивы бланка ----

const PT = 96 / 72;
const MM = 96 / 25.4;

/**
 * Текст, который уменьшает шрифт, пока не поместится в свою рамку. Рамка
 * задана вёрсткой (ширина линии, высота ячейки), текст под неё подстраивается.
 *
 * wrap — значение над линией: если одной строкой оно не помещается даже
 * мелким шрифтом, переносится на вторую строку, поднимаясь над линией, а не
 * обрезается.
 */
function Fit({ children, multiline = false, wrap = false, minPt = 5.5, className = '', style }: {
  children: ReactNode;
  multiline?: boolean;
  wrap?: boolean;
  minPt?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = '';
      el.style.whiteSpace = '';
      el.style.lineHeight = '';
      let size = parseFloat(getComputedStyle(el).fontSize);
      const shrink = (min: number, overflows: () => boolean) => {
        while (size > min && overflows()) {
          size -= 0.25;
          el.style.fontSize = `${size}px`;
        }
      };
      const overflowsX = () => el.scrollWidth > el.clientWidth + 0.5;
      if (multiline) {
        shrink(minPt * PT, () => el.scrollHeight > el.clientHeight + 0.5);
        return;
      }
      shrink((wrap ? 6.5 : minPt) * PT, overflowsX);
      if (wrap && overflowsX()) {
        // Две строки над линией: высота линии плюс немного вверх.
        const maxHeight = (el.parentElement?.clientHeight ?? 0) + 1.6 * MM;
        el.style.whiteSpace = 'normal';
        el.style.lineHeight = '1.02';
        size = 7.5 * PT;
        el.style.fontSize = `${size}px`;
        shrink(minPt * PT, () => el.scrollHeight > maxHeight || overflowsX());
      }
    };
    fit();
    // Шрифт может догрузиться позже первой раскладки — тогда ширины другие.
    let alive = true;
    document.fonts?.ready.then(() => { if (alive) fit(); });
    return () => { alive = false; };
  });
  return <span ref={ref} className={`${multiline ? 't2-fit-multi' : 't2-fit'} ${className}`} style={style}>{children}</span>;
}

/** Линия с значением над ней и подсказкой под ней. */
function Slot({ value, hint, width, grow = 1, align }: { value?: string; hint?: string; width?: string; grow?: number; align?: 'center' }) {
  return (
    <span className="t2-field" style={width ? { flex: `0 0 ${width}` } : { flex: `${grow} 1 0`, minWidth: '14mm' }}>
      <span className="t2-slot">
        <Fit wrap className={align === 'center' ? 't2-center' : ''}>{value ?? ''}</Fit>
      </span>
      {hint && <span className="t2-hint">{hint}</span>}
    </span>
  );
}

function Label({ n, children }: { n?: string; children: ReactNode }) {
  return (
    <span className="t2-label">
      {n && <span className="t2-n">{n}.</span>}
      {children}
    </span>
  );
}

/** Строка бланка: подпись и одна или несколько линий. */
function Line({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`t2-line ${className}`}>{children}</div>;
}

/**
 * Дата по шаблону языка: «__» ______ 20__ г. / "__" ______ ý. Пустые части
 * остаются линиями для заполнения от руки.
 */
function DateSlots({ parts, t, compact = false }: { parts: DateParts; t: Translate; compact?: boolean }) {
  const [day, month, year] = compact ? ['5.5mm', '15mm', '9mm'] : ['7mm', '22mm', '11mm'];
  const pattern = t('t2.fmt.date', { d: '[[d]]', m: '[[m]]', y: '[[y]]' });
  const out: ReactNode[] = [];
  pattern.split(/(\[\[[dmy]\]\])/).forEach((token, i) => {
    if (token === '[[d]]') out.push(<Slot key={i} value={parts.day} width={day} align="center" />);
    else if (token === '[[m]]') out.push(<Slot key={i} value={parts.month} width={month} align="center" />);
    else if (token === '[[y]]') out.push(<Slot key={i} value={parts.year} width={year} align="center" />);
    else if (token.trim()) out.push(<span key={i} className="t2-label">{token.trim()}</span>);
  });
  return <>{out}</>;
}

// ---- Лицевая сторона ----

function FrontPage({ data: d, t }: { data: T2Data; t: Translate }) {
  const studyForm = (code: string) => (d.studyForm && d.studyForm !== code ? 't2-struck' : '');
  const family = Array.from({ length: T2_FAMILY_LINES }, (_, i) => d.familyLines[i] ?? '');

  return (
    <div className="t2-page">
      <div className="t2-inner t2-front">
        <div className="t2-head">
          <div className="t2-org"><Slot value={d.orgName} hint={t('t2.orgNameHint')} /></div>
          <div className="t2-formno">{t('t2.formNo')}</div>
        </div>

        <div className="t2-title-row">
          <div className="t2-title">
            <span>{t('t2.title')}</span>
            <Slot value={d.cardNumber} width="28mm" align="center" />
          </div>
          <table className="t2-frame">
            <thead>
              <tr><th>{t('t2.sex')}</th><th>{t('t2.tabNo')}</th><th>{t('t2.alphabet')}</th></tr>
            </thead>
            <tbody>
              <tr>
                <td><Fit>{d.sex}</Fit></td>
                <td><Fit>{d.tabNumber}</Fit></td>
                <td><Fit>{d.letter}</Fit></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="t2-section">{t('t2.s1')}</div>

        <div className="t2-cols">
          <div className="t2-col">
            <Line><Label n="1">{t('t2.lastName')}</Label><Slot value={d.lastName} /></Line>
            <Line><Label>{t('t2.firstName')}</Label><Slot value={d.firstName} /></Line>
            <Line><Label>{t('t2.middleName')}</Label><Slot value={d.middleName} /></Line>
            <Line>
              <Label n="2">{t('t2.birthYear')}</Label><Slot value={d.birth.year} align="center" />
              <Label>{t('t2.birthMonth')}</Label><Slot value={d.birth.month} grow={1.6} align="center" />
              <Label>{t('t2.birthDay')}</Label><Slot value={d.birth.day} width="9mm" align="center" />
            </Line>
            <Line><Label n="3">{t('t2.birthPlace')}</Label><Slot value={d.birthPlace} /></Line>
            <Line><Slot /></Line>
            <Line><Label n="4">{t('t2.nationality')}</Label><Slot value={d.nationality} /></Line>
            <Line>
              <Label n="5">{t('t2.party')}</Label><Slot value={d.party} grow={2} />
              <Label>{t('t2.partyYear')}</Label><Slot value={d.partyYear} align="center" />
            </Line>
            <Line><Label n="6">{t('t2.youth')}</Label><Slot value={d.youth} align="center" /></Line>
            <Line><Label>{t('t2.youthSince')}</Label><Slot value={d.youthSince} /></Line>
            <Line><Label n="7">{t('t2.tradeUnion')}</Label><Slot value={d.tradeUnion} align="center" /></Line>
            <Line><Label n="8">{t('t2.education')}</Label></Line>
            <Line><Label>a)</Label><Slot value={d.eduLevel} hint={t('t2.eduA')} /></Line>
            <Line><Label>b)</Label><Slot value={d.eduHigher} hint={t('t2.eduB')} /></Line>
            <Line><Label>c)</Label><Slot value={d.eduVocational} hint={t('t2.eduC')} /></Line>
            <Line className="t2-study">
              <Label>d)</Label>
              <span className="t2-label">
                {t('t2.studyForm')}{' '}
                {STUDY_FORMS.map((code, i) => (
                  <span key={code}>
                    <span className={studyForm(code)}>{t(`t2.dict.studyForm.${code}`)}</span>
                    {i < STUDY_FORMS.length - 1 ? ', ' : ' '}
                  </span>
                ))}
                <span className="t2-small">{t('t2.studyFormHint')}</span>
              </span>
            </Line>
            <Line><Label>e)</Label><Slot value={d.eduNote} hint={t('t2.eduE')} /></Line>
            <Line><Label n="9">{t('t2.specialty')}</Label></Line>
            <Line><Slot value={d.specialty} /></Line>
            <Line>
              <Label>{t('t2.diplomaNo')}</Label><Slot value={d.diplomaNumber} />
              <DateSlots parts={d.diplomaDate} t={t} compact />
            </Line>
          </div>

          <div className="t2-col t2-col-right">
            <Line><Label n="10">{t('t2.qualification')}</Label></Line>
            <Line><Slot value={d.qualification} /></Line>
            <Line><Label n="11">{t('t2.mainProfession')}</Label><Slot value={d.mainProfession} /></Line>
            <Line><Label>{t('t2.professionExperience')}</Label><Slot value={d.professionExperience} /></Line>
            <Line><Label n="12">{t('t2.totalExperience')}</Label><Slot value={d.totalExperience} /></Line>
            <Line><Label n="13">{t('t2.continuousExperience')}</Label><Slot value={d.continuousExperience} /></Line>
            <Line><Label n="14">{t('t2.experienceHere')}</Label><Slot value={d.experienceHere} /></Line>
            <Line><Label>{t('t2.lastWork')}</Label><Slot value={d.lastWork} /></Line>
            <Line><Label>{t('t2.lastDismissal')}</Label><Slot value={d.lastDismissal} /></Line>
            <Line><Label n="15">{t('t2.marital')}</Label><Slot value={d.marital} /></Line>
            <Line className="t2-note"><span className="t2-small">{t('t2.familyHint')}</span></Line>
            {family.map((line, i) => (
              <Line key={i}><Label n={String(16 + i)}>{''}</Label><Slot value={line} /></Line>
            ))}
            <Line><Label n="20">{t('t2.passport')}</Label><Slot value={d.passport} /></Line>
            <Line><Label>{t('t2.issuedBy')}</Label><Slot value={d.issuedBy} /></Line>
            <Line><Label>{t('t2.issueDate')}</Label><Slot value={d.issueDate} /></Line>
            <Line><Label n="21">{t('t2.address')}</Label><Slot value={d.address} /></Line>
            <Line><Slot /></Line>
            <Line><Label>{t('t2.phone')}</Label><Slot value={d.phone} /></Line>
          </div>
        </div>

        <div className="t2-foot">
          <Line className="t2-foot-date"><Label>{t('t2.filled')}</Label><DateSlots parts={d.filled} t={t} /></Line>
          <Line className="t2-foot-sign"><Label>{t('t2.signature')}</Label><Slot /></Line>
        </div>
      </div>
    </div>
  );
}

// ---- Оборотная сторона ----

function BackPage({ data: d, t, rotation }: { data: T2Data; t: Translate; rotation: 90 | -90 }) {
  const rows = <T,>(items: T[]) => Array.from({ length: T2_TABLE_ROWS }, (_, i) => items[i]);
  const additionalLines = 6;

  return (
    <div className="t2-page">
      <div className="t2-inner">
        <div className="t2-back" style={{ '--t2-rot': `${rotation}deg` } as CSSProperties}>
          <div className="t2-section t2-center">{t('t2.s2')}</div>
          <div className="t2-mil">
            <div className="t2-col">
              <Line><Label>{t('t2.milGroup')}</Label><Slot value={d.military.group} /></Line>
              <Line><Label>{t('t2.milCategory')}</Label><Slot value={d.military.category} /></Line>
              <Line><Label>{t('t2.milComposition')}</Label><Slot value={d.military.composition} /></Line>
              <Line><Label>{t('t2.milRank')}</Label><Slot value={d.military.rank} /></Line>
            </div>
            <div className="t2-col">
              <Line><Label>{t('t2.milSpecialty')}</Label><Slot value={d.military.specialty} /></Line>
              <Line><Label>{t('t2.milFitness')}</Label><Slot value={d.military.fitness} /></Line>
              <Line><Label>{t('t2.milOffice')}</Label><Slot value={d.military.office} /></Line>
              <Line><Label>{t('t2.milSpecial')}</Label><Slot value={d.military.special} /></Line>
            </div>
          </div>

          <div className="t2-back-body">
            <div className="t2-back-left">
              <div className="t2-section">{t('t2.s3')}</div>
              <table className="t2-table t2-table-appointments">
                <colgroup>
                  <col style={{ width: '13%' }} /><col style={{ width: '24%' }} /><col style={{ width: '22%' }} />
                  <col style={{ width: '12%' }} /><col style={{ width: '15%' }} /><col style={{ width: '14%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{t('t2.colDate')}</th><th>{t('t2.colDept')}</th><th>{t('t2.colPosition')}</th>
                    <th>{t('t2.colGrade')}</th><th>{t('t2.colBasis')}</th><th>{t('t2.colHolderSign')}</th>
                  </tr>
                  <tr className="t2-nums">{[1, 2, 3, 4, 5, 6].map((n) => <th key={n}>{n}</th>)}</tr>
                </thead>
                <tbody>
                  {rows(d.appointments).map((row, i) => (
                    <tr key={i}>
                      <Cell>{row?.date}</Cell><Cell>{row?.department}</Cell><Cell>{row?.position}</Cell>
                      <Cell>{row?.salary}</Cell><Cell>{row?.basis}</Cell><Cell />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="t2-back-right">
              <div className="t2-section">{t('t2.s4')}</div>
              <table className="t2-table t2-table-leaves">
                <colgroup>
                  <col style={{ width: '25%' }} /><col style={{ width: '20%' }} /><col style={{ width: '17%' }} />
                  <col style={{ width: '17%' }} /><col style={{ width: '21%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th rowSpan={2}>{t('t2.colLeaveType')}</th>
                    <th rowSpan={2}>{t('t2.colLeavePeriod')}</th>
                    <th colSpan={2}>{t('t2.colLeaveDates')}</th>
                    <th rowSpan={2}>{t('t2.colBasis')}</th>
                  </tr>
                  <tr><th>{t('t2.colLeaveStart')}</th><th>{t('t2.colLeaveEnd')}</th></tr>
                  <tr className="t2-nums">{[1, 2, 3, 4, 5].map((n) => <th key={n}>{n}</th>)}</tr>
                </thead>
                <tbody>
                  {rows(d.leaves).map((row, i) => (
                    <tr key={i}>
                      <Cell>{row?.type}</Cell><Cell>{row?.period}</Cell><Cell>{row?.from}</Cell>
                      <Cell>{row?.to}</Cell><Cell>{row?.basis}</Cell>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="t2-section">{t('t2.s5')}</div>
              <div className="t2-lines" style={{ '--t2-lines': additionalLines } as CSSProperties}>
                {Array.from({ length: additionalLines }, (_, i) => <div key={i} className="t2-ruled" />)}
                <Fit multiline minPt={5} className="t2-lines-text">{d.additional}</Fit>
              </div>
            </div>
          </div>

          <Line className="t2-termination"><Label>{t('t2.termination')}</Label><Slot value={d.termination} /></Line>
        </div>
      </div>
    </div>
  );
}

function Cell({ children }: { children?: ReactNode }) {
  return <td><Fit multiline minPt={5}>{children ?? ''}</Fit></td>;
}
