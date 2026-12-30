import { useEffect, useRef } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useCosmetics } from '../../hooks/useCosmetics';
import { CloseIcon } from '../icons/CloseIcon';
import { useT } from '../../i18n/useT';
import { FacePicker } from './FacePicker';

/**
 * "Customize look" in the armory (2026-12-30): the Face picker in a dialog,
 * so the armory holds everything about how the knight looks (face here, gear
 * on the page). Saves through useCosmetics like /profile did.
 */
export function CustomizeLookDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { profile } = useAuth();
  const cosmetics = useCosmetics();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    box.current?.focus();
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-text-primary/40 p-3 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t('armory.customizeLook')}
      data-testid="customize-look"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={box}
        tabIndex={-1}
        className="relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col gap-3 overflow-y-auto border-2 border-text-primary bg-surface p-4 shadow-[4px_4px_0_rgb(var(--text-primary))] outline-none sm:p-5"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="heading-md whitespace-nowrap">{t('armory.customizeLook')}</h2>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="btn-ghost p-1" data-testid="customize-look-close">
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
        {profile && (
          <FacePicker
            value={cosmetics.avatar}
            custom={profile.avatar != null}
            lockHint={cosmetics.lockHint}
            onSave={cosmetics.saveAvatar}
            armoryLink={false}
            compact
          />
        )}
        {cosmetics.error && (
          <p className="text-sm text-incorrect" role="alert">
            {cosmetics.error}
          </p>
        )}
      </div>
    </div>
  );
}
