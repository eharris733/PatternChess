# TestFlight (version 1.0.0)

The steps to a build, in order, then the text to paste. Listing text, subscriptions and privacy answers are in [listing.md](listing.md).

## Before the first build

1. **Licence: GPL-3.0** (`LICENSING.md`). The app shows the licence and links to the source (Account → Open-source licences). So every build you give anyone must match public source: push the commit first and tag it, for example `ios-1.0.0-1`.
2. **Pull requests #81, #88 and #89** need to be merged and deployed.
3. **Apple Developer:**
   - Register the App ID `com.patternchess.app` with Sign in with Apple and In-App Purchase.
   - Make a Sign in with Apple key and download its `.p8` file. Apple lets you download it once.
4. **Cloudflare Pages, production** (none of these are set yet). Add them as secrets, then redeploy, because secrets only reach new deployments. Never set `APPLE_IAP_ALLOW_XCODE` there.

   | Secret | Value | Without it |
   |---|---|---|
   | `APPLE_APP_BUNDLE_ID` | `com.patternchess.app` | Sign in with Apple fails |
   | `APPLE_TEAM_ID` | Your team ID | Deleting an account can't revoke Sign in with Apple |
   | `APPLE_KEY_ID` | The key's ID | Same |
   | `APPLE_PRIVATE_KEY` | The contents of the `.p8` file | Same |

5. **App Store Connect:**
   - Sign the Paid Apps agreement. Prices don't load until it's active.
   - Create the app with the values in `listing.md`.
   - Create the two subscriptions, with `review/subscription.jpg` as the review screenshot for both.
   - Set the server notification URL from `listing.md`, for production and sandbox.

## Build and upload

1. Set `DEVELOPMENT_TEAM` in `ios/project.yml` to your team ID.
2. Run `cd ios && xcodegen && open PatternChess.xcodeproj`.
3. Pick "Any iOS Device", then Product → Archive, then Distribute App → App Store Connect.
4. For every later upload, raise `CURRENT_PROJECT_VERSION` in `project.yml` first.

The export compliance question is already answered in `Info.plist`.

## Check on a real phone first

The Simulator can't prove these. Do them from an internal TestFlight build before you invite anyone.

- [ ] Sign up with Apple, with Google and with Lichess from the screen after five positions. The positions you trained are still there afterwards.
- [ ] Close the app and open it again. You're still signed in.
- [ ] Buy a subscription (TestFlight doesn't charge). The daily limit goes away. Then try Restore purchases.
- [ ] Delete an account that signed up with Apple.
- [ ] Find the blunders in a real account's games and watch the heat and battery.

## Test information

**Beta app description**

PatternChess finds the blunders in your own Chess.com or Lichess games and drills them until they stick. Type your username, see what's costing you games, and start fixing it. There's a daily plan, endgames to rescue, game reviews, and eight villains to play.

**What to test**

Thanks for trying PatternChess early. Start with your own Chess.com or Lichess username.

1. Find your blunders and train the first five. Was anything confusing or slow?
2. Make an account and pick a daily plan.
3. Finish the plan once: blunders, openings, an endgame and a game. Opening reviews are prepared on the website for now: sign in once at patternchess.com with the same account and leave the page open for a few minutes.
4. Review one of your games, and beat Pawnguin in Play.

**What's new in build 4** (paste into "What to Test" for this build)

- Courses: lessons on a real board, next to the creator's video. Your place is saved.
- Today: your plan, what your own games say, and what to work on next. "Change my plan" lets you pick the steps and their order.
- Blunders: a position you miss comes back until you solve it. Four boxes show how well you know it, and reviews now come after 1, 3, 5 and 7 days.
- Openings: see your win rate in each opening, pick one to work on, or leave one out of your plan.
- Endgames: choose an ending, read its lesson, then play it out. Practice endings count toward your plan, and you pick who you play.
- Play: Checkham City and The Lord of the Board each have their own map, with music in the story and five new boards to win.
- Finishing one step of your plan offers the next one right there.

Please tell me about:
- a move marked wrong that you think is fine
- a screen that gets stuck, or text that's cut off
- anything you expected to find and didn't

Take a screenshot and tap Share Beta Feedback. You won't be charged for a subscription in the beta.

**Feedback email:** your support address.

**Beta App Review** (external testers only): paste "Notes for App Review" from `listing.md`, and type the review account's email and password straight into App Store Connect. That account needs games imported, and it signs in with email.
