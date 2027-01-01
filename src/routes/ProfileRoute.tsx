import { ChessTitle } from '../components/ChessTitle';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useAuth } from '../auth/useAuth';
import { authService } from '../services/authService';
import type { TimeControlCategory } from '../services/chessApiService';
import { supabaseService } from '../services/supabaseService';
import {
  BackfillProgress,
  runGameMetadataBackfill,
} from '../services/gameMetadataBackfill';
import { RankBadge } from '../components/insights/RankBadge';
import { FlairBadge, FLAIR_RING_CLASS } from '../components/FlairBadge';
import { FlairPickerModal } from '../components/FlairPicker';
import { AchievementsTrophyLink } from '../components/achievements/AchievementsTrophyLink';
import { flairById } from '../lib/flair';
import { TIME_CONTROL_OPTIONS } from '../components/GameTypePreferences';
import { MiniSwatch, THEME_SWATCHES, ThemePicker } from '../components/ThemePicker';
import { BoardSkinPicker, BoardSkinStrip } from '../components/BoardSkinPicker';
import { PieceSetPicker, PieceSetStrip } from '../components/PieceSetPicker';
import { MyKnightBust } from '../components/knight/KnightBust';
import { ChevronIcon } from '../components/icons/ChevronIcon';
import { SignInMethods } from '../components/settings/SignInMethods';
import { SettingToggleCard } from '../components/settings/SettingToggleCard';
import { DisclosureRow, SettingRow, SettingsSection, Switch } from '../components/settings/SettingsUi';
import { EventsStateSetting } from '../components/settings/EventsStateSetting';
import { DeleteAccountSetting } from '../components/settings/DeleteAccountSetting';
import { BaronSetting } from '../components/settings/BaronSetting';
import {
  AutoplayPreview,
  HideInfoPreview,
  RawEvalPreview,
  SoundsPreview,
} from '../components/settings/TrainingPrefPreviews';
import { useRecentTrainingSessions } from '../hooks/useTrainingActivity';
import { useDrillFeedbackPrefs } from '../hooks/useDrillFeedbackPrefs';
import { useCosmetics } from '../hooks/useCosmetics';
import { CommitmentPicker } from '../components/CommitmentPicker';
import { EmailRemindersSetting } from '../components/EmailRemindersSetting';
import { LanguageSetting } from '../components/settings/LanguageSetting';
import { BOARD_THEME_LABEL } from '../state/themeStore';
import { PIECE_SET_INFO } from '../lib/pieceSets';
import { BOARD_SKIN_LABEL } from '../lib/boardSkins';
import { useT } from '../i18n/useT';
import type { MessageKey } from '../i18n/i18n';

/** In-page sections, in order; the chips at the top jump to them (also reachable as /profile#<id>). */
const SECTIONS: readonly { id: string; label: MessageKey }[] = [
  { id: 'supporter', label: 'profile.section.supporter' },
  { id: 'settings', label: 'profile.section.accounts' },
  { id: 'commitment', label: 'profile.section.dailyPlan' },
  { id: 'training', label: 'profile.section.training' },
  { id: 'look', label: 'profile.section.look' },
  { id: 'language', label: 'profile.section.language' },
  { id: 'email', label: 'profile.section.email' },
  { id: 'community', label: 'profile.section.community' },
  { id: 'account', label: 'profile.section.account' },
];

/** The section in view, for the nav's highlight: the last one whose top has passed a line near the top. */
function useActiveSection(ready: boolean): string {
  const [active, setActive] = useState(SECTIONS[0].id);
  useEffect(() => {
    if (!ready) return;
    const main = document.querySelector('main');
    if (!main) return;
    const pick = () => {
      const line = main.getBoundingClientRect().top + 120;
      let current = SECTIONS[0].id;
      for (const s of SECTIONS) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= line) current = s.id;
      }
      // At the very bottom the last sections can't reach the line: light the last.
      if (main.scrollTop + main.clientHeight >= main.scrollHeight - 4) current = SECTIONS[SECTIONS.length - 1].id;
      setActive(current);
    };
    pick();
    main.addEventListener('scroll', pick, { passive: true });
    return () => main.removeEventListener('scroll', pick);
  }, [ready]);
  return active;
}

