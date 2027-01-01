# PatternChess for iOS

A native SwiftUI client of the same backend as the web app: every data call is
`POST /api/rpc/<name>` (functions/_shared/rpc), signed in with a better-auth
session token sent as `Authorization: Bearer`. Layouts borrow Chessigma's flows
(bottom tabs, tool-card grids, a full-width board with a message card under
it, chapter tabs, account and paywall sheets) in the PatternChess look.

## Build and run (Simulator)

```bash
brew install xcodegen
scripts/ios/fetch-nnue.sh                 # Stockfish networks (~75 MB, gitignored)
python3.12 scripts/maia/to_coreml.py     # Maia nets for the bots as Core ML (from public/maia/*.onnx; gitignored)
xcodegen generate --spec ios/project.yml --project ios
xcodebuild -project ios/PatternChess.xcodeproj -scheme PatternChess \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' -derivedDataPath ios/build \
  CODE_SIGNING_ALLOWED=NO build
```

Or open `ios/PatternChess.xcodeproj` in Xcode. Debug builds talk to
`http://localhost:8788` (`scripts/dev-api.sh`); override with the launch
environment variable `PC_API_BASE_URL`. Release builds use
`https://patternchess.com`.

Debug builds show a **Local test sign-in** form (email/password, needs
`AUTH_TEST_MODE=1` on the backend), and sign in automatically when launched
with `PC_DEV_EMAIL` + `PC_DEV_PASSWORD`:

```bash
xcrun simctl install booted ios/build/Build/Products/Debug-iphonesimulator/PatternChess.app
SIMCTL_CHILD_PC_API_BASE_URL=http://localhost:8788 \
SIMCTL_CHILD_PC_DEV_EMAIL=you@example.test SIMCTL_CHILD_PC_DEV_PASSWORD=… \
xcrun simctl launch booted com.patternchess.app
```

