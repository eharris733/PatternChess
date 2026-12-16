import type { MessageKey } from '../i18n/i18n';

export type TimeControlId = 'bullet' | 'blitz' | 'rapid' | 'classical';

/** The catalog key for a time control's name ("Blitz", "Rápidas"…). */
export function timeControlKey(tc: TimeControlId): MessageKey {
  return `gameType.${tc}` as MessageKey;
}
