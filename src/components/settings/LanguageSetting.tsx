import clsx from 'clsx';
import { LOCALES, LOCALE_NATIVE_NAME } from '../../i18n/i18n';
import { useLocaleStore } from '../../i18n/localeStore';
import { useT } from '../../i18n/useT';
import { SettingRow, SettingsSection } from './SettingsUi';

/**
 * /profile#language: the app language. Defaults to the browser's language;
 * a pick is remembered on this device (localStorage, `localeStore`). Each
 * option is named in its own language.
 */
export function LanguageSetting() {
  const t = useT();
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);

  return (
    <SettingsSection id="language" title={t('language.title')} testId="language-setting">
      <SettingRow
        label={t('language.picker')}
        value={t('language.helpShort')}
        stackOnPhone
        control={
          <div role="radiogroup" aria-label={t('language.picker')} className="flex">
            {LOCALES.map((l, i) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={locale === l}
                lang={l}
                onClick={() => void setLocale(l)}
                data-testid={`language-${l}`}
                className={clsx(
                  'h-9 whitespace-nowrap border-2 border-text-primary px-3 text-sm transition-colors',
                  i > 0 && '-ml-[2px]',
                  locale === l ? 'relative z-10 bg-gold-light/40 font-semibold' : 'bg-surface hover:bg-accent/10',
                )}
              >
                {LOCALE_NATIVE_NAME[l]}
              </button>
            ))}
          </div>
        }
      />
    </SettingsSection>
  );
}