Debug-only launch hooks for screenshots and UI tests (also as `TEST_RUNNER_…`):
`PC_RESET_SESSION=1` forgets the saved session (start signed out),
`PC_DEBUG_THEME=<theme id>` shows a theme without writing the profile,
`PC_DEBUG_TAB=<today|train|play|insights|games>` opens a tab and
`PC_DEBUG_SHEET=account|drill|signin|paywall|endgames|openings|gallery` opens a screen (`DebugLaunch` in
`App/PatternChessApp.swift`; Release builds ignore them). `PC_DEBUG_SHEET=drillfixture` opens the
drill on seeded positions with no account, and `PC_DEBUG_DRILL=miss|reveal|answer|solved|opening|openingmiss|walk|end`
plays the moves to that state for screenshots (`PC_DEBUG_WALK_STEP=1…4` with `walk`; `PC_DEBUG_SIZE=375x581` for an iPhone SE's room; `Features/Drill/DrillFixture.swift`).
`PC_DEBUG_FIXTURE=today|today-done|today-change|reward|rewards` shows Today
(plan in progress, done, Change my plan open) or the reward
popup on made-up numbers with no backend (`Features/Today/TodayFixtures.swift`).
`PC_DEBUG_ROW=tactics|openings|endgames|winning|time|progress|tournaments|recommended`
opens that row and scrolls to it. `TodayUITests` drives Change my plan and the rows
against a local backend (`TEST_RUNNER_PC_API_BASE_URL`, `_PC_DEV_EMAIL`, `_PC_DEV_PASSWORD`):

```sh
SIMCTL_CHILD_PC_DEBUG_FIXTURE=today-done xcrun simctl launch booted com.patternchess.app
```

`PC_ENDGAMES_FIXTURE=1` shows the Endgames screen on seeded scenarios with no backend
(`Features/Endgames/EndgamesFixture.swift`; `PC_RESET_ENDGAMES_INTRO=1` brings back the
first play-out's bubble); `EndgamesFixtureUITests` drives it and saves screenshots to `PC_SHOT_DIR`.
`EndgamesLiveUITests` walks the list and a plan run against a local backend (skipped without `PC_DEV_EMAIL`).

`PC_DEBUG_PLAY=story|city|<bot id>` (with `PC_DEBUG_TAB=play`) opens a pathway or an
opponent's intro, `PC_DEBUG_WON=<bot id>` shows the map as you come back from that first
win, and `PC_DEBUG_BOT_GIFT=1` has White walk into fool's mate when you play Black.

## Today and the plan

Today is the web's "Rows" dashboard: the goal line, fresh blunders, today's
workout (`TodayPlanCard`: goals in the player's order, one button for the next,
Play never locked), "Your game" in rows (`YourGame`, fed once by the pure
`GameFacts.from` in `Core/GameStats.swift`), `Recommended` once the workout is
done, then `Explore` with tournaments in place (`EventsList`). A finished plan
folds to `PlanDoneSummary` and stays done for the day (`PlanDoneLatch`) until
Change my plan saves. `ChangePlanPanel` takes the screen's place; its rules are
`Core/PlanEdit.swift` and it writes `daily_plan`. Free limits are the same for
everyone (`DailyLimit.free`: 20 blunders, 5 openings, 2 endgames).
`PlanHandoff.after` decides what the end of a session offers. Insights keeps the
rating chart, results, openings and leaderboard; the rest lives in "Your game".
New rewards pop up once
(`RewardRevealView`, seen-set `pc:rewards-seen:<uid>`, first launch only seeds)
with "Use it now" and "Later", never navigating away.

## Endgames

`Features/Endgames/EndgamesView.swift` always opens on the list, never in a game; from
the plan it says "Choose an ending", and the pick starts as many play-outs as the step
still needs. Every endgame belongs to one theme (`Core/EndgameThemes.swift`): its lesson,
the practice positions, your own games, your record (`Core/EndgameRecord.swift`, from
`games.endgame`, stamped at import and by `Sync/EndgameRecordBackfill.swift`).
`practiceEndgames.json` and `endgame-lessons/` are bundled from the web's
`src/generated` (project.yml). A practice position is an `EndgameScenarioRow` with
`practice` set and climbs the same ladder. Level endings play by
`Adjudication.practiceHoldRules`. `EndgameOpponent` offers Stockfish and every Play bot.

## Drills and openings

`DrillSession` mirrors trainingStore: three tries, the answer to play, and a position
missed on its first try comes back until it's solved (`withReturn`; after ten others in
a long session). Returns never touch the score, the counts or the ladder, and a daily
limit never blocks them. `DrillLine` stops once the position is won. The panel
(`DrillPanel`) never scrolls: it picks the roomiest of three densities that fits under
the board. The game move stays hidden unless `reveal_before_solve` is on; the panel says
whose game it is instead. Mastery boxes are per position, so openings have none.
A tap on a finished board is Next.

`router.openOpenings(key?)` opens "Your openings" (`Features/Openings/`, rules in
`Core/OpeningReport|Table|Picks|Focus`), also from Choose a focus. It reads
`openings.list`; the scan that fills it runs on the web. "Leave out of my plan" writes
`profiles.opening_focus`. `DrillFocus.opening` drills one opening; after a session
"Keep going" stays on it and "Choose another opening" lists the rest.
Debug: `PC_DEBUG_SHEET=openings` with `PC_DEBUG_OPENING="French Defense|b"`.

## Onboarding

One flow in `Features/Onboarding/`, with a step bar on top, for guests and for
signed-in players with no games yet (`SignedInRoot.needsOnboarding`). It mirrors
the web's /start (2026-12-16): one question per screen, asked while the games load.

1. **Welcome** (`WelcomeView`): a board that plays a blunder and then the move
   that was missed. Get started, I have an account, Just play a bot. On a phone
   that has signed in before (`ReturningPlayer`) it says "Welcome back", Sign in first.
2. **Username** (`UsernameStep`, `PlayerLookup`): Chess.com or Lichess, looked up
   live into a player card. Only a 404 says there's no such player; a timeout or
   rate limit says we couldn't check. The lookup also brings each time control's
   rating and game count (`PlayerLookup.timeControls`). One answer is kept per name
   (`PlayerLookup.find`). A signed-in player is asked "Where do you play?", or goes
   straight to the time controls when the account has a username (Lichess sign-in).
   Accounts get the same questions until `AccountQuestions.done`.
3. **Time controls** (`TimeControlStep`): one or more, with the player's ratings,
   the most played one picked (`OnboardingPicks`; Chess.com's rapid tile imports
   its classical-length games too). Continuing starts the import: a signed-out
   player becomes a better-auth **anonymous guest** (`AuthStore.startGuest`,
   `POST /api/auth/sign-in/anonymous`; 10 an hour per IP), and the profile gets
   the username plus rated games in those time controls (`ImportDefaults.onboardingPatch`).
4. **Target rating** (`TargetStep`): a slider from now to +700 in the most played
   pick, over a rating curve with "About the top N% of Lichess blitz players"
   when Lichess gives a percentile (`RatingTargetMath`), or our own estimate for
   Chess.com. Skipped with no rating there.
5. **Minutes a day** (`MinutesStep`): 5 / 10 / 15 / 20 = Consistent / Improver /
   Serious / Prodigy.
6. **Focus** (`FocusStep`): up to 3 areas. "See my plan" saves the plan numbers and
   `onboarding_answers` (`{ v: 1, target, focus }`) through `profile.update`.
7. **Plan** (`PlanStep`): "Your plan to 1870", the steps in focus order
   (`PlanBuild.rows`), then one thing at the bottom: "Finding your first
   position" (`PlanBuild.percent`), replaced by **Start training** once one is in
   (after 25 s without progress it names the slow part, offers Retry and lets the
   player go on). It marks the first drill's walkthrough (`UserDefaults`
   `pc:drill-walkthrough` = `pending`) and opens the first position; with none in
   yet, the scan screen (`ScanStep`, `FirstScan`, `FirstScanFlow(autoStart:)`)
   opens it as soon as there is one (`Core/FirstPosition.swift`). With nothing to
   train it offers "Check all my games" (casual games, every time control); a
   failed import has its own screen.

