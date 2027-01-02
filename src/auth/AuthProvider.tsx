import { createContext, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authClient, isGuestEmail, isLichessPlaceholderEmail } from '../lib/authClient';
import { ApiError, onUnauthorized } from '../lib/api';
import { runSessionEndHooks } from '../lib/sessionEnd';
import { queryClient } from '../lib/queryClient';
import { clearPersistedQueries, shouldPersistQuery } from '../lib/queryPersist';
import { authService } from '../services/authService';
import { takeStoredReferral } from '../lib/referral';
import { takeStoredSignupTouch } from '../lib/signupSource';
import type { UserProfile } from '../models/userProfile';
import { useSyncStore } from '../state/syncStore';
import { useOnboardingStore } from '../state/onboardingStore';
import { hasStoredTheme, useThemeStore } from '../state/themeStore';
import { hasStoredBoardSkin, useBoardSkinStore } from '../state/boardSkinStore';
import { hasStoredPieceSet, usePieceSetStore } from '../state/pieceSetStore';
import { updateCosmetics } from '../services/db/cosmetics';
import { setCachedUserId } from '../services/db/currentUser';
import { ProfileFreshness } from './profileFreshness';
import { isAdminEmail } from './admin';
import { captureExperimentOverrides } from '../lib/experiments';
import { analyticsSignedOut, identifyUser, setPersonProps } from '../lib/analytics';
import { trackSignupOnce } from '../lib/guestLink';
import { requestedLocale } from '../i18n/localeStore';
import { syncProfileLocaleOnSignIn } from '../i18n/profileLocale';
import { ACCOUNT_RETRY_DELAYS_MS, ACCOUNT_TIMEOUT_MS, readWithRetries, type AccountLoad } from './accountLoad';
import { mayAwaitQuestions } from '../lib/accountOnboarding';
import { useGuestOnboardingStore } from '../state/guestOnboardingStore';
import { supabaseService } from '../services/supabaseService';
import { markReturningPlayer } from '../lib/returningPlayer';

export type AuthProviderId = 'google' | 'lichess' | 'email' | 'guest';

/**
 * The signed-in user. `email` is null for Lichess accounts (better-auth stores
 * a `<id>@lichess.invalid` placeholder, which never leaves this mapping).
 * `user_metadata` / `app_metadata` mirror the Supabase fields the app used to
 * read, so older readers keep working.
 */
export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
  emailVerified: boolean;
  provider: AuthProviderId;
  /**
   * A landing guest (better-auth anonymous user, 2026-12-03): trains its first
   * positions before signing up; only /training and /play render for it.
   */
  isGuest: boolean;
  createdAt: string | null;
  user_metadata: {
    full_name?: string;
    name?: string;
    avatar_url?: string;
    picture?: string;
    preferred_username?: string;
  };
  app_metadata: { provider: AuthProviderId };
}

export interface AuthSession {
  /** better-auth session id. */
  id: string;
  user: AuthUser;
  expiresAt: string | null;
}

