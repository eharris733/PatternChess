import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useCosmetics } from '../../hooks/useCosmetics';
import { defaultAvatar, type AvatarParts } from '../../lib/avatar';
import { markKnightStepDone } from '../../lib/knightStep';
import { track } from '../../lib/analytics';
import { FacePicker, ONBOARDING_FACE_PARTS } from '../knight/FacePicker';
import { BrandLockup } from '../BrandLogo';
import { useT } from '../../i18n/useT';

interface Props {
  /** Positions the guest trained, and the gold they earned (null = not known yet). */
  positions: number;
  gold: number | null;
  onDone: (made: boolean) => void;
}

/**
 * "Make your knight" for a guest (2026-12-31 Baron audit, the `knight` arm of
 * KNIGHT_WALL in src/lib/experiments.ts): after the free positions and before
 * the sign-up wall, full screen, so the wall can ask them to save a knight
 * they just made. The face is saved on the guest's profile and moves to the
 * account with everything else (functions/_shared/guestMerge.ts), so the
 * account's own knight step never repeats it. "Later" saves nothing: the
 * account asks again after sign-up.
 */
export function GuestKnightStep({ positions, gold, onDone }: Props) {
  const t = useT();
  const { profile } = useAuth();
  const cosmetics = useCosmetics();
  const [leaving, setLeaving] = useState(false);
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    track('onboarding_step_viewed', { step: 'knight', flow: 'guest' });
  }, []);
  if (!profile) return null;

  const make = async (parts: AvatarParts) => {
    if (leaving) return;
    setLeaving(true);
    track('onboarding_answered', { step: 'knight', choice: 'continue', flow: 'guest' });
    try {
      await cosmetics.saveAvatar(parts);
      markKnightStepDone(profile.id);
    } catch (e) {
      console.warn('[guest] knight save failed', e);
    }
    onDone(true);
  };

  const later = () => {
    if (leaving) return;
    track('onboarding_answered', { step: 'knight', choice: 'later', flow: 'guest' });
    onDone(false);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-bg" role="dialog" aria-modal="true" aria-labelledby="guest-knight-title" data-testid="guest-knight">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-4 p-4 sm:p-8 [@media(max-height:700px)]:gap-2">
        <BrandLockup size="sm" className="self-start" />
        <div className="flex flex-col gap-1">
          <h1 id="guest-knight-title" className="heading-lg">
            {t('onb.knight.title')}
          </h1>
          <p className="text-sm text-text-primary" data-testid="guest-knight-earned">
            {gold != null && gold > 0
              ? t('guestKnight.earned', { count: positions, gold: String(gold) })
              : t('guestKnight.earnedNoGold', { count: positions })}
          </p>
        </div>
        <div className="border-2 border-text-primary bg-surface p-4 shadow-card sm:p-5">
          <FacePicker
            value={cosmetics.avatar}
            custom={false}
            lockHint={cosmetics.lockHint}
            parts={ONBOARDING_FACE_PARTS}
            compact
            armoryLink={false}
            skipLabel={t('guestKnight.later')}
            continueLabel={t('guestKnight.mine')}
            onSave={(parts) => make(parts ?? defaultAvatar(profile.id))}
            onSkip={later}
          />
        </div>
      </div>
    </div>
  );
}