The import under the questions is the same pipeline as before (`SyncCoordinator`:
the newest 20 games are analyzed while the rest of 100 download; lost games first;
up to 4 analysis rounds). The answers in progress live in `OnboardingStore`
(UserDefaults `pc:onboarding`), so a relaunch stays on the same question.

Guests then train in `DrillView(guest:)`: showcase order with the easy-find bonus, new
positions join the session every 4 s (`DrillSession.mergeQueue`), five boxes fill
up, and **Not you?** (`AuthStore.endGuest`) deletes the guest. After
`DailyLimit.guestFreePositions` (5) comes `GuestSignupWall`: "Save your plan",
"You're 5 blunders into your plan to 1870 blitz. 12 more blunders are waiting in
your games.", then Apple / Google / Lichess or **Use email**, with no way past it.
Once the email link is sent the wall shows only "Check your inbox" (with "I've
confirmed it", which logs in). Any sign-in there carries the guest session — Apple
and email send its bearer, Google and Lichess trade it for a one-time code first
(`POST /api/auth/mobile/guest` → `mobile/start?guest=`) — so the server moves the
guest's games, positions and answers onto the account
(functions/_shared/guestMerge.ts) and the app goes straight back into training
with "Saved. 5 of 10 blunders done today." (`ResumedToast`).

Events: `onboarding_step_viewed`, `onboarding_answered` (`flow: ios`),
`guest_started`, `guest_first_position_ready`, `guest_results_shown`,
`guest_results_started`, `signup_wall_shown`, `signup_wall_clicked`.

**Just play a bot** opens the old signed-out tab shell (`App/GuestRoot.swift`):
the first two villains run on the phone through Maia and nothing is recorded;
Today, Train, Insights and Games show `AccountWallView`, whose "Find my
blunders" goes back to the username screen. No RPC fires there
(`AppModel(signedOut:)`, and `RPCClient.call` refuses non-public RPCs without a token).

**Loading the account** (`Core/AccountLoad.swift`): a failed read is tried again
after 1.2 s and 3 s (8 s each), then "We couldn't load your account" with Try
again and Sign out; it also retries when the connection comes back. A session
whose account is gone signs out.

## Courses

`Features/Courses/` (cover: list → course → day), `Core/Learn/` and
`Core/Courses.swift`, from the web's /courses. `LessonDrill` is
`learnDrillStore`'s lesson mode: notes never stop play, two hints (piece, then
move), the third miss shows the move, other good moves count. Nothing scrolls
but the notes under the board. `LessonPlayerView(model:)` + `LessonActionBar`
also run lessons with no video (`video: nil`) and other notes (`ownNotes: true`).

- **Video** (`YouTubePlayerView`): the YouTube embed takes the board's place; the
  timeline is marked with the lesson's moments.
- **Place**: saved with `courses.savePlace` (debounced, flushed on leaving) and
  opened again from `courses.progress.places`.