export function ProfileRoute() {
  const { profile, refreshProfile, user } = useAuth();
  const t = useT();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [flairOpen, setFlairOpen] = useState(false);
  // Router doesn't scroll to hashes: the sidebar / header gear links to
  // /profile#settings, the plan to #commitment, rewards to #look. Re-runs on
  // each click (location.key changes). Instant, not smooth: a smooth scroll is
  // cancelled by the layout shifts while the profile's cards load.
  useEffect(() => {
    if (!profile || !location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    el?.scrollIntoView({ block: 'start' });
  }, [location.hash, location.key, profile?.id]);

  const cosmetics = useCosmetics();
  const [lichess, setLichess] = useState('');
  const [chesscom, setChesscom] = useState('');
  const [ratedOnly, setRatedOnly] = useState(false);
  const [timeControls, setTimeControls] = useState<TimeControlCategory[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [backfillRunning, setBackfillRunning] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState<BackfillProgress | null>(null);
  const [trainingPrefsError, setTrainingPrefsError] = useState<string | null>(null);
  // Optimistic copy of the training toggles: the switch flips instantly,
  // the write runs in the background, and a failure reverts the flip.
  const [trainingPrefs, setTrainingPrefs] = useState({
    showEngineEvals: false,
    revealBeforeSolve: false,
    soundsEnabled: true,
    leaderboardOptOut: false,
  });
  useEffect(() => {
    setTrainingPrefs({
      showEngineEvals: profile?.showEngineEvals ?? false,
      revealBeforeSolve: profile?.revealBeforeSolve ?? false,
      soundsEnabled: profile?.soundsEnabled ?? true,
      leaderboardOptOut: profile?.leaderboardOptOut ?? false,
    });
  }, [
    profile?.showEngineEvals,
    profile?.revealBeforeSolve,
    profile?.soundsEnabled,
    profile?.leaderboardOptOut,
  ]);

  const drillPrefs = useDrillFeedbackPrefs();

  const onToggleTrainingPref = (
    pref:
      | 'showEngineEvals'
      | 'revealBeforeSolve'
      | 'soundsEnabled'
      | 'leaderboardOptOut',
    value: boolean,
  ) => {
    if (!profile) return;
    setTrainingPrefsError(null);
    setTrainingPrefs((cur) => ({ ...cur, [pref]: value }));
    void authService
      .updateTrainingPrefs(profile.id, { [pref]: value })
      .then(() => refreshProfile())
      .catch((err) => {
        console.warn('[profile] persist training prefs failed', err);
        setTrainingPrefs((cur) => ({ ...cur, [pref]: !value }));
        setTrainingPrefsError(t('profile.prefSaveError'));
      });
  };

  const unparsedQuery = useQuery({
    queryKey: ['games', 'unparsedCount', user?.id],
    queryFn: () => supabaseService.countUnparsedGames(),
    enabled: !!user,
  });
  const unparsedCount = unparsedQuery.data ?? 0;

  const recentSessions = useRecentTrainingSessions(10);

  const onBackfill = async () => {
    setBackfillRunning(true);
    setBackfillProgress({ processed: 0, total: unparsedCount, failed: 0 });
    try {
      const final = await runGameMetadataBackfill({
        onProgress: (p) => setBackfillProgress(p),
      });
      setBackfillProgress(final);
      await queryClient.invalidateQueries({ queryKey: ['games'] });
    } finally {
      setBackfillRunning(false);
    }
  };

  const timeControlsKey = profile
    ? [...profile.preferredTimeControls].sort().join(',')
    : '';
  useEffect(() => {
    setLichess(profile?.lichessUsername ?? '');
    setChesscom(profile?.chesscomUsername ?? '');
    setRatedOnly(profile?.preferredRatedOnly ?? false);
    setTimeControls(profile?.preferredTimeControls ?? []);
  }, [
    profile?.id,
    profile?.lichessUsername,
    profile?.chesscomUsername,
    profile?.preferredRatedOnly,
    timeControlsKey,
  ]);

  const toggleTimeControl = (value: TimeControlCategory) => {
    setTimeControls((cur) =>
      cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value],
    );
  };

  const onSave = async () => {
    if (!profile) return;
    setSaving(true);
    try {
      await authService.updateProfile({
        ...profile,
        lichessUsername: lichess.trim() || null,
        chesscomUsername: chesscom.trim() || null,
        preferredRatedOnly: ratedOnly,
        preferredTimeControls: timeControls,
      });
      // Claim any anon games matching either username: best effort, the save already worked.
      const claim = (name: string, platform: 'lichess' | 'chess.com') =>
        authService.claimAnonymousData(name, platform).catch((e) => console.warn('[profile] claimAnonymousData failed', e));
      if (lichess.trim()) await claim(lichess.trim(), 'lichess');
      if (chesscom.trim()) await claim(chesscom.trim(), 'chess.com');
      await refreshProfile();
      setSavedAt(Date.now());
    } finally {
      setSaving(false);
    }
  };

  const onSignOut = async () => {
    // Clear the session, then hard-replace to the public landing page ('/'). A
    // SPA navigate would race the not-yet-cleared session and bounce through
    // /dashboard → /login; the timeout guards a hung sign-out request from
    // trapping the user on a protected screen.
    await Promise.race([
      authService.signOut().catch((e) => console.warn('[auth] signOut failed', e)),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
    window.location.replace('/');
  };

  const flair = flairById(profile?.flair);
  const ring = flair ? clsx('ring-2 ring-offset-2 ring-offset-surface', FLAIR_RING_CLASS[flair.tone]) : null;
  const hideExtraInfo = !trainingPrefs.revealBeforeSolve;
  const active = useActiveSection(!!profile);
  const pieceSetLabel = PIECE_SET_INFO[cosmetics.pieceSet]?.label ?? cosmetics.pieceSet;

  const navLink = (s: (typeof SECTIONS)[number], phone: boolean) => (
    <a
      key={s.id}
      href={`#${s.id}`}
      aria-current={active === s.id ? 'true' : undefined}
      className={clsx(
        'whitespace-nowrap font-mono text-xs uppercase tracking-tight text-text-primary transition-colors',
        phone
          ? clsx('border-2 px-2.5 py-1', active === s.id ? 'border-text-primary bg-gold-light/40' : 'border-text-primary/30 bg-surface')
          : clsx('block px-3 py-2', active === s.id ? 'bg-accent/15 shadow-[inset_3px_0_0_rgb(var(--accent))] font-bold' : 'hover:bg-accent/10'),
      )}
    >
      {t(s.label)}
    </a>
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <header className="flex items-center gap-4">
        <Link to="/journey?tab=armory" aria-label={t('profile.knight.customize')} className="shrink-0" data-testid="profile-avatar">
          <MyKnightBust className={clsx('h-14 w-14 shadow-card sm:h-16 sm:w-16', ring)} />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-3">
            <ChessTitle title={profile?.chessTitle} />
            <h1 className="heading-lg min-w-0 truncate">{profile?.displayName ?? t('profile.yourProfile')}</h1>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <AchievementsTrophyLink />
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <RankBadge variant="compact" />
            <button
              type="button"
              onClick={() => setFlairOpen(true)}
              aria-label={flair ? t('profile.flairChange', { title: flair.title }) : t('profile.chooseFlair')}
              data-testid="flair-open"
              className="transition-opacity hover:opacity-80"
            >
              {flair ? (
                <FlairBadge flair={profile?.flair} size="md" />
              ) : (
                <span className="inline-flex h-[26px] items-center border-2 border-dashed border-text-primary/40 px-2 font-mono text-xs uppercase text-text-primary">
                  {t('profile.chooseFlair')}
                </span>
              )}
            </button>
          </div>
          <p className="truncate text-sm text-text-primary">{user?.email}</p>
        </div>
      </header>
      {flairOpen && <FlairPickerModal onClose={() => setFlairOpen(false)} />}

      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[168px_minmax(0,1fr)] lg:items-start lg:gap-8">
        {/* Phones: one scrolling strip that stays on top. Laptops: a list on the left that stays in view. */}
        <nav
          aria-label={t('profile.sectionsNav')}
          className="sticky top-0 z-20 -mx-4 flex gap-1.5 overflow-x-auto bg-bg px-4 py-2 [scrollbar-width:none] lg:hidden"
          data-testid="profile-sections"
        >
          {SECTIONS.map((s) => navLink(s, true))}
        </nav>
        <nav aria-label={t('profile.sectionsNav')} className="sticky top-6 hidden border-2 border-text-primary bg-surface shadow-card lg:block" data-testid="profile-sections-side">
          {SECTIONS.map((s) => navLink(s, false))}
        </nav>

        <div className="flex min-w-0 flex-col gap-8">
          <BaronSetting />

          <SettingsSection id="settings" title={t('profile.section.accounts')} bare>
            <div className="flex flex-col gap-1.5">
              <h3 className="label">{t('profile.linkedAccounts')}</h3>
              <div className="panel panel-rows">
                <SettingRow
                  label={t('profile.lichessUsername')}
                  htmlFor="profile-lichess-username"
                  stackOnPhone
                  control={
                    <input
                      id="profile-lichess-username"
                      className="input h-9 w-full sm:w-56"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={t('profile.examplePlaceholder', { name: 'drnykterstein' })}
                      value={lichess}
                      onChange={(e) => setLichess(e.target.value)}
                    />
                  }
                />
                <SettingRow
                  label={t('profile.chesscomUsername')}
                  htmlFor="profile-chesscom-username"
                  stackOnPhone
                  control={
                    <input
                      id="profile-chesscom-username"
                      className="input h-9 w-full sm:w-56"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={t('profile.examplePlaceholder', { name: 'hikaru' })}
                      value={chesscom}
                      onChange={(e) => setChesscom(e.target.value)}
                    />
                  }
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <h3 className="label">{t('profile.syncPrefs')}</h3>
              <div className="panel panel-rows">
                <SettingRow
                  label={<label htmlFor="profile-rated-only">{t('gameType.ratedOnly')}</label>}
                  control={<Switch id="profile-rated-only" checked={ratedOnly} onChange={setRatedOnly} label={t('gameType.ratedOnly')} />}
                />
                <SettingRow
                  label={<span id="profile-time-controls-label">{t('gameType.timeControls')}</span>}
                  value={timeControls.length === 0 ? t('profile.timeControlsAll') : null}
                  stackOnPhone
                  control={
                    <div className="flex gap-1" role="group" aria-labelledby="profile-time-controls-label">
                      {TIME_CONTROL_OPTIONS.map((opt) => {
                        const on = timeControls.includes(opt.value);
                        return (
                          <label
                            key={opt.value}
                            className={clsx(
                              'relative flex h-9 cursor-pointer select-none items-center border-2 px-2 font-mono text-xs uppercase tracking-tight text-text-primary transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent',
                              on ? 'border-text-primary bg-gold-light/50 font-bold' : 'border-text-primary/30 bg-surface hover:border-text-primary',
                            )}
                          >
                            <input type="checkbox" className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0" checked={on} onChange={() => toggleTimeControl(opt.value)} />
                            {t(opt.labelKey)}
                          </label>
                        );
                      })}
                    </div>
                  }
                />
                <div className="flex items-center justify-end gap-3 px-4 py-3">
                  {savedAt && Date.now() - savedAt < 4000 && <span className="text-sm text-correct">{t('profile.savedDot')}</span>}
                  <button className="btn-primary h-10" onClick={onSave} disabled={saving}>
                    {saving ? t('common.saving') : t('common.save')}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <h3 className="label">{t('accounts.title')}</h3>
              <div className="panel">
                <SignInMethods />
              </div>
            </div>
          </SettingsSection>

          <SettingsSection id="commitment" title={t('profile.dailyCommitment')} bare>
            <CommitmentPicker />
          </SettingsSection>

          <SettingsSection id="training" title={t('profile.section.training')} bare>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SettingToggleCard
                previewFromSm
                testId="pref-hide-info"
                title={t('profile.pref.hideInfo.title')}
                checked={hideExtraInfo}
                onChange={(checked) => onToggleTrainingPref('revealBeforeSolve', !checked)}
                preview={<HideInfoPreview hidden={hideExtraInfo} />}
                description={t('profile.pref.hideInfo.desc')}
              />
              <SettingToggleCard
                previewFromSm
                testId="pref-raw-evals"
                title={t('profile.pref.rawEvals.title')}
                checked={trainingPrefs.showEngineEvals}
                onChange={(checked) => onToggleTrainingPref('showEngineEvals', checked)}
                preview={<RawEvalPreview on={trainingPrefs.showEngineEvals} />}
                description={t('profile.pref.rawEvals.desc')}
              />
              <SettingToggleCard
                previewFromSm
                testId="pref-autoplay"
                title={t('profile.pref.autoplay.title')}
                checked={drillPrefs.autoplay}
                onChange={(checked) => drillPrefs.setAutoplay(checked)}
                preview={<AutoplayPreview on={drillPrefs.autoplay} />}
                description={t('profile.pref.autoplay.desc')}
              />
              <SettingToggleCard
                previewFromSm
                testId="pref-sounds"
                title={t('profile.pref.sounds.title')}
                checked={trainingPrefs.soundsEnabled}
                onChange={(checked) => onToggleTrainingPref('soundsEnabled', checked)}
                preview={<SoundsPreview on={trainingPrefs.soundsEnabled} />}
                description={t('profile.pref.sounds.desc')}
              />
            </div>
            {(trainingPrefsError ?? drillPrefs.error) && (
              <p className="text-incorrect text-sm">{trainingPrefsError ?? drillPrefs.error}</p>
            )}
          </SettingsSection>

          <SettingsSection id="look" title={t('profile.section.look')} testId="look-section">
            <Link to="/journey?tab=armory" className="panel-row" data-testid="look-knight-armory">
              <MyKnightBust className="h-10 w-10" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{t('profile.knight.title')}</span>
                <span className="block truncate text-sm">{t('profile.knight.customize')}</span>
              </span>
              <ChevronIcon className="h-4 w-4 shrink-0" />
            </Link>
            <button type="button" className="panel-row" onClick={() => setFlairOpen(true)} data-testid="look-flair">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{t('profile.look.flair')}</span>
                <span className="block truncate text-sm">{flair ? flair.title : t('profile.look.flairNone')}</span>
              </span>
              <ChevronIcon className="h-4 w-4 shrink-0" />
            </button>
            <DisclosureRow
              testId="look-theme"
              label={t('profile.look.theme')}
              value={BOARD_THEME_LABEL[cosmetics.theme]}
              preview={
                <span className="block w-16">
                  <MiniSwatch palette={THEME_SWATCHES[cosmetics.theme]} />
                </span>
              }
            >
              <div className="flex flex-col gap-2">
                <ThemePicker
                  value={cosmetics.theme}
                  onChange={cosmetics.pickTheme}
                  locked={(theme) => (theme === cosmetics.theme ? null : cosmetics.lockHint({ kind: 'theme', id: theme }))}
                />
                <p className="text-text-primary text-xs">{t('profile.look.themeNote')}</p>
              </div>
            </DisclosureRow>
            <DisclosureRow
              testId="look-pieces"
              label={t('profile.look.pieces')}
              value={pieceSetLabel}
              preview={<PieceSetStrip set={cosmetics.pieceSet} className="w-16" />}
            >
              <PieceSetPicker
                value={cosmetics.pieceSet}
                onChange={cosmetics.pickPieceSet}
                locked={(set) => (set === cosmetics.pieceSet ? null : cosmetics.lockHint({ kind: 'pieceSet', id: set }))}
              />
            </DisclosureRow>
            <DisclosureRow
              testId="look-board"
              label={t('profile.look.board')}
              value={cosmetics.boardSkin ? BOARD_SKIN_LABEL[cosmetics.boardSkin] : t('profile.look.boardTheme')}
              preview={<BoardSkinStrip skin={cosmetics.boardSkin} className="w-16" />}
            >
              <BoardSkinPicker
                value={cosmetics.boardSkin}
                onChange={cosmetics.pickBoardSkin}
                locked={(skin) => (skin === cosmetics.boardSkin ? null : cosmetics.lockHint({ kind: 'board', id: skin }))}
              />
            </DisclosureRow>
            {cosmetics.error && <p className="px-4 py-3 text-incorrect text-sm">{cosmetics.error}</p>}
          </SettingsSection>

          <LanguageSetting />

          <EmailRemindersSetting />

          <SettingsSection id="community" title={t('profile.section.community')}>
            <SettingRow
              label={<label htmlFor="pref-leaderboards-switch">{t('profile.pref.leaderboards.title')}</label>}
              value={t('profile.pref.leaderboards.short')}
              testId="pref-leaderboards"
              control={
                <Switch
                  id="pref-leaderboards-switch"
                  checked={!trainingPrefs.leaderboardOptOut}
                  onChange={(checked) => onToggleTrainingPref('leaderboardOptOut', !checked)}
                  label={t('profile.pref.leaderboards.title')}
                />
              }
            />
            <EventsStateSetting />
          </SettingsSection>

          <SettingsSection id="account" title={t('profile.section.account')}>
            {recentSessions.data && recentSessions.data.length > 0 && (
              <DisclosureRow
                testId="recent-sessions"
                label={t('profile.recentSessions')}
                value={t('profile.recentSessionsCount', { count: recentSessions.data.length })}
              >
                <ul className="flex flex-col divide-y divide-text-primary/15">
                  {recentSessions.data.map((s) => {
                    const ended = s.endedAt ?? s.startedAt;
                    const duration = Math.max(0, Math.round((ended.getTime() - s.startedAt.getTime()) / 1000));
                    const recall = s.blundersAttempted > 0 ? Math.round((s.blundersCorrect / s.blundersAttempted) * 100) : 0;
                    return (
                      <li key={s.id} className="flex items-center justify-between py-2 text-sm">
                        <span className="text-text-primary tabular-nums">{s.startedAt.toLocaleDateString()}</span>
                        <span className="font-mono text-text-primary tabular-nums">
                          {s.blundersCorrect}/{s.blundersAttempted} · {recall}% · {Math.round(duration / 60)}m
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </DisclosureRow>
            )}
            {(unparsedCount > 0 || backfillProgress) && (
              <SettingRow
                label={t('profile.backfill.title')}
                value={
                  backfillProgress
                    ? `${t('profile.backfill.processed', { processed: backfillProgress.processed, total: backfillProgress.total })}${
                        backfillProgress.failed > 0 ? ` · ${t('profile.backfill.failed', { count: backfillProgress.failed })}` : ''
                      }`
                    : null
                }
                control={
                  <button className="btn-outline h-9 px-3 text-xs" disabled={backfillRunning || unparsedCount === 0} onClick={() => void onBackfill()}>
                    {backfillRunning
                      ? t('profile.backfill.running')
                      : unparsedCount === 0
                        ? t('profile.backfill.upToDate')
                        : t('profile.backfill.action', { count: unparsedCount })}
                  </button>
                }
              />
            )}
            <SettingRow
              label={t('profile.signOut')}
              value={t('profile.signOutHelp')}
              control={
                <button className="btn-outline h-9 px-3 text-xs" onClick={onSignOut}>
                  {t('profile.signOut')}
                </button>
              }
            />
            <DeleteAccountSetting />
          </SettingsSection>
        </div>
      </div>
    </div>
  );
}
