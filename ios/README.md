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

## Tests

- `PatternChessTests` (XCTest): the Swift ports of the SR ladder, daily plan,
  quotas, streaks and winning chances (`CoreLogicTests`, cases copied from the
  TS tests), on-device Stockfish (`EngineTests`), and a StoreKitTest purchase
  that goes to `/api/iap/apple/verify` (`SupporterPurchaseTests`; skipped
  without a development team, see below).
- `PatternChessUITests`: `WalkthroughUITests` signs in against a local
  backend, solves and misses a drill, and visits every tab, saving a
  screenshot per screen:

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

Endgame play-outs (they link to the web), courses and lessons, achievements,
leaderboards, the path, share images, translations, push notifications,
themes and other piece sets, motif tagging for iOS-analyzed games (the web's
background deepening fills it), and the opening-deviation scan.

## Before TestFlight

1. Apple Developer team: set `DEVELOPMENT_TEAM` in `project.yml`, enable
   Sign in with Apple, register the `patternchess://` URL scheme.
2. App Store Connect: the two subscriptions in one group, prices, and App
   Store Server Notifications V2 → `https://patternchess.com/api/iap/apple/notifications`.
3. Backend: deploy the branch, set `APPLE_APP_BUNDLE_ID`, apply
   `0010_apple_iap.sql` remotely, never set `APPLE_IAP_ALLOW_XCODE` in production.
4. Licences: the app bundles Stockfish (GPLv3) through chesskit-engine. Decide
   how to meet the GPL in an App Store binary (publish the app's source, as
   this repo already is, and say so in the app's licences screen) before
   shipping.
5. Account deletion (App Store rule 5.1.1(v)) is in the Account sheet:
   `POST /api/account/delete` cancels a billing Stripe subscription first,
   deletes the user (every table cascades) and ends the sessions. Deploy it
   with the rest.
6. Size: the app is ~92 MB, 71 MB of it the big Stockfish network. If that
   matters, ship only the small network for on-device analysis (depth 12 is
   fine with it) and check the accept rule's results against the web.