- **Plan**: finishing a lesson never adds the course; the done card asks once
  (`CoursePlanAsk`), and the course screen has the switch (`courses.setFocus`).
- `CoursesUITests` plays day 1 to the end (an account that has games, day 1 not
  done), and checks hints, misses, chapters and the video.

## Email sign-in

`SignInView` ends with an email + password form (2026-12-03, the web's
`EmailAuthForm`). A new address is confirmed from the email, which opens in the
browser; the app then shows "Check your inbox" and the player logs in here
(`AuthStore.emailAwaitingConfirmation`). "Forgot password?" emails a link to the
web's /reset-password. A guest's sign-up carries its session, so the server
parks the guest under the address and the confirmed account takes it over
(functions/_shared/authEmail.ts). Local test mode signs in at once.

New accounts import rated blitz, rapid and classical games; a slim first import
takes bullet and casual games too (`Sync/ImportDefaults.swift`, the web's
src/lib/importDefaults.ts).

## Analytics

PostHog, the web's project, through `Core/Analytics.swift` only: Release builds
carry the project token (`PC_POSTHOG_KEY` in project.yml → Info.plist), Debug
builds send nothing unless launched with `PC_POSTHOG_KEY`, and UI tests set
`PC_UI_TEST=1`. Every event has `platform: "ios"`; names match the web
(`guest_started`, `guest_first_position_ready`, `signup_wall_shown`,
`signup_wall_clicked`, `guest_linked`, `user_signed_up`, `drill_completed`,
`training_session_completed`), so one funnel splits by platform. Real accounts
are identified by their user id (never guests); no replay, no usernames or emails.

## Tests

- `PatternChessTests` (XCTest): the Swift ports of the SR ladder, daily plan,
  quotas, streaks and winning chances (`CoreLogicTests`, cases copied from the
  TS tests), on-device Stockfish (`EngineTests`), and a StoreKitTest purchase
  that goes to `/api/iap/apple/verify` (`SupporterPurchaseTests`; skipped
  without a development team, see below).
