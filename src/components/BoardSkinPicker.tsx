import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import { useT } from '../i18n/useT';
import { STORY_PATH } from '../lib/rewards';
import { BOARD_SKINS, BOARD_SKIN_LABEL, boardSkinUrl, type BoardSkin } from '../lib/boardSkins';
import { useThemeStore } from '../state/themeStore';
import { THEME_SWATCHES } from './ThemePicker';
import { LockIcon } from './icons/LockIcon';

/** Two rows of a board (null = the current theme's own), 4 squares wide. */
export function BoardSkinStrip({ skin, className }: { skin: BoardSkin | null; className?: string }) {
  const theme = useThemeStore((s) => s.theme);
  const p = THEME_SWATCHES[theme];
  return (
    <div
      className={clsx('aspect-[2/1] border border-text-primary/40', className)}
      style={
        skin
          ? { backgroundImage: `url('${boardSkinUrl(skin)}')`, backgroundSize: '200% 400%' }
          : { backgroundImage: `conic-gradient(${p.boardDark} 25%, ${p.boardLight} 0 50%, ${p.boardDark} 0 75%, ${p.boardLight} 0)`, backgroundSize: '50% 100%' }
      }
      aria-hidden
    />
  );
}

/** /profile "Board": the theme's own board, or one earned in The Lord of the Board. */
export function BoardSkinPicker({
  value,
  onChange,
  locked,
}: {
  value: BoardSkin | null;
  onChange: (skin: BoardSkin | null) => void;
  /** What unlocks a board the player hasn't earned (src/lib/rewards.ts). */
  locked: (skin: BoardSkin) => string | null;
}) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="board-skin-picker">
      {[null, ...BOARD_SKINS].map((skin) => {
        const label = skin ? BOARD_SKIN_LABEL[skin] : t('profile.look.boardTheme');
        const lockHint = skin ? locked(skin) : null;
        return (
          <button
            key={skin ?? 'theme'}
            type="button"
            aria-pressed={value === skin}
            aria-label={lockHint ? `${label} (locked: ${lockHint})` : undefined}
            data-testid={`board-skin-option-${skin ?? 'theme'}`}
            data-locked={lockHint != null || undefined}
            // Every board is a story reward, so a lock leads to the story.
            onClick={() => (lockHint ? navigate(STORY_PATH) : onChange(skin))}
            className={clsx(
              'flex flex-col gap-2 border-2 bg-surface p-3 text-left transition-all',
              value === skin ? 'border-text-primary shadow-card' : 'border-text-primary/30 hover:border-text-primary',
            )}
          >
            <BoardSkinStrip skin={skin} className={clsx(lockHint && 'opacity-50')} />
            <span className="flex items-center gap-1 text-xs font-semibold text-text-primary">
              {lockHint && <LockIcon className="h-3.5 w-3.5" />}
              {label}
            </span>
            {lockHint && <span className="text-[11px] leading-tight text-text-primary">{lockHint}</span>}
          </button>
        );
      })}
    </div>
  );
}
