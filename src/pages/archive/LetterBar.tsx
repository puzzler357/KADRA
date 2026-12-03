import { useTranslation } from 'react-i18next';

export const filterInput = 'bg-surface-3 border border-line text-primary rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent-500';

/** Отбор по букве алфавита: только те буквы, что встречаются в списке. */
export function LetterBar({ letters, value, onChange }: { letters: string[]; value: string; onChange: (letter: string) => void }) {
  const { t } = useTranslation();
  if (letters.length === 0) return null;
  const button = (letter: string, label: string) => (
    <button
      key={letter || 'all'}
      type="button"
      onClick={() => onChange(letter)}
      aria-pressed={value === letter}
      className={`min-w-8 px-2 py-1 rounded-md text-sm font-medium transition-colors ${
        value === letter ? 'bg-accent-600 text-white' : 'bg-surface-3 text-secondary hover:bg-surface-hover'
      }`}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label={t('archive.filters.letter')} className="flex flex-wrap items-center gap-1">
      {button('', t('archive.filters.allLetters'))}
      {letters.map((letter) => button(letter, letter))}
    </div>
  );
}
