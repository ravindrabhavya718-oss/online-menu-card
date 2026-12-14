import type { DietaryType, Language } from '../../types/domain';
import { t } from '../../lib/i18n';

export function DietaryBadge({ type, language }: { type: DietaryType; language: Language }) {
  const isVeg = type === 'veg' || type === 'vegan';
  const color = isVeg ? 'border-emerald-700 text-emerald-800' : type === 'egg' ? 'border-amber-700 text-amber-800' : 'border-rose-800 text-rose-900';
  const dot = isVeg ? 'bg-emerald-700' : type === 'egg' ? 'bg-amber-600' : 'bg-rose-700';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border bg-white/80 px-2 py-0.5 text-[11px] font-semibold ${color}`}>
      <span className={`inline-block h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
      <span>{t(language, type)}</span>
    </span>
  );
}
