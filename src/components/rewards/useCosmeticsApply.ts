import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { equipItem } from '../../services/db/journey';
import { setMyLook } from '../../hooks/useMyLook';
import { JOURNEY_KEY } from '../../hooks/useJourney';
import { useAuth } from '../../auth/useAuth';
import { useThemeStore } from '../../state/themeStore';
import { usePieceSetStore } from '../../state/pieceSetStore';
import { useBoardSkinStore } from '../../state/boardSkinStore';
import { resolveAvatar } from '../../lib/avatar';
import type { RewardItem } from '../../lib/rewards';
import { updateCosmetics } from '../../services/db/cosmetics';
import { authService } from '../../services/authService';

/** "Use it now" from the reward reveal: puts the item on (theme, pieces, board, onto your avatar, or a title as your flair) and saves it. */
export function useCosmeticsApply() {
  const { profile, refreshProfile } = useAuth();
  const qc = useQueryClient();
  return useCallback(
    (item: RewardItem) => {
      if (!profile) return;
      if (item.kind === 'flair') {
        void authService
          .setFlair(profile.id, item.id)
          .then(() => refreshProfile())
          .catch((err) => console.warn('[rewards] wear title failed', err));
        return;
      }
      if (item.kind === 'gear') {
        // The server granted it with the story win (or the rung); wearing it is an armory write.
        void equipItem(item.id)
          .then((st) => {
            setMyLook(qc, profile.id, st.items, st.hiddenSlots);
            void qc.invalidateQueries({ queryKey: JOURNEY_KEY });
          })
          .catch((err) => console.warn('[rewards] equip failed', err));
        return;
      }
      let patch: Parameters<typeof updateCosmetics>[0] | null = null;
      if (item.kind === 'theme') {
        useThemeStore.getState().setTheme(item.id);
        patch = { theme: item.id };
      } else if (item.kind === 'pieceSet') {
        usePieceSetStore.getState().setPieceSet(item.id);
        patch = { pieceSet: item.id };
      } else if (item.kind === 'board') {
        useBoardSkinStore.getState().setBoardSkin(item.id);
        patch = { boardSkin: item.id };
      } else if (item.kind === 'avatar') {
        patch = { avatar: { ...resolveAvatar(profile.avatar, profile.id), [item.part]: item.id } };
      }
      if (!patch) return;
      void updateCosmetics(patch)
        .then(() => refreshProfile())
        .catch((err) => console.warn('[rewards] apply failed', err));
    },
    [profile, refreshProfile, qc],
  );
}
