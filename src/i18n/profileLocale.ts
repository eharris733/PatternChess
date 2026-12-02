import { currentUserId } from '../services/db/currentUser';
import { updateProfileLocale } from '../services/db/profiles';
import type { Locale } from './i18n';

/**
 * The app language follows the player into their emails: the notifier Worker
 * writes daily plans, reports and the footer in `profiles.locale` (es/pt copy,
 * English for anything not translated yet).
 *
 * Written (1) whenever the player picks a language (`localeStore.setLocale`,
 * signed in only: a signed-out pick on the landing footer stays on the
 * device) and (2) once after sign-in when the profile has none yet
 * (`AuthProvider`), from the language on screen. A device's browser language
 * never overwrites a choice saved from another device. Fire and forget:
 * failures only log, and nothing waits on it.
 */
export async function saveProfileLocale(locale: Locale): Promise<void> {
  try {
    if (!(await currentUserId())) return;
    await updateProfileLocale(locale);
  } catch (err) {
    console.warn('[i18n] could not save the email language', err);
  }
}

/** After sign-in: the profile's saved language, or null when it has none. */
export function syncProfileLocaleOnSignIn(saved: Locale | null, onScreen: Locale): void {
  if (saved == null) void saveProfileLocale(onScreen);
}
