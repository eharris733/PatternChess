# Week 2 shorts: concepts and captions (drafts for sign-off)

Batch of 14, rendered by `node scripts/social/rage/render.ts` (scripts in
`scripts/social/rage/week2.ts`). Video URLs once the render workflow has run:
`https://social.patternchess.com/rage/<file>`. Nothing is queued in Buffer yet.

## Why this batch

Week 1 (7 rage shorts, Dec 6–12): 1,598–2,093 views each on Instagram, 267–358 on
TikTok, people watched 10–17 s of 19–23 s, and nobody sent one to a friend: 0
shares on every video, 3 comments in total. The format holds attention but asks
nothing of the viewer. Every video here opens on a question in the first frame
(no 3.4 s intro), gives the viewer a few seconds to answer, and ends on a
comment prompt that matches it. The branding moved to the end card.

| Format | Count | The ask |
|---|---|---|
| A. Same position, three ratings | 3 | Which move did you pick? |
| B. Take it or leave it (3-second countdown) | 3 | Yes or no? |
| C. Guess the Elo | 2 | Comment your guess |
| D. World Championship 2026 | 2 | Did you see it? / Would you have traded? |
| E. Trap, cold open (control: last week's format without the intro) | 1 | Did you know it? |
| F. Lists: Top 5, Top 10, tier list | 3 | Comment "blunder" / your number / your S tier |

## Where the content comes from

- **Three ratings**: real blunder positions from PatternChess games. Each move is
  the first choice of the Maia net for that rating (1100 / 1500 / 1900), and every
  verdict was checked with Stockfish (depth 21+).
- **Take it or leave it**: positions where several PatternChess players made the
  same losing move. Counts only, never who: g6 was played by 22 players, the other
  two by 4 each.
- **Guess the Elo**: two real games (529 vs 571 blitz, 1550 vs 1609 rapid). Names
  never appear.
- **World Championship**: Sindarov vs Gukesh from the official Lichess broadcast
  PGN. Game 12 ended with 33...Qe2+ (33...Qf5 also wins, so the video never says
  "only move"). In Game 5 the engine has 0.00 before 31...Qd2 and about +3.1 for
  White after 36.Rxh7. The villains never comment on the players.
- **Top 10**: motif tags on 89,928 engine-flagged blunders from 37,277 games
  (2026-12-12). A blunder can carry more than one tag.

## Captions

Layout of every post:

```
<caption>

Train your own blunders free at patternchess.com (link in bio)

<tags>
```

Instagram tags: `#chess #chesspuzzle #chesstactics` plus the tag in the table;
TikTok adds `#chesstok`.

| File | Tag(s) | Caption |
|---|---|---|
| w2-01-three-rook.mp4 | `#guesstheelo` | Same position, three ratings. A knight is hitting your rook. At 1100 the rook moves and Bxh7+ starts an attack. At 1500 the bishops come off first and the exchange goes anyway. At 1900: e4, a fork of bishop and knight. Which move did you pick? |
| w2-02-three-pin.mp4 | `#guesstheelo` | Same position, three ratings. Black's king is still on the e-file. At 1100: develop with Nf6, and Nxf6+ rips the file open. At 1500: take the knight, but the pin on e7 never leaves. At 1900: Bd3, hitting the queen first, the only move that holds. Which one are you? |
| w2-03-three-knight.mp4 | `#guesstheelo` | Same position, three ratings. There is a pawn to win back on d5. At 1100: cxd5, and Bb5+ strands the king. At 1500: castle first, and dxc6 keeps the pawn for good. At 1900: Nxd5, pawn back with every piece out. Which move did you pick? |
| w2-04-take-g6.mp4 | `#waywardqueen #chesstraps` | 1.e4 e5 2.Qh5. Would you kick the queen with 2...g6? 22 players in our games did, and 3.Qxe5+ forks the king and the rook. Guard e5 first with 2...Nc6, then play ...g6. Yes or no: would you have played it? |
| w2-05-take-pawn.mp4 | `#pircdefense #chesstraps` | 1.e4 d6 2.Nf3 Nf6 3.c3, and the e4 pawn looks free. 3...Nxe4?? 4.Qa4+ is check and hits the knight, so it costs a piece. Leave the pawn and play 3...e5. Would you have taken it? |
| w2-06-take-king.mp4 | `#friedliver #chesstraps` | The Fried Liver: 6.Nxf7 Kxf7 7.Qf3+. Running to g8 feels safe and loses on the spot: 7...Kg8?? 8.Qxd5+! Qxd5 9.Bxd5+ Be6 10.Bxe6#. The king has to walk forward with 7...Ke6. Would you have run? |
| w2-07-elo-hanging-queen.mp4 | `#guesstheelo` | Guess the Elo. A real blitz game, names left out. White leaves the queen hanging on move 5, Black doesn't take it, then a free bishop gets ignored, and a fork of queen and rook is answered with a5. What rating is this? Comment your guess before the reveal. |
| w2-08-elo-all-in.mp4 | `#guesstheelo #danishgambit` | Guess the Elo. A real rapid game, names left out. White gives two pawns in the Danish Gambit, then a bishop, then a knight, and then walks into mate in one. What rating is this? Comment your guess before the reveal. |
| w2-09-wc-game12.mp4 | `#worldchesschampionship #sindarov #gukesh` (no `#chesspuzzle`) | World Championship 2026, Game 12. Sindarov leads 6–5 and has Black after 33.Bf2. Then 33...Qe2+!! ends the game: on 34.Bxe2 Rxe2+ 35.Kd1 Bf5, two rooks and two bishops close in on one king. One draw later Sindarov was World Champion, 7.5–5.5. Did you see the move? |
| w2-10-wc-game5.mp4 | `#worldchesschampionship #sindarov #gukesh #chessendgame` (no `#chesspuzzle`) | World Championship 2026, Game 5, match level at 2–2. The engine says 0.00 and Gukesh offers the queen trade with 31...Qd2. After 32.Qxd2 Rxd2 33.axb5 axb5 34.Ra8+ Ke7 35.Rh8 the h7 pawn falls and the rook ending is lost. 31...bxa4 held. Would you have traded? |
| w2-11-trap-two-knights.mp4 | `#petrovdefense #chessopenings #chesstraps` | Copying your opponent in the Petrov: 1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nxe4?? 4.Qe2 Nf6?? 5.Nc6+ and the discovered check wins the queen. Play 3...d6 first, then take on e4. Did you know the Petrov has a trap? |
| w2-12-top5-not-improving.mp4 | `#chessimprovement #chesstips` | See "Top 5 caption" below. |
| w2-13-top10-blunders.mp4 | `#chessimprovement #chesstips` | We tagged 89,928 blunders from 37,277 real games. Number one is not a hanging piece. It is missing the one quiet move that held the position: 30,071 times, almost twice as often as leaving a piece hanging (16,965). Which number is yours? |
| w2-14-tier-list.mp4 | `#chessimprovement #tierlist` | Ways to get better at chess, ranked. S tier: drilling your own blunders until they stick. D tier: bullet under 2000 and blitz without increment. What did I get wrong? Comment your S tier. |

### Top 5 caption (Elliot's script; on screen it is condensed)

```
Top 5 ways you aren't getting better at chess.

5. Watching videos without playing along. Chess creators have a lot of good knowledge, but if you don't practice or play along with them, you won't retain anything.

4. Playing bullet under 2000 Elo. Bullet trains pattern recognition, instincts and mouse speed. Under 2000 it mostly trains your mistakes.

3. Playing without an increment. Without an increment you miss out on a third of every game: all endgames become premove chaos.

2. Solving random puzzles. You solve 10 puzzles a day, but you never go back to the ones you missed.

1. Only relying on game review. Game review makes you think you're learning, but you get the answer before you search for it. Use a system that forces you to reflect on your moves, and only then check your ideas with an engine.

I see these 5 blunders over and over in people who want to get better. I wanted a free training tool built on actually good advice, and to make sure I was right, I used it to reach 2370 blitz. Comment "blunder" for my full guide on improving in chess.
```

## Open points

- **Bullet (item 4)**: the script's sentence only said what bullet is good for.
  "Under 2000 it mostly trains your mistakes" is an added line: keep, change or cut.
- **"Comment blunder for my full guide"**: the guide has to exist before this goes
  out, and replies are sent by hand (never automated).
- **Tier list**: the placements are a draft built from the Top 5 opinions. Every
  row is one line in `week2.ts`.
- **On screen the font is all caps**, so "ELO" appears in the two Guess the Elo
  videos; captions say "Elo".
- **Posting**: 14 videos on two channels is 28 posts and Buffer holds 10 at a
  time, so the queue needs topping up during the week. Variations can go out as
  trial Reels.
