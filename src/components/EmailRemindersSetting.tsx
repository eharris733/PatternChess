import { useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { supabaseService } from '../services/supabaseService';
import { detectTimezone } from '../services/streakService';
import { ContactEmailForm, ContactEmailPending } from './email/ContactEmailForm';
import { useT } from '../i18n/useT';
import { SettingRow, SettingsSection, Switch } from './settings/SettingsUi';

function hourLabel(h: number): string {
  if (h === 0) return '12 am';
  if (h === 12) return '12 pm';
  return h < 12 ? `${h} am` : `${h - 12} pm`;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

/**
 * The one email switch in /profile. Reminders are opt-out: new accounts start
 * on (the sign-in page says so next to "Continue with Google"). Lichess
 * sign-ins share no email address, so they add one here and confirm it by link.
 * Rows (2026-12-30): the switch with the address under it, the hour as a
 * compact select, and one line on why (`email.why`: a non-numeric benefit,
 * since our own holdout numbers aren't significant yet).
 */
export function EmailRemindersSetting() {
  const t = useT();
  const { user, profile, refreshProfile } = useAuth();
  const [on, setOn] = useState(profile?.emailOptIn ?? false);
  const [hour, setHour] = useState(profile?.emailHour ?? 18);
  const [changingAddress, setChangingAddress] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOn(profile?.emailOptIn ?? false);
  }, [profile?.emailOptIn]);
  useEffect(() => {
    setHour(profile?.emailHour ?? 18);
  }, [profile?.emailHour]);

  const contact = profile?.contactEmail ?? null;
  const contactVerified = !!profile?.contactEmailVerifiedAt;
  const email = contact ? (contactVerified ? contact : null) : user?.email || null;
  const pending = !!contact && !contactVerified && !changingAddress;

  const toggle = (next: boolean) => {
    setOn(next);
    setError(null);
    void supabaseService
      .updateEmailOptIn(next)
      .then(() => refreshProfile())
      .catch((err) => {
        console.warn('[email] save failed', err);
        setOn(!next);
        setError(t('email.saveError'));
      });
  };

  const pickHour = (next: number) => {
    const prev = hour;
    setHour(next);
    setError(null);
    void supabaseService
      .updateEmailHour(next, profile?.timezone ? null : detectTimezone())
      .then(() => refreshProfile())
      .catch((err) => {
        console.warn('[email] save failed', err);
        setHour(prev);
        setError(t('email.saveError'));
      });
  };

  return (
    <SettingsSection id="email" title={t('email.title')} intro={t('email.why')} testId="email-reminders-setting">
      {pending && contact ? (
        <div className="px-4 py-3">
          <ContactEmailPending email={contact} onChange={() => setChangingAddress(true)} />
        </div>
      ) : email && !changingAddress ? (
        <>
          <SettingRow
            label={<label htmlFor="email-reminders-switch">{t('email.remindersShort')}</label>}
            value={<span data-testid="email-address">{t('email.toAddress', { email })}</span>}
            control={<Switch id="email-reminders-switch" checked={on} onChange={toggle} testId="email-reminders-switch" label={t('email.remindersShort')} />}
          />
          {on && (
            <SettingRow
              label={<label htmlFor="email-hour">{t('email.sendAtShort')}</label>}
              control={
                <>
                  <select
                    id="email-hour"
                    className="h-9 w-24 rounded-none border-2 border-text-primary bg-surface pl-2 pr-1 font-mono text-sm text-text-primary focus:outline-none focus-visible:shadow-[3px_3px_0_rgb(var(--accent))]"
                    value={hour}
                    onChange={(e) => pickHour(Number(e.target.value))}
                    data-testid="email-hour"
                  >
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                  <span className="whitespace-nowrap text-sm text-text-primary">{t('email.yourTime')}</span>
                </>
              }
            />
          )}
          {contact && (
            <SettingRow
              label={t('email.address')}
              value={contact}
              control={
                <button type="button" className="btn-ghost h-9 px-2 underline" onClick={() => setChangingAddress(true)}>
                  {t('email.change')}
                </button>
              }
            />
          )}
        </>
      ) : (
        <div className="flex flex-col gap-3 px-4 py-3">
          <p className="text-sm text-text-primary">{changingAddress ? t('email.enterNew') : t('email.lichessNoEmailShort')}</p>
          <ContactEmailForm onSaved={() => setChangingAddress(false)} />
        </div>
      )}
      {error && <p className="px-4 py-3 text-sm text-incorrect">{error}</p>}
    </SettingsSection>
  );
}
