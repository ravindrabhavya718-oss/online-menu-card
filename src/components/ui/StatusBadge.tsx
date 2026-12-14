import type { KitchenItemStatus, Language, OrderStatus } from '../../types/domain';
import { t, type TranslationKey } from '../../lib/i18n';

const STYLE_MAP: Record<OrderStatus, string> = {
  NEW: 'bg-amber-100 text-amber-900 border-amber-300',
  ACCEPTED: 'bg-sky-100 text-sky-900 border-sky-300',
  PREPARING: 'bg-orange-100 text-orange-900 border-orange-300',
  READY: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  SERVED: 'bg-teal-100 text-teal-900 border-teal-300',
  COMPLETED: 'bg-stone-200 text-stone-800 border-stone-300',
  CANCELLED: 'bg-rose-100 text-rose-900 border-rose-300',
};

export function StatusBadge({
  status,
  language = 'en',
}: {
  status: OrderStatus | KitchenItemStatus;
  language?: Language;
}) {
  const key = `status_${status}` as TranslationKey;
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STYLE_MAP[status]}`}>
      {t(language, key)}
    </span>
  );
}
