import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Link, useNavigate } from 'react-router-dom';
import { AVATAR_PART_LABEL, type AvatarOption, type AvatarPart, type AvatarParts } from '../../lib/avatar';
import { FACE_OPTION_LABEL, FACE_PICKER_PARTS, faceOptionId, facePickerOptions } from '../../lib/knightFace';
import { isStoryItem, STORY_PATH, type RewardItem } from '../../lib/rewards';
import { useLabel, useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';
import { openSupporterUnlock } from '../../state/supporterUnlockStore';
import { useSupporter } from '../../hooks/useSupporter';
import { useMyLook } from '../../hooks/useMyLook';
import { itemById } from '../../lib/equipment';
import { LockIcon } from '../icons/LockIcon';
import { FacedKnight, KnightBust } from './KnightBust';

interface FacePickerProps {
  /** The avatar as saved (or the generated default). */
  value: AvatarParts;
  /** True when the player has saved their own (false = the generated default). */
  custom: boolean;
  lockHint: (item: RewardItem) => string | null;
  onSave: (parts: AvatarParts | null) => Promise<void> | void;
  /** The part tabs to offer (default: every face part). Onboarding offers the key four. */
  parts?: readonly AvatarPart[];
  /** Show the "Open the armory" link (off inside the armory itself and in onboarding). */
  armoryLink?: boolean;
  /**
   * Onboarding: the primary button reads Continue and always saves (the face
   * shown is the one they chose), with Skip beside it; no "Back to default".
   */
  onSkip?: () => void;
  /** Called after a successful save (the armory dialog closes). */
  onSaved?: () => void;
  /** Smaller previews and swatch grid, for a sheet that has to fit the window. */
  compact?: boolean;
  /** Onboarding button labels (default Skip / Continue). */
  skipLabel?: string;
  continueLabel?: string;
  /**
   * The first-run "Make your knight" screen (walkthrough F11): bigger knight
   * and swatches, and one row under the picker, Shuffle then Continue, bottom
   * right. No Skip: Continue keeps whatever is on the knight.
   */
  onboarding?: boolean;
}

/** The parts onboarding asks about first: skin, hair, hair colour, eyes. */
export const ONBOARDING_FACE_PARTS: readonly AvatarPart[] = ['skin', 'hair', 'hairColor', 'eyes'];

/** Parts picked from a colour swatch; the rest preview on the bust. */
const COLOR_PARTS: ReadonlySet<AvatarPart> = new Set(['background', 'skin', 'hairColor']);
/** Eyewear covers the eyes, so eye, mouth and cheek choices preview bare. */
const BARE_PARTS: ReadonlySet<AvatarPart> = new Set(['eyes', 'mouth', 'cheeks']);
/** The heading over each group of colour swatches: natural colours first, then the fantasy ones. */
const GROUP_KEY: Partial<Record<AvatarPart, [MessageKey, MessageKey]>> = {
  skin: ['face.group.human', 'face.group.fantasy'],
  hairColor: ['face.group.natural', 'face.group.fantasy'],
};

/**
 * The Face picker (2026-12-29): the player's avatar parts are their knight's
 * face (src/lib/knightFace.ts), previewed bare-headed on the bust and the
 * whole knight in the rest of the gear it shows. Used by the armory's
 * "Customize look" dialog, /profile#look and "Make your knight" (onboarding:
 * `parts`, `onSkip`). The gear itself lives in the armory.
 * Reward choices show a lock and what unlocks them (src/lib/rewards.ts).
 */
export function FacePicker({ value, custom, lockHint, onSave, parts = FACE_PICKER_PARTS, armoryLink = true, onSkip, onSaved, compact = false, skipLabel, continueLabel, onboarding: firstRun = false }: FacePickerProps) {
  const onboarding = firstRun || onSkip != null;
  const big = firstRun && !compact;
  const t = useT();
  const label = useLabel();
  const navigate = useNavigate();
  const { isSupporter } = useSupporter();
  const loadout = useMyLook().data ?? [];
  // Choices preview bare-headed, so a helm never hides the hair being picked.
  const bareHead = loadout.filter((id) => itemById(id)?.slot !== 'helm');
  const [draft, setDraft] = useState<AvatarParts>(value);
  const [part, setPart] = useState<AvatarPart>(parts.includes('hair') ? (onboarding ? parts[0] : 'hair') : parts[0]);
  const [saving, setSaving] = useState(false);
  const valueKey = JSON.stringify(value);
  useEffect(() => setDraft(JSON.parse(valueKey) as AvatarParts), [valueKey]);
  const dirty = JSON.stringify(draft) !== valueKey;

  const partLabel = (p: AvatarPart) => (p === 'accessory' ? t('face.eyewear') : label('avatarPart', p, AVATAR_PART_LABEL[p]));
  const optionLabel = (p: AvatarPart, id: string, english: string) => label('faceOption', faceOptionId(p, id), FACE_OPTION_LABEL[faceOptionId(p, id)] ?? english);

  const shuffle = () => {
    const next: AvatarParts = { ...draft };
    for (const p of FACE_PICKER_PARTS) {
      const open = facePickerOptions(p).filter((o) => lockHint({ kind: 'avatar', part: p, id: o.id }) == null);
      const pick = open[Math.floor(Math.random() * open.length)]?.id;
      if (pick) (next as unknown as Record<string, string>)[p] = pick;
    }
    setDraft(next);
  };

  const save = async (next: AvatarParts | null) => {
    setSaving(true);
    try {
      await onSave(next);
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const options = facePickerOptions(part);
  const previews = useMemo(
    () => options.map((o) => ({ ...draft, ...(BARE_PARTS.has(part) ? { accessory: 'none' } : {}), [part]: o.id }) as AvatarParts),
    [options, draft, part],
  );

  const swatchGroups = (opts: readonly AvatarOption[]) =>
    [false, true].map((fantasy) => ({ fantasy, options: opts.filter((o) => !!o.fantasy === fantasy) })).filter((g) => g.options.length > 0);

  const renderOption = (o: AvatarOption, i: number) => {
    const hint = lockHint({ kind: 'avatar', part, id: o.id });
    const active = draft[part] === o.id;
    const locked = hint != null && !active;
    const name = optionLabel(part, o.id, o.label);
    const swatch = COLOR_PARTS.has(part) && o.color != null;
    return (
      <li key={o.id}>
        <button
          type="button"
          aria-pressed={active}
          aria-label={locked ? t('face.lockedOption', { name, hint: hint ?? '' }) : name}
          title={hint ?? undefined}
          data-testid={`avatar-option-${part}-${o.id}`}
          data-locked={locked || undefined}
          onClick={() =>
            locked && isStoryItem({ kind: 'avatar', part, id: o.id })
              ? navigate(STORY_PATH)
              : locked
                ? openSupporterUnlock({
                    item: t('supporterUnlock.avatar', { name, part: partLabel(part) }),
                    earnHint: t('supporterUnlock.orEarn', { hint: hint ?? '' }),
                    face: { [part]: o.id },
                  })
                : setDraft((d) => ({ ...d, [part]: o.id }))
          }
          className={clsx(
            'relative flex items-center border-2 transition-colors',
            swatch ? 'p-0.5' : 'w-full flex-col gap-1 p-1.5',
            active ? 'border-accent bg-accent/10' : 'border-text-primary/20 hover:border-accent',
            locked && 'hover:border-text-primary/50',
          )}
        >
          {swatch ? (
            // Colour-only tile: its name is the aria-label.
            <span className={clsx('flex items-center justify-center border border-text-primary/40', big ? 'h-11 w-11' : 'h-8 w-8')} style={{ backgroundColor: o.color }}>
              {locked && (
                <span className="flex h-5 w-5 items-center justify-center bg-surface/90">
                  <LockIcon className="h-3 w-3" />
                </span>
              )}
            </span>
          ) : (
            <>
              <KnightBust parts={previews[i]} loadout={bareHead} frame="none" className={clsx(compact ? 'h-8 w-8' : big ? 'h-14 w-14' : 'h-10 w-10', locked && 'opacity-40')} />
              <span className="flex max-w-full items-center gap-0.5 truncate whitespace-nowrap text-[11px] leading-tight text-text-primary">
                {locked && <LockIcon className="h-3 w-3 shrink-0" />}
                {name}
              </span>
            </>
          )}
        </button>
      </li>
    );
  };

  const firstRunActions = (
    <div className="flex justify-end gap-2" data-testid="face-actions">
      <button type="button" className="btn-outline whitespace-nowrap px-4" onClick={shuffle} data-testid="face-shuffle">
        {t('avatar.shuffle')}
      </button>
      <button type="button" className="btn-primary min-w-[9rem] whitespace-nowrap px-5" disabled={saving} data-testid="avatar-save" onClick={() => void save(draft)}>
        {saving ? t('common.saving') : (continueLabel ?? t('face.continue'))}
      </button>
    </div>
  );

  const picker = (
    <div className={clsx('flex flex-col sm:flex-row', compact ? 'gap-3' : 'gap-4')} data-testid="face-picker">
      <div className={clsx('flex shrink-0 flex-col items-center gap-2', compact ? 'sm:w-48' : big ? 'sm:w-72' : 'sm:w-56')}>
        <div className="flex items-end gap-2">
          {/* Bare-headed, so a helm never hides the face being made. */}
          <KnightBust parts={draft} loadout={bareHead} baron={isSupporter} className={compact ? 'h-20 w-20' : big ? 'h-32 w-32' : 'h-24 w-24'} title={t('face.bust')} />
          <span className={clsx('block border-2 border-text-primary bg-surface', compact ? 'h-20 w-20' : big ? 'h-32 w-32' : 'h-24 w-24')} data-testid="face-knight">
            <FacedKnight parts={draft} loadout={bareHead} title={t('face.knight')} />
          </span>
        </div>
        <div className={clsx('flex justify-center gap-2', firstRun && 'hidden')}>
          <button type="button" className="btn-outline whitespace-nowrap px-2 py-1 text-xs" onClick={shuffle}>
            {t('avatar.shuffle')}
          </button>
          {custom && !onboarding && (
            <button type="button" className="btn-ghost whitespace-nowrap px-2 py-1 text-xs underline" onClick={() => void save(null)} disabled={saving}>
              {t('avatar.backToDefault')}
            </button>
          )}
        </div>
        {firstRun ? null : onboarding ? (
          <div className="flex w-full gap-2">
            <button type="button" className="btn-ghost shrink-0 whitespace-nowrap px-3" disabled={saving} data-testid="face-skip" onClick={onSkip}>
              {skipLabel ?? t('face.skip')}
            </button>
            <button type="button" className="btn-primary min-w-0 flex-1 whitespace-nowrap" disabled={saving} data-testid="avatar-save" onClick={() => void save(draft)}>
              {saving ? t('common.saving') : (continueLabel ?? t('face.continue'))}
            </button>
          </div>
        ) : (
          <button type="button" className="btn-primary w-full whitespace-nowrap" disabled={!dirty || saving} data-testid="avatar-save" onClick={() => void save(draft)}>
            {saving ? t('common.saving') : dirty ? t('face.use') : t('face.saved')}
          </button>
        )}
        {armoryLink && !onboarding && (
          <Link to="/journey?tab=armory" className="btn-outline w-full whitespace-nowrap text-center" data-testid="face-open-armory">
            {t('face.openArmory')}
          </Link>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div role="tablist" aria-label={t('face.part')} className="flex flex-wrap gap-1.5">
          {parts.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={part === p}
              onClick={() => setPart(p)}
              className={clsx(
                'whitespace-nowrap border-2 px-2 py-1 font-mono text-xs uppercase tracking-tight transition-colors',
                part === p ? 'border-text-primary bg-text-primary text-bg' : 'border-text-primary/40 bg-surface text-text-primary hover:border-text-primary',
              )}
            >
              {partLabel(p)}
            </button>
          ))}
        </div>
        {COLOR_PARTS.has(part) ? (
          <div className="flex flex-col gap-2" data-testid={`avatar-options-${part}`}>
            {swatchGroups(options).map((group, gi) => (
              <div key={gi} className="flex flex-col gap-1">
                {GROUP_KEY[part] && <p className="label whitespace-nowrap">{t(GROUP_KEY[part]![group.fantasy ? 1 : 0])}</p>}
                <ul className="flex flex-wrap gap-1.5">{group.options.map((o) => renderOption(o, -1))}</ul>
              </div>
            ))}
          </div>
        ) : (
          <ul className={clsx('grid gap-2', compact ? 'grid-cols-4 sm:grid-cols-6' : 'grid-cols-4')} data-testid={`avatar-options-${part}`}>
            {options.map((o, i) => renderOption(o, i))}
          </ul>
        )}
      </div>
    </div>
  );

  if (!firstRun) return picker;
  return (
    <div className="flex flex-col gap-4">
      {picker}
      {firstRunActions}
    </div>
  );
}
