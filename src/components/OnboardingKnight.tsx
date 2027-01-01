import { useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { useCosmetics } from '../hooks/useCosmetics';
import { defaultAvatar, type AvatarParts } from '../lib/avatar';
import { markKnightStepDone } from '../lib/knightStep';
import { track } from '../lib/analytics';
import { FacePicker, ONBOARDING_FACE_PARTS } from './knight/FacePicker';
import { useT } from '../i18n/useT';

/**
 * "Make your knight" (src/lib/knightStep.ts): a new account picks its
 * knight's face (skin, hair, hair colour, eyes) with the bust and the whole
 * knight previewing it, Shuffle, Continue or Skip. Both save, so it never
 * comes back; the armory's "Customize look" changes it later.
 */
export function OnboardingKnight({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { profile } = useAuth();
  const cosmetics = useCosmetics();
  const [leaving, setLeaving] = useState(false);
  if (!profile) return null;

  const finish = async (parts: AvatarParts, how: 'continue' | 'skip') => {
    if (leaving) return;
    setLeaving(true);
    markKnightStepDone(profile.id);
    track('onboarding_answered', { step: 'knight', choice: how, flow: 'account' });
    try {
      await cosmetics.saveAvatar(parts);
    } catch (e) {
      // The local mark still ends the step; the face can be set in the armory.
      console.warn('[onboarding] knight save failed', e);
    }
    onDone();
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 [@media(max-height:700px)]:gap-2" data-testid="onboarding-knight">
      <div className="flex flex-col gap-1">
        <h1 className="heading-lg whitespace-nowrap">{t('onb.knight.title')}</h1>
        <p className="truncate text-sm text-text-primary">{t('onb.knight.hint')}</p>
      </div>
      <div className="border-2 border-text-primary bg-surface p-4 shadow-card sm:p-5">
        <FacePicker
          value={cosmetics.avatar}
          custom={false}
          lockHint={cosmetics.lockHint}
          parts={ONBOARDING_FACE_PARTS}
          compact
          onSave={(parts) => finish(parts ?? defaultAvatar(profile.id), 'continue')}
          onSkip={() => void finish(defaultAvatar(profile.id), 'skip')}
        />
      </div>
    </div>
  );
}
