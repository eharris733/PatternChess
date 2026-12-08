# App Store listing (version 1.0.0)

Text for App Store Connect. The TestFlight text and the steps in order are in [testflight.md](testflight.md). Never put the review account's password in this file: the repo is public.

## App information

| Field | Value |
|---|---|
| Name | PatternChess |
| Subtitle | Train your own chess blunders |
| Bundle ID | com.patternchess.app |
| SKU | patternchess-ios |
| Primary language | English (U.S.) |
| Category | Games: Board, Strategy |
| Secondary category | Education |
| Price | Free, with subscriptions |
| Copyright | 2026 EH Solutions LLC |
| Support URL | https://patternchess.com/faq |
| Marketing URL | https://patternchess.com |
| Privacy policy URL | https://patternchess.com/privacy |
| License agreement | Apple's standard EULA |

## Promotional text

Your games already show what you need to fix. Type your Chess.com or Lichess username and start training your own blunders in about a minute.

## Keywords

tactics,puzzles,openings,endgame,analysis,trainer,elo,repertoire,blitz,strategy,improve,study,coach

## Description

Your games already show what you need to fix. PatternChess finds the mistakes you made and drills them until they stick.

Type your Chess.com or Lichess username. PatternChess reads your public games and finds your blunders with Stockfish, right on your phone. You see how many there are, where they happen and which one cost the most. Then you start fixing them. You can train the first five before you make an account.

TRAIN YOUR OWN BLUNDERS
Every position comes from a game you played. Solve it and it comes back after 1, 3, 7 and 21 days. Miss it and it starts over tomorrow.

FOLLOW A DAILY PLAN
Fix a few blunders, review your openings, play out an endgame, then go play. Pick a plan that fits your day: 5, 10 or 20 positions.

REVIEW YOUR GAMES
Five moves from your game, and you call each one before the engine does. Brilliant or blunder?

RESCUE DROPPED POINTS
Go back to endgames you should have won or drawn, and play them out against the engine.

SEE WHAT COSTS YOU GAMES
Find out which mistakes you repeat, which phase they happen in, and where you leave opening theory. (Opening reports are prepared on patternchess.com with the same account.)

PLAY VILLAINS WHO MOVE LIKE PEOPLE
You are Bishopman. Eight villains stand between you and a quiet city, and they play with Maia, a chess engine trained on human games.

FREE, WITH AN OPTIONAL SUPPORTER PLAN
Training is free up to a daily limit. Supporters get unlimited training, bigger daily plans, every villain in any order, every board theme and piece set, and a heart next to their name.

Supporter is a yearly or monthly subscription. Payment is charged to your Apple Account when you confirm. It renews automatically unless you cancel at least 24 hours before the current period ends. Manage or cancel it in your Apple Account settings.

Terms of use: https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
PatternChess terms: https://patternchess.com/terms
Privacy: https://patternchess.com/privacy

PatternChess is not affiliated with Chess.com or Lichess.

## Subscriptions

Group: PatternChess Supporter. Both plans give the same perks, so both are level 1.

| | Yearly | Monthly |
|---|---|---|
| Product ID | patternchess_supporter_annual | patternchess_supporter_monthly_12 |
| Reference name | Supporter yearly | Supporter monthly |
| Duration | 1 year | 1 month |
| US price | $59.99 | $11.99 |
| Display name | Supporter (yearly) | Supporter (monthly) |
| Description | Unlimited training, every theme and piece set | Unlimited training, every theme and piece set |

Review screenshot for both: `review/subscription.jpg`. If you change the US prices, take it again (ios/README.md "Store listing"), because it shows these two.

Server notifications (V2), production and sandbox: `https://patternchess.com/api/iap/apple/notifications`

## App privacy

Tracking: no. Everything below is linked to the user. Keep it the same as `PatternChess/PrivacyInfo.xcprivacy`.

| Data | Purpose |
|---|---|
| Name | App functionality |
| Email address | App functionality |
| User ID | App functionality, analytics |
| Purchase history | App functionality |
| Gameplay content | App functionality |
| Product interaction | Analytics |

## Notes for App Review

PatternChess trains players on mistakes from their own public Chess.com or Lichess games.

To try it without an account:

1. Tap "Get started", choose Lichess and type `maia1` (a public bot account).
2. Tap "Find my blunders". The analysis runs on the phone, so the first results take up to a minute.
3. Tap "See my blunders", then "Fix my first blunder".
4. After five positions the app asks you to sign up.

The review account already has games imported, so every tab has content. To sign in: "I have an account" on the first screen, then "Continue with email".

- Subscriptions: Account (top right) → Become a supporter.
- Delete account: Account → bottom of the screen.
- The app reads public games through the official Chess.com and Lichess APIs. It never asks for those sites' passwords.
