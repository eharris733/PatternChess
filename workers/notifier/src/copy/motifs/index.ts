// Motif labels in the email's language. EmailData carries the English
// display label (MOTIF_LABEL, mapped in outbox.ts / facts/report.ts), so the
// es/pt copy looks the id back up from it and prints the app's own
// translation (src/i18n/<locale>.json label.motif.*). An unknown label is
// returned as it came.
import { MOTIF_LABEL } from '../../motifLabels';
import type { Locale } from '../../templates/types';
import { motifsEs } from './es';
import { motifsPt } from './pt';

export const MOTIF_LABELS: Record<Exclude<Locale, 'en'>, Record<string, string>> = { es: motifsEs, pt: motifsPt };

const ID_BY_LABEL = new Map(Object.entries(MOTIF_LABEL).map(([id, label]) => [label, id]));

/** 'Missed fork' → 'Ataque doble no visto' (es) / 'Garfo não visto' (pt); English stays. */
export function motifLabel(label: string, locale: Locale): string {
  if (locale === 'en') return label;
  const id = ID_BY_LABEL.get(label);
  return (id && MOTIF_LABELS[locale][id]) || label;
}
