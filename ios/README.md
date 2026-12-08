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
`PC_DEBUG_SHEET=account|drill|signin` opens a screen (`DebugLaunch` in
`App/PatternChessApp.swift`; Release builds ignore them).

## Guest onboarding

Signed out, the app opens on the username screen (`Features/Guest/GuestStartView.swift`,
the web landing's "Train my blunders"): pick Chess.com or Lichess, type a name
(looked up live, with "Found on Lichess" when it's on the other site), and
**Train my blunders** signs in as a better-auth **anonymous guest**
(`AuthStore.startGuest`, `POST /api/auth/sign-in/anonymous`; 10 an hour per IP).
`SignedInRoot` then shows `App/GuestTrainingRoot.swift`:

- the username goes on the guest's profile (rated only), and the first import
  runs on the phone, pipelined like the web (`SyncCoordinator`: the newest 20
  games are analyzed while the rest of 100 download; the server hands back
  lost games first; up to 4 analysis rounds);
- `FirstImportScreen` (scan board + one progress line) until the first position
  is worth showing (`Core/FirstPosition.swift`: 3 games analyzed, a 30% swing,
  20 s after the first position, or the import done);
- `DrillView(guest:)`: showcase order with the easy-find bonus, new positions join
  the session every 4 s (`DrillSession.mergeQueue`), a top bar with "N/5",
  **Save progress** and **Not you?** (`AuthStore.endGuest` deletes the guest);
- after `DailyLimit.guestFreePositions` (5): `GuestSignupWall`, the sign-in
  screen with no way past it ("You solved 5 of 5.", Apple / Google / Lichess,
  then email, starting on "Create account"). Any sign-in there carries the guest session —
  Apple and the test-mode email send its bearer, Google and Lichess trade it for
  a one-time code first (`POST /api/auth/mobile/guest` → `mobile/start?guest=`) —
  so the server moves the guest's games and positions onto the account
  (functions/_shared/guestMerge.ts) and the app lands back in training on it.

**Just play a bot** opens the old signed-out tab shell (`App/GuestRoot.swift`):
the first two villains run on the phone through Maia and nothing is recorded;
Today, Train, Insights and Games show `AccountWallView`, whose "Find my
blunders" goes back to the username screen. No RPC fires there
(`AppModel(signedOut:)`, and `RPCClient.call` refuses non-public RPCs without a token).

The first session's summary asks for the daily commitment (`DrillCompleteView`,
account created today), like the web.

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
  from the wall and lands back in training; `AccountScreenUITests` checks the account sheet's top bar and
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
| `Design/` | palette, type, cards, buttons, pills |

## Sign-in

- **Email/password** (local + preview only): `POST /api/auth/sign-in/email`;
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

## Not on iOS yet

Courses and lessons, achievements, the path, share images, translations,
push notifications, avatars, motif tagging for iOS-analyzed games (the web's
background deepening fills it), and the opening-deviation scan. Themes and
piece sets follow the profile; reward themes that unlock through an
achievement (Rose, Slate, Vector pieces) can only be picked on the web.

## Look and feel

`Design/Theme.swift` (tokens, cards, buttons), `Design/Themes.swift` (the
web's 10 themes and 7 piece sets, applied from the profile through
`LookModel`; light or dark is set on the window by `WindowStyleSetter` in
`RootView`, never `.preferredColorScheme`, which left an open sheet dark after
switching back to Default; brand gold stays constant only for the mark,
loader and confetti, UI highlights use the theme's `accent`/`accentLight`), `Design/Components.swift` (`PCTopBar` in place of the system
nav bar, `PCLoader`, `PCEmptyState`, `BurstView`, `ConfettiView`, `CountUp`,
`.shake`, `Halftone`, `SpeechBubble`) and `Design/Sounds.swift` (the web's
synthesized sounds). The app icon comes from `node scripts/ios/make-app-icon.mjs`
(light, dark and tinted).

## Store listing

`store/listing.md` is the App Store Connect text (listing, subscriptions, privacy
answers, review notes). `store/screenshots/` comes from
`node scripts/ios/make-store-shots.mjs <PC_SHOT_DIR>` after running
`WalkthroughUITests` on an iPhone Pro Max simulator.

## Before TestFlight

1. Apple Developer team: set `DEVELOPMENT_TEAM` in `project.yml`, enable
   Sign in with Apple, register the `patternchess://` URL scheme.
2. App Store Connect: the two subscriptions in one group, prices, and App
   Store Server Notifications V2 → `https://patternchess.com/api/iap/apple/notifications`.
3. Backend (Pages production env, then redeploy): `APPLE_APP_BUNDLE_ID` turns on
   Sign in with Apple; `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` (the
   Sign in with Apple key's .p8 contents) let account deletion revoke it. Never set
   `APPLE_IAP_ALLOW_XCODE` in production.
4. Licences: the app bundles Stockfish (GPLv3) through chesskit-engine. Decide
   how to meet the GPL in an App Store binary (publish the app's source, as
   this repo already is, and say so in the app's licences screen) before
   shipping.
5. Account deletion (App Store rule 5.1.1(v)) is in the Account sheet:
   `POST /api/account/delete` cancels a billing Stripe subscription first,
   deletes the user (every table cascades) and ends the sessions. An account
   linked to Apple confirms with Apple first, and the server revokes that
   authorization (functions/_shared/appleRevoke.ts). Try it on a real phone.
6. Privacy: App Store Connect's privacy answers must match
   `PrivacyInfo.xcprivacy` and /privacy.
7. Size: the app is ~92 MB, 71 MB of it the big Stockfish network. If that
   matters, ship only the small network for on-device analysis (depth 12 is
   fine with it) and check the accept rule's results against the web.