export interface AuthContextValue {
  session: AuthSession | null;
  user: AuthUser | null;
  profile: UserProfile | null;
  loading: boolean;
  /** Whether the session or profile read is being retried, or gave up (accountLoad.ts). */
  accountLoad: AccountLoad;
  /** Load the session and profile again (the error card's button). */
  retryAccount: () => void;
  refreshProfile: () => Promise<void>;
  /**
   * Optimistic profile change: shows `patch` at once, runs `persist` (the
   * server write), then re-reads the row. A re-read that started before the
   * change can't undo it; a failed write reverts the patch and rethrows.
   */
  updateProfileOptimistic: (patch: Partial<UserProfile>, persist: () => Promise<void>) => Promise<void>;
  /** Re-read the session from the server (e.g. after a profile/email change). */
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue>({
  session: null,
  user: null,
  profile: null,
  loading: true,
  accountLoad: 'ok',
  retryAccount: () => {},
  refreshProfile: async () => {},
  updateProfileOptimistic: async (_patch, persist) => persist(),
  refreshSession: async () => {},
  signOut: async () => {},
});

interface RawUser {
  id: string;
  email?: string | null;
  name?: string | null;
  image?: string | null;
  emailVerified?: boolean | null;
  isAnonymous?: boolean | null;
  createdAt?: Date | string | null;
}

function iso(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

/**
 * How the player signs in, for analytics: better-auth's linked accounts
 * (google / lichess / credential). A verified email is no sign of Google
 * (2026-12-30 audit: email sign-ups were reported as Google). Falls back to
 * the session's guess when the list can't be read.
 */
async function resolveSignInProvider(user: AuthUser): Promise<AuthProviderId> {
  if (user.provider === 'guest' || user.provider === 'lichess') return user.provider;
  try {
    const { data } = await authClient.listAccounts();
    const ids = new Set(((data ?? []) as Array<{ providerId: string }>).map((a) => a.providerId));
    if (ids.has('google')) return 'google';
    if (ids.size > 0) return ids.has('lichess') && !ids.has('credential') ? 'lichess' : 'email';
  } catch {
    /* the guess below */
  }
  return user.provider;
}

export function toAuthUser(raw: RawUser): AuthUser {
  const guest = !!raw.isAnonymous || isGuestEmail(raw.email);
  const lichess = isLichessPlaceholderEmail(raw.email);
  const provider: AuthProviderId = guest ? 'guest' : lichess ? 'lichess' : raw.emailVerified ? 'google' : 'email';
  const name = guest ? undefined : raw.name || undefined;
  const image = raw.image || undefined;
  return {
    id: raw.id,
    email: lichess || guest ? null : (raw.email ?? null),
    name: guest ? null : (raw.name ?? null),
    image: raw.image ?? null,
    emailVerified: !!raw.emailVerified,
    provider,
    isGuest: guest,
    createdAt: iso(raw.createdAt),
    user_metadata: {
      full_name: lichess ? undefined : name,
      name,
      avatar_url: image,
      picture: image,
      preferred_username: lichess ? name : undefined,
    },
    app_metadata: { provider },
  };
}

function scrubAuthFromUrl() {
  const url = new URL(window.location.href);
  const dirty =
    url.searchParams.has('code') ||
    url.searchParams.has('error') ||
    url.searchParams.has('error_description') ||
    url.hash.includes('access_token');
  if (!dirty) return;
  url.searchParams.delete('code');
  url.searchParams.delete('error');
  url.searchParams.delete('error_description');
  url.hash = '';
  window.history.replaceState(window.history.state, '', url.pathname + url.search);
}

/** Minimum gap between session re-reads triggered by 401 answers. */
const UNAUTHORIZED_RECHECK_MS = 5000;

/** Never leave one account's cached games/stats for the next sign-in. */
function clearUserState() {
  runSessionEndHooks();
  queryClient.removeQueries({ predicate: shouldPersistQuery });
  void clearPersistedQueries();
  useSyncStore.getState().reset();
  useOnboardingStore.getState().reset();
}

/**
 * A session whose account row is gone (deleted from D1 while its KV session
 * lived on) can never load a profile: sign it out so the visitor lands on
 * /login instead of an empty shell. Re-reads the session first, so a newer
 * sign-in that replaced the cookie meanwhile is never the one revoked.
 */
async function endOrphanSession(orphanId: string): Promise<boolean> {
  try {
    const { data } = await authClient.getSession();
    if (data?.user?.id !== orphanId) return true;
    await authService.signOut();
    return true;
  } catch (err) {
    console.warn('[auth] could not end orphan session', err);
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending, error: sessionError, refetch } = authClient.useSession();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const profileRef = useRef<UserProfile | null>(null);
  profileRef.current = profile;
  // A read that left before a local change must not put the old row back
  // (the Casual → Regular bug, profileFreshness.ts).
  const freshness = useRef(new ProfileFreshness());
  // The user whose profile is loaded (or loading). The session atom re-emits
  // on every refetch (window focus etc.), so profile/referral work is keyed on
  // the user id changing, not on the emission.
  const loadedUserId = useRef<string | null>(null);
  const prevUserId = useRef<string | null | undefined>(undefined);

  const rawUser = (data?.user ?? null) as RawUser | null;
  const rawSession = (data?.session ?? null) as { id: string; expiresAt?: Date | string | null } | null;
  const userKey = rawUser
    ? [rawUser.id, rawUser.email, rawUser.name, rawUser.image, rawUser.emailVerified, rawUser.isAnonymous].join('|')
    : '';
  const sessionKey = rawSession ? `${rawSession.id}|${iso(rawSession.expiresAt)}` : '';

  // Keep the same object while nothing meaningful changed, so the context (and
  // its ~80 consumers) don't re-render on every refetch.
  const session = useMemo<AuthSession | null>(
    () =>
      rawUser && rawSession
        ? { id: rawSession.id, user: toAuthUser(rawUser), expiresAt: iso(rawSession.expiresAt) }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userKey, sessionKey],
  );
  const userId = session?.user.id ?? null;
  const pending = isPending && !data;

  // The session read itself can fail or hang (offline, a busy server). That
  // says nothing about being signed in, so it's retried before anyone is sent
  // to /login; after that the error card shows (RequireAuth).
  const sessionDown = !data && !!sessionError && sessionError.status !== 401;
  const [sessionTries, setSessionTries] = useState(0);
  const sessionFailed = sessionTries > ACCOUNT_RETRY_DELAYS_MS.length;
  const loading = (pending || sessionDown) && !sessionFailed;
  useEffect(() => {
    if (!pending && !sessionDown) {
      setSessionTries(0);
      return;
    }
    if (sessionFailed) return;
    const wait = sessionDown ? (ACCOUNT_RETRY_DELAYS_MS[sessionTries] ?? 0) : ACCOUNT_TIMEOUT_MS;
    const id = window.setTimeout(() => {
      if (sessionTries < ACCOUNT_RETRY_DELAYS_MS.length) void refetch();
      setSessionTries((n) => n + 1);
    }, wait);
    return () => window.clearTimeout(id);
  }, [pending, sessionDown, sessionFailed, sessionTries, refetch]);

  const [profileLoad, setProfileLoad] = useState<AccountLoad>('ok');
  const [loadKey, setLoadKey] = useState(0);
  const accountLoad: AccountLoad = sessionFailed
    ? 'failed'
    : sessionTries > 0 && (pending || sessionDown)
      ? 'retrying'
      : userId
        ? profileLoad
        : 'ok';
  const retryAccount = useCallback(() => {
    setSessionTries(0);
    setProfileLoad('ok');
    void refetch();
    setLoadKey((n) => n + 1);
  }, [refetch]);
  // Back online: try again without waiting for the button.
  useEffect(() => {
    if (accountLoad !== 'failed') return;
    window.addEventListener('online', retryAccount);
    return () => window.removeEventListener('online', retryAccount);
  }, [accountLoad, retryAccount]);

  const refreshProfile = useCallback(async () => {
    const token = freshness.current.beginRead();
    try {
      const p = await authService.getProfile();
      if (freshness.current.canApply(token)) setProfile(p);
    } catch (err) {
      // Keep the profile we have: dropping it made every reader fall back to
      // the defaults (a Casual plan read as Regular until the next load).
      console.warn('[auth] refreshProfile failed', err);
    }
  }, []);

  const updateProfileOptimistic = useCallback(
    async (patch: Partial<UserProfile>, persist: () => Promise<void>) => {
      const current = profileRef.current;
      const before: Partial<UserProfile> = {};
      if (current) {
        for (const key of Object.keys(patch) as (keyof UserProfile)[]) {
          (before as Record<string, unknown>)[key] = current[key];
        }
      }
      setProfile((p) => (p ? { ...p, ...patch } : p));
      const end = freshness.current.beginWrite();
      try {
        await persist();
      } catch (err) {
        end();
        setProfile((p) => (p ? { ...p, ...before } : p));
        throw err;
      }
      end();
      await refreshProfile();
    },
    [refreshProfile],
  );

  const refreshSession = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const signOut = useCallback(async () => {
    await authService.signOut();
  }, []);

  // An RPC answered 401 while we think we're signed in: the session ended
  // elsewhere (expired, signed out in another tab, revoked). Re-read it, so a
  // dead session signs the app out (and stops its background jobs) instead of
  // every request failing. Throttled: a burst of 401s costs one re-read.
  useEffect(() => {
    if (!userId) return;
    let lastCheck = 0;
    return onUnauthorized(() => {
      const now = Date.now();
      if (now - lastCheck < UNAUTHORIZED_RECHECK_MS) return;
      lastCheck = now;
      void refetch();
    });
  }, [userId, refetch]);

  // Session changes: cache the id, clear state on sign-out / account switch,
  // and load (or create) the profile for a newly signed-in user.
  useEffect(() => {
    if (loading) return;
    setCachedUserId(userId);
    scrubAuthFromUrl();
    const prev = prevUserId.current;
    prevUserId.current = userId;
    if (prev && prev !== userId) clearUserState();

    const user = session?.user ?? null;
    if (!user) {
      loadedUserId.current = null;
      setProfile(null);
      analyticsSignedOut();
      return;
    }
    // A guest stays an anonymous PostHog person: identifying it would split
    // the funnel in two when the real account (a new id) signs in.
    if (!user.isGuest) {
      markReturningPlayer();
      // The session can't tell Google from an email sign-in (both verified): the linked accounts can.
      void resolveSignInProvider(user).then((provider) => {
        identifyUser({ id: user.id, provider, isAdmin: isAdminEmail(user.email), createdAt: user.createdAt });
        // Admins may force an A/B arm on production too (walkthrough F14).
        if (isAdminEmail(user.email)) captureExperimentOverrides(true);
        trackSignupOnce({ ...user, provider });
      });
    }
    if (user.id === loadedUserId.current) return;
    loadedUserId.current = user.id;
    let cancelled = false;
    setProfileLoad('ok');
    const noUser = (err: unknown) => err instanceof ApiError && err.code === 'no_user';
    void readWithRetries(() => authService.getOrCreateProfile(user), {
      cancelled: () => cancelled,
      giveUp: noUser,
      onRetry: () => {
        if (!cancelled) setProfileLoad('retrying');
      },
    })
      .then((p) => {
        if (cancelled || loadedUserId.current !== p.id) return;
        setProfile(p);
        setProfileLoad('ok');
        setPersonProps({
          has_lichess: !!p.lichessUsername,
          has_chesscom: !!p.chesscomUsername,
          commitment_level: p.dailyGoals.level,
        });
        // Emails speak the app language: save it once if the profile has none.
        syncProfileLocaleOnSignIn(p.emailLocale, requestedLocale());
        // Referral and first-touch belong to the real account: a guest leaves
        // them stored until it signs up.
        if (user.isGuest) return;
        const ref = takeStoredReferral();
        if (ref && ref !== p.referralCode) {
          void authService
            .claimReferral(ref)
            .catch((err) => console.warn('[auth] claim_referral failed', err));
        }
        const touch = takeStoredSignupTouch();
        if (touch) {
          void authService
            .claimSignupSource(touch)
            .catch((err) => console.warn('[auth] claim_signup_source failed', err));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[auth] getOrCreateProfile failed', err);
        if (loadedUserId.current === user.id) loadedUserId.current = null;
        if (!noUser(err)) return setProfileLoad('failed');
        void endOrphanSession(user.id).then((ended) => {
          if (!ended && !cancelled) setProfileLoad('failed');
        });
      });
    return () => {
      cancelled = true;
      // StrictMode/unmount: allow the re-run to load again.
      if (loadedUserId.current === user.id) loadedUserId.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, userId, loadKey]);

  // This account answered which games to train on (/start).
  const questionsStarted = useGuestOnboardingStore((s) => s.started && !!s.userId && s.userId === userId);
  const timeControlsKey = profile
    ? [...profile.preferredTimeControls].sort().join(',')
    : '';
  useEffect(() => {
    if (!profile) return;
    const start = () => void useSyncStore.getState().startForProfile(profile);
    if (questionsStarted || !mayAwaitQuestions(profile, !!session?.user.isGuest)) return start();
    // A new account still has the questions ahead: its first import waits for
    // the time controls it picks there. An account with games just syncs.
    let stale = false;
    void supabaseService
      .getTotalGameCount()
      .catch(() => 1)
      .then((n) => {
        if (!stale && n > 0) start();
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    questionsStarted,
    profile?.id,
    profile?.lichessUsername,
    profile?.chesscomUsername,
    profile?.preferredRatedOnly,
    timeControlsKey,
  ]);

  // Reconcile the signed-in profile's board theme with this device once per
  // profile load. The device's own choice is authoritative: a device that has
  // already picked a theme keeps it (so a stale/default server value can't
  // revert it across sessions), and we sync that choice back up so the server
  // converges. Only a device with no local choice adopts the server theme.
  useEffect(() => {
    if (!profile) return;
    const localTheme = useThemeStore.getState().theme;
    if (!hasStoredTheme()) {
      if (profile.boardTheme && profile.boardTheme !== localTheme) {
        useThemeStore.getState().setTheme(profile.boardTheme);
      }
      return;
    }
    if (profile.boardTheme !== localTheme) {
      const next = { ...profile, boardTheme: localTheme };
      setProfile(next);
      void authService
        .updateProfile(next)
        .catch((err) => console.warn('[auth] sync boardTheme failed', err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  // Same reconciliation for the piece set (profiles.piece_set, migration 0005).
  useEffect(() => {
    if (!profile) return;
    const local = usePieceSetStore.getState().pieceSet;
    if (!hasStoredPieceSet()) {
      if (profile.pieceSet !== local) usePieceSetStore.getState().setPieceSet(profile.pieceSet);
      return;
    }
    if (profile.pieceSet !== local) {
      setProfile((p) => (p ? { ...p, pieceSet: local } : p));
      void updateCosmetics({ pieceSet: local }).catch((err) => console.warn('[auth] sync pieceSet failed', err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  // And for the board skin (profiles.board_skin, migration 0032).
  useEffect(() => {
    if (!profile) return;
    const local = useBoardSkinStore.getState().boardSkin;
    if (!hasStoredBoardSkin()) {
      if (profile.boardSkin !== local) useBoardSkinStore.getState().setBoardSkin(profile.boardSkin);
      return;
    }
    if (profile.boardSkin !== local) {
      setProfile((p) => (p ? { ...p, boardSkin: local } : p));
      void updateCosmetics({ boardSkin: local }).catch((err) => console.warn('[auth] sync boardSkin failed', err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      loading,
      accountLoad,
      retryAccount,
      refreshProfile,
      updateProfileOptimistic,
      refreshSession,
      signOut,
    }),
    [session, profile, loading, accountLoad, retryAccount, refreshProfile, updateProfileOptimistic, refreshSession, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