- `PatternChessUITests`: `WalkthroughUITests` signs in against a local
  backend, solves and misses a drill, and visits every tab, saving a
  screenshot per screen; `GuestModeUITests` starts signed out, plays a bot
  move, hits the Today wall and signs in from the Insights wall (landing on
  Insights); `GuestOnboardingUITests` types a Lichess name
  (`PC_LICHESS_USER`, e.g. `maia1`), trains 5 positions as a guest, signs up
  from the wall, picks a daily plan and lands on Today; `OnboardingUITests` does the
  same for a fresh account (`PC_NEW_EMAIL`, `PC_NEW_PASSWORD`, `PC_CHESSCOM_USER`; without the last, the account's own username); `AccountScreenUITests` checks the account sheet's top bar and
  daily-plan presets:

```bash
TEST_RUNNER_PC_API_BASE_URL=http://localhost:8788 \
TEST_RUNNER_PC_DEV_EMAIL=… TEST_RUNNER_PC_DEV_PASSWORD=… \
TEST_RUNNER_PC_SHOT_DIR=/tmp/pc-shots \
xcodebuild test -project ios/PatternChess.xcodeproj -scheme PatternChess \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' -derivedDataPath ios/build \
  CODE_SIGNING_ALLOWED=NO -only-testing:PatternChessUITests
```

## Layout

### The knight's journey (gold, map, armory, estates, ranks)

The rules and pixel art are the web's own code: `journey/entry.ts` bundles `src/lib/{journey,equipment,gold,ranks,armoryArt,knightFace}.ts`
into `PatternChess/Resources/journey.js` (run `scripts/build-journey.sh` after changing any of them and commit the result), which
`Core/Journey/JourneyEngine.swift` runs in JavaScriptCore. `Core/Journey/GoldStore.swift` holds the balance, the map and the session's
payouts. Everything is hidden while the server answers `unknown_rpc` to `gold.state`; each launch and return to the app asks again, so a
server that ships the journey turns it on with no new build. Buying themes and piece sets with
gold (`BuyLookDialog`) and the newer face options work the same way, on `cosmetics.owned` (`GoldStore.shopOn`); `Avatar.allOptions` must match
the web's `AVATAR_OPTIONS` (`JourneyTests`). Screens: `Features/Journey/`. `PC_DEBUG_SHEET=journey` opens it
(`PC_DEBUG_JOURNEY=armory|estates`). Tests: `JourneyTests`, `JourneyLiveUITests` (local backend).

| Folder | What |
|---|---|
| `App/` | entry, `AppModel` (profile, supporter, today's counts → plan), `AppRouter`, tab shell |
| `API/` | `RPCClient`, typed `API.*` wrappers, row models (snake_case keys), `todayCounts` |
| `Auth/` | `AuthStore` (Keychain token, email test sign-in, Google/Lichess web sign-in, Sign in with Apple), sign-in screen |
| `Core/` | pure ports of src/lib + src/models logic (SR ladder, plan, quotas, streak, labels, winning chances) |
| `Chess/` | `ChessBoardView`, `ChessLogic` (ChessKit helpers), `DrillLine` (computeDrillLine) |
| `Engine/` | `StockfishEngine` (chesskit-engine), `GameAnalyzer` (first-pass sync analysis) |
| `Sync/` | chess.com / Lichess fetch, game import, opening classifier |
| `Features/` | Today, Train, Drill, Insights, Games, Account, Onboarding, Supporter |
| `Design/` | palette, type, icons, cards, buttons, controls (rules in `BRAND.md`) |

## Sign-in

- **Email/password**: `POST /api/auth/sign-in/email`;
  the token comes back in `set-auth-token`.
- **Google / Lichess**: `ASWebAuthenticationSession` (ephemeral) opens
  `/api/auth/mobile/start?provider=…&challenge=<S256>`; the backend runs
  better-auth's normal OAuth, then redirects to `patternchess://auth?code=…`;
  the app exchanges the code + PKCE verifier at `/api/auth/mobile/exchange`
  (functions/api/auth/mobile/[action].ts). No new OAuth client ids.
- **Apple**: native `SignInWithAppleButton` → `POST /api/auth/sign-in/social
  { provider: 'apple', idToken }`. Needs `APPLE_APP_BUNDLE_ID` on the backend
  and the Sign in with Apple capability (App Store rule 4.8).

## Supporter (In-App Purchase)

StoreKit 2 products `patternchess_supporter_annual` and
`patternchess_supporter_monthly_12` (same names as the Stripe lookup keys).
`Supporter.storekit` lets the Simulator buy them; StoreKit only serves it to a
**development-signed** build (set `DEVELOPMENT_TEAM`). Every purchase carries
`appAccountToken` = the user id, and the signed transaction goes to
`POST /api/iap/apple/verify`, which checks Apple's certificate chain and writes
`apple_subscriptions` (migration 0010). App Store Server Notifications V2 go to
`/api/iap/apple/notifications`. Perks everywhere = Stripe OR referral grant OR
App Store subscription. `APPLE_IAP_ALLOW_XCODE=1` (local `.dev.vars` only)
accepts Xcode's local test signatures.

## Play

`PlayHubView` has two doors: **Checkham City** (`BotLadderView`, a comic page) and
**The Lord of the Board** (`StoryMapView`, one painted journey). Both share
`Pathway.swift`: the route line, "You are here", and `PathwayScroller`, which opens the
page where you are (`PathwayArrival` in `Core/PlayWorlds.swift`) and, after a first win
(`AppRouter.justWon`), moves on to the place that win opened.

- **Art:** `node ios/scripts/export-play-art.mjs` draws the landmarks, clues, signal and
  board skins from the web's own sources (`CityArt.tsx`, `public/boards`) into the asset
  catalog; run it again when those change. The skylines are drawn in `CityArt.swift`.
- **Story music** (`Core/StoryMusic.swift`): `src/bots/storyMusic.json` and the two tracks
  in `public/audio/story` are bundled through `project.yml`, so a new track needs a line
  there. It follows Play sounds, the silent switch, the music button and other audio.
- **Board skins** (`Design/BoardSkins.swift`): `profiles.board_skin`, drawn by
  `ChessBoardView` on every board through `LookModel`.

## Profile (Account sheet)

The account sheet mirrors the web's /profile: a header with your pixel avatar
(`Core/Avatar.swift`, a pixel-exact port of `src/lib/avatar.ts`, checked
against `PatternChessTests/avatar-fixtures.json` from
`node --experimental-strip-types scripts/ios/gen-avatar-fixtures.ts`), flair
(`Core/Rewards.swift` `Flair`), rank and the achievements trophy, then
Accounts, Daily plan, Training, Look, Email, Supporter and Community
(`Features/Account/*Section.swift`). Achievements (`Core/Achievements.swift`)
read the same metrics as `useAchievements` through `AchievementsModel`; a
metric that failed to load leaves its achievements unearned, and newly earned
ones are celebrated once on Today or Account and recorded for rarity.
Cosmetic unlocks follow `src/lib/rewards.ts` (path rungs, achievements and
The Lord of the Board story rewards from `bots.progress`; supporters have all
but story items). Linking a sign-in method stays on the web.

## Not on iOS yet

The path page, share images, translations, push
notifications, the Learn library (and its achievements), motif tagging for
iOS-analyzed games (the web's background deepening fills it), and the
opening-deviation scan.

## Look and feel

The rules are in **[BRAND.md](BRAND.md)**: read it before adding a screen. Icons come from
`node scripts/ios/make-icons.mjs`, named in `Design/PCIcon.swift`.

`Design/Theme.swift` (tokens, cards, buttons), `Design/Themes.swift` (the
web's 10 themes and 12 piece sets, applied from the profile through
`LookModel`; light or dark is set on the window by `WindowStyleSetter` in
`RootView`, never `.preferredColorScheme`, which left an open sheet dark after
switching back to Default; brand gold stays constant only for the mark,
loader and confetti, UI highlights use the theme's `accent`/`accentLight`), `Design/Components.swift` (`PCTopBar` in place of the system
nav bar, `PCLoader`, `PCEmptyState`, `BurstView`, `ConfettiView`, `CountUp`,
`.shake`, `Halftone`, `SpeechBubble`) and `Design/Sounds.swift` (the web's
synthesized sounds). The app icon comes from `node scripts/ios/make-app-icon.mjs`
(light, dark and tinted), which also writes `LaunchMark` for the launch
screen; `SplashView` carries on from exactly that picture. iOS caches launch
screens, so delete the app to see a change.

## Store listing

`store/listing.md` is the App Store Connect text (listing, subscriptions, privacy
answers, review notes). `store/testflight.md` has the TestFlight text and every
step to a build, in order.

`store/screenshots/` comes from `node scripts/ios/make-store-shots.mjs <PC_SHOT_DIR>`
after running `WalkthroughUITests` and `GuestOnboardingUITests` on an iPhone Pro
Max simulator (`PC_RESULTS_WAIT=100` lets the results screen count more games
first). Never use the Games list in a store image: it shows real opponents' usernames.

`store/review/subscription.jpg` is the paywall for the subscription review: open
it with `PC_DEBUG_SHEET=paywall PC_DEBUG_PRICES=1` as a free account. The Simulator
has no App Store prices without a team, so that variable (Debug builds only) fills
in the two US prices from `listing.md`.

## Before TestFlight

1. Apple Developer team: set `DEVELOPMENT_TEAM` in `project.yml`, enable
   Sign in with Apple, register the `patternchess://` URL scheme.
2. App Store Connect: the two subscriptions in one group, prices, and App
   Store Server Notifications V2 → `https://patternchess.com/api/iap/apple/notifications`.
3. Backend (Pages production env, then redeploy): `APPLE_APP_BUNDLE_ID` turns on
   Sign in with Apple; `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` (the
   Sign in with Apple key's .p8 contents) let account deletion revoke it. Never set
   `APPLE_IAP_ALLOW_XCODE` in production.
4. Licences: the app is GPL-3.0, like the Stockfish and Maia code inside it
   (`LICENSING.md`). It bundles the licence text (`../LICENSE`) and links to the
   source, so push and tag the commit behind every build you give out.
5. Account deletion (App Store rule 5.1.1(v)) is in the Account sheet:
   `POST /api/account/delete` cancels a billing Stripe subscription first,
   deletes the user (every table cascades) and ends the sessions. An account
   linked to Apple confirms with Apple first, and the server revokes that
   authorization (functions/_shared/appleRevoke.ts). Try it on a real phone.
6. Privacy: App Store Connect's privacy answers must match
   `PrivacyInfo.xcprivacy` and /privacy.
7. Size: SVGs in the asset catalog need a small natural size (64pt). Xcode also
   bakes each one to a bitmap at that size, and 933pt piece SVGs once added 55 MB.
   The app is ~107 MB, 71 MB of it the big Stockfish network. If that
   matters, ship only the small network for on-device analysis (depth 12 is
   fine with it) and check the accept rule's results against the web.
