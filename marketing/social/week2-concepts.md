# Week 2 shorts: concepts, hooks and captions (v2 drafts for sign-off)

Batch of 14, rendered by `node scripts/social/rage/render.ts` (scripts in
`scripts/social/rage/week2.ts`). Video URLs once the render workflow has run:
`https://social.patternchess.com/rage/<file>`. Nothing is queued in Buffer yet.

## Why this batch

Week 1 (7 rage shorts, Dec 6–12): 1,598–2,093 views each on Instagram, 267–358 on
TikTok, people watched 10–17 s of 19–23 s, and nobody sent one to a friend: 0
shares on every video, 3 comments in total. The format holds attention but asks
nothing of the viewer. Every video here opens on its hook in the first frame
(no 3.4 s intro), gives the viewer a few seconds to answer, and ends on a
comment prompt that matches it. The branding moved to the end card.

## What changed in v2 (after the first drafts)

The first drafts were too fast to read, the moves blurred past, and the phonk
music fought the content. The rules now:

- **One idea on screen at a time.** No speech bubbles, no stamp over the board
  while a caption is up.
- **Reading time by word count**: every caption stays for about three words a
  second and never under 1.8 s.
- **Moves**: at least 1.1 s between plain moves, 2.5 s or more on a key move, and
  the piece takes 0.42 s to slide (it was 0.16 s). Long move runs are cut: the
  board jumps to the next moment ("A few moves later...").
- **Text**: the small line under the board is now a white plate with dark type;
  list body text is larger and each entry is one short sentence.
- **Sound**: a slow, quiet electric-piano bed replaces the phonk riff; airhorns,
  honks and squeaks are gone from the new formats.
- **Length**: 27–50 s instead of 16–26 s (the blunders video is longer; its
  carousel version is the one to lead with).

### Music and trending sounds

A trending track cannot be baked into the file: the songs are licensed to the
apps, not to us, and a business account that uploads one in its own audio risks
a mute or a takedown. The way to ride a trending sound is to add it **in the
Instagram or TikTok app when posting**, from the sounds the account is offered
(business accounts usually see the commercial library only). That means those
posts go out by hand or as a Buffer reminder, not through automatic publishing.

So every video is rendered twice:

- `marketing/social/out/rage/<id>.mp4`: with the calm bed, ready to post as is.
- `marketing/social/out/rage/no-music/<id>.mp4`: move sounds and effects only,
  for adding a sound in the app (set the app's "original audio" slider low).

Trending sounds change daily and mid-December charts are mostly Christmas
audio. Formats last longer than sounds, so the hooks carry the batch.

## Hooks: a known format, with a twist

What is working now (vendor trend reports, directional): POV hooks on TikTok,
comparison hooks on Reels, cliffhangers and "you will get this wrong" openers,
a call-out of the viewer, and the result before the process. The hook has to be
readable inside 1.5 s, so each one is the first frame.

| File | Format it borrows | Hook on the first frame | The twist | Comment prompt |
|---|---|---|---|---|
| w2-01-three-rook | "I can guess your X" | I CAN GUESS YOUR RATING FROM ONE MOVE | Three ratings answer the same position; only one move works | Did I guess it? Comment your rating |
| w2-02-three-pin | "Tell me without telling me" | TELL ME YOUR RATING WITHOUT TELLING ME | Taking the knight looks like the fix and is still lost | Which move did you pick? |
| w2-03-three-knight | Comparison (the control hook for this format) | 1100 vs 1500 vs 1900. SAME POSITION. | Castling "to be safe" loses the pawn for good | Which move did you pick? |
| w2-04-take-g6 | POV | POV: THE QUEEN COMES OUT ON MOVE 2 | The move everyone wants to play loses a rook; 22 players played it | Would you have played g6? |
| w2-05-take-pawn | Bait question | FREE PAWN. YOU'D TAKE IT, RIGHT? | It costs a knight one move later | Would you have taken it? |
| w2-06-take-king | This or that | CHECK. RUN BACK OR WALK FORWARD? | The safe square is mate in three; the crazy one is the move | Back or forward? |
| w2-07-elo-hanging-queen | Guess the Elo, result first | THE QUEEN HANGS. NOBODY NOTICES. | Three numbered clues, each worse than the last | Comment your guess |
| w2-08-elo-all-in | Guess the Elo, a dare | GUESS THE ELO. YOU WILL GUESS TOO LOW. | It looks like 600 and is 1550 | Comment your guess |
| w2-09-wc-game12 | Result first + challenge | THIS MOVE DECIDED THE WORLD CHAMPIONSHIP | 5 seconds to find it; it is a queen sacrifice | Did you find it? |
| w2-10-wc-game5 | "Even the best get this wrong" | THE WORLD CHAMPION GOT THIS WRONG. WILL YOU? | The natural trade in a 0.00 position loses the game | Would you have traded? |
| w2-11-trap-two-knights | "Chess hack" | CHESS HACK: COPY EVERY MOVE | The hack loses the queen on move 5 | Did you copy too? |
| w2-12-top5-not-improving | Call-out + stop rule | STUCK AT YOUR RATING? STOP DOING THESE 5. | Number 1 is the thing everyone thinks is studying | Comment "blunder" |
| w2-13-top10-blunders | "We checked N games" | THE #1 BLUNDER IS NOT A HANGING PIECE | The top mistake is a missed quiet move, almost twice as common as a hung piece | Comment your number |
| w2-14-tier-list | Tier list from an authority | I'M 2370. I RANKED HOW YOU TRAIN. | Opens on game review in C tier | Comment your S tier |

## Where the content comes from

- **Three ratings**: real blunder positions from PatternChess games. Each move is
  the first choice of the Maia net for that rating (1100 / 1500 / 1900), and every
  verdict was checked with Stockfish (depth 21+).
- **Take it or leave it**: positions where several PatternChess players made the
  same losing move. Counts only, never who: g6 was played by 22 players, the other
  two by 4 each.
- **Guess the Elo**: two real games (529 vs 571 blitz, 1550 vs 1609 rapid). Names
  never appear. The videos skip moves between clues and say so on screen.
- **World Championship**: Sindarov vs Gukesh from the official Lichess broadcast
  PGN. Game 12 ended with 33...Qe2+ (33...Qf5 also wins, so the video never says
  "only move"). In Game 5 the engine has 0.00 before 31...Qd2 and about +3.1 for
  White after 36.Rxh7. The villains never comment on the players.
- **Most common blunders**: motif tags on 89,928 engine-flagged blunders from
  37,277 games (2026-12-12). A blunder can carry more than one tag. Each example
  is a real anonymous position, checked with Stockfish at depth 20+.

The video runs 75 s (6.4 s a blunder), so the carousel is the lead format: 12 slides in
`slides/w2-13-top10-blunders/` (hook, one per blunder, end card; `NN-9x16.png` for TikTok,
`NN-4x5.png` for Instagram).

Each example is one real, anonymous position between move 6 and move 20, and every line was
checked with Stockfish 16 at depth 22. The player who errs sits at the bottom of the board.

| # | Blunder | Count | Position (FEN) | Played | Answer |
|---|---|---|---|---|---|
| 10 | Free piece, not taken | 5,489 | `r1b2rk1/2p2pp1/p4q1p/1p1n4/8/P2P4/BPP2PPP/RN1Q1RK1 w - - 0 15` | Nc3 | Bxd5 wins a knight |
| 9 | Missed a pin | 5,532 | `r1bqk2r/pppp1ppp/2nb1n2/8/2P5/2Q1PN2/PP3PPP/RNB1KB1R b KQkq - 4 6` | O-O | Bb4 pins the queen |
| 8 | Walked into a pin | 6,104 | `2k2b2/pp5r/4pnp1/3rN2p/3n1B2/3P4/PPP2P2/RN2R1K1 w - - 2 20` | Nxg6 | Rg7 pins the knight |
| 7 | A trapped piece | 6,509 | `r4rk1/pp2b1pp/1qn1p3/5p1b/3P4/P1N1PN1P/1P2B1P1/R2Q1RK1 b - - 0 15` | Qxb2 | Na4 traps the queen |
| 6 | Missed a fork | 7,337 | `r1bqk2r/pp2bppp/2p5/4N1P1/2P1P3/3B4/PP5P/RN1QK2R b KQkq - 0 12` | Qd4 | Qa5+ hits king and knight |
| 5 | Walked into a fork | 10,496 | `rn1q1rk1/pb2ppbp/1p1p2p1/3N4/2BNPP2/8/PPP3PP/R2Q1RK1 b - - 0 12` | Qc8 | Nxe7+ forks king and queen |
| 4 | Missed a discovered attack | 10,820 | `r2qk2r/pppb4/4p2p/3p2p1/3b4/2NB4/PPP2PPP/R2Q1RK1 w kq - 0 13` | Qg4 | Bg6+ and the queen takes on d4 |
| 3 | Allowed a discovered attack | 11,352 | `r1bq1rk1/pp3ppp/3b1p2/3p4/8/5N1P/PPP2PP1/R1BQ1RK1 w - - 0 12` | Qxd5 | Bh2+ wins the queen |
| 2 | Left a piece hanging | 16,965 | `r1bqr1k1/1p1n1ppp/2pb1p2/p7/3P1B2/3B1P2/PPPQN1PP/2KR3R b - - 0 11` | a4 | Bxd6 |
| 1 | Missed the quiet move | 30,071 | `r1b2rk1/p1p2pp1/1p1bp2p/3Pq3/P1P5/4BB2/5PPP/R2Q1RK1 w - - 2 16` | Bd4 | Qxh2 mate; only g3 held |

What the counts mean, so the copy stays honest:

- The tags overlap: one blunder can carry several, so the ten counts do not add up to a total.
- "Missed the quiet move" is the app's `defensiveMistake` tag: the best move was neither a
  capture nor a check, and the position was not already winning. It is a broad tag, which is
  why the hook says "not a hanging piece" (30,071 against 16,965) and never "not a tactic".
- The #1 example is a mate in one that was ignored. The #3 and #4 examples share a shape
  (a bishop check that uncovers the queen on the d-file).
- "A trapped piece" counts both trapping and getting trapped; pins are pins to the king.

## Tier list: how to record it

`w2-14-tier-list.mp4` is a **plate**, not a finished video: the tier list fills
the top half, each item sits big under the headline for about four seconds and
then drops into its row, and the bottom half is empty for you.

1. Save `no-music/w2-14-tier-list.mp4` to your phone.
2. In TikTok or Instagram, open the camera, pick the **green screen** effect and
   choose the plate as the background video. Stand so your head is in the lower
   half (see `w2-14-tier-list-guide.jpg`).
3. Record in one take, talking along with the plate: each item gets 5 seconds,
   and its name appears before you have to say anything about it.
4. Add a sound in the app if you want one, and post from there.

If you would rather record yourself freely, send me the clip and the second
each item starts, and I will retime the plate to you and composite it.

### Script (about 52 s; a draft of your opinions, change any line)

| Time | On the plate | You say |
|---|---|---|
| 0:00 | Headline | I'm 2370 in blitz. Here's how I rank the ways you train. |
| 0:03 | Game review button → C | Game review. C tier. It hands you the answer before you think. |
| 0:08 | Bullet under 2000 → D | Bullet under 2000. D tier. You're practising your mistakes, faster. |
| 0:13 | Random puzzles → B | Random puzzles. B. Good, but you never see the ones you missed again. |
| 0:18 | Watching videos → C | Watching videos. C, unless you pause and play the moves yourself. |
| 0:23 | Increment games → A | Games with increment. A tier. You actually get to play the endgame. |
| 0:28 | Opening study → B | Opening study. B. Useful, but it's not why you're losing. |
| 0:33 | No-increment blitz → D | Blitz with no increment. D. Every endgame is premove chaos. |
| 0:38 | Self-analysis first → A | Going through your own game before the engine. A tier. |
| 0:43 | Drilling your own blunders → S | Drilling your own blunders until they stick. S tier. That's what got me to 2370. |
| 0:48 | WHAT DID I GET WRONG? COMMENT. | What did I get wrong? Tell me in the comments. |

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
| w2-01-three-rook.mp4 | `#guesstheelo` | I can guess your rating from one move. A knight is hitting your rook. At 1100 the rook moves and Bxh7+ starts an attack. At 1500 the bishops come off first and the rook goes anyway. At 1900: e4, a fork of bishop and knight. Which one were you? Comment your rating. |
| w2-02-three-pin.mp4 | `#guesstheelo` | Tell me your rating without telling me. Black's king is still on the e-file. At 1100: develop with Nf6, and Nxf6+ rips the file open. At 1500: take the knight, but the pin on e7 never leaves. At 1900: Bd3, hitting the queen first, the only move that holds. Which move did you pick? |
| w2-03-three-knight.mp4 | `#guesstheelo` | Same position, three ratings. You are a pawn down and can win it back. At 1100: cxd5, and Bb5+ strands the king. At 1500: castle first, and dxc6 keeps the pawn for good. At 1900: Nxd5, pawn back with every piece out. Which move did you pick? |
| w2-04-take-g6.mp4 | `#waywardqueen #chesstraps` | POV: the queen comes out on move 2. Would you kick it with 2...g6? 22 players in our games did, and 3.Qxe5+ forks the king and the rook. Guard e5 first with 2...Nc6, then play ...g6. Yes or no: would you have played it? |
| w2-05-take-pawn.mp4 | `#pircdefense #chesstraps` | 1.e4 d6 2.Nf3 Nf6 3.c3, and the e4 pawn looks free. 3...Nxe4?? 4.Qa4+ is check and hits the knight, so it costs a piece. Leave the pawn and play 3...e5. Would you have taken it? |
| w2-06-take-king.mp4 | `#friedliver #chesstraps` | The Fried Liver: 6.Nxf7 Kxf7 7.Qf3+. Run back or walk forward? Running to g8 feels safe and loses on the spot: 7...Kg8?? 8.Qxd5+! Qxd5 9.Bxd5+ Be6 10.Bxe6#. The king has to walk forward with 7...Ke6. Which did you pick? |
| w2-07-elo-hanging-queen.mp4 | `#guesstheelo` | Guess the Elo. A real blitz game, names left out. White leaves the queen hanging on move 5 and Black doesn't take it. Then a free bishop gets ignored, and a fork of queen and rook is answered with a5. What rating is this? Comment your guess before the reveal. |
| w2-08-elo-all-in.mp4 | `#guesstheelo #danishgambit` | Guess the Elo. You will guess too low. A real rapid game, names left out. White gives two pawns in the Danish Gambit, then a bishop, then a knight, and then walks into mate in one. Comment your guess before the reveal. |
| w2-09-wc-game12.mp4 | `#worldchesschampionship #sindarov #gukesh` (no `#chesspuzzle`) | The move that decided the World Championship. Game 12, Sindarov leads 6–5 and has Black after 33.Bf2. Then 33...Qe2+!! ends the game: on 34.Bxe2 Rxe2+ 35.Kd1 Bf5, two rooks and two bishops close in on one king. One draw later Sindarov was World Champion, 7.5–5.5. Did you find it? |
| w2-10-wc-game5.mp4 | `#worldchesschampionship #sindarov #gukesh #chessendgame` (no `#chesspuzzle`) | The World Champion got this wrong. Game 5, match level at 2–2, the engine says 0.00, and Gukesh offers the queen trade with 31...Qd2. After 32.Qxd2 Rxd2 33.axb5 axb5 34.Ra8+ Ke7 35.Rh8 the h7 pawn falls and the rook ending is lost. 31...bxa4 held. Would you have traded? |
| w2-11-trap-two-knights.mp4 | `#petrovdefense #chessopenings #chesstraps` | Chess hack: copy every move. In the Petrov it loses the queen: 1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nxe4?? 4.Qe2 Nf6?? 5.Nc6+ and the discovered check wins it. Play 3...d6 first, then take on e4. Did you copy too? |
| w2-12-top5-not-improving.mp4 | `#chessimprovement #chesstips` | See "Top 5 caption" below. |
| w2-13-top10-blunders.mp4 (and the carousel) | `#chessimprovement #chesstips` | We tagged 89,928 blunders from 37,277 real games. Number one is not a hanging piece. It is missing the one quiet move that held the position: 30,071 times, almost twice as often as leaving a piece hanging (16,965). Every slide is a real position. Which number is yours? |
| w2-14-tier-list.mp4 | `#chessimprovement #tierlist` | I'm 2370 in blitz and I ranked the ways people try to get better at chess. S tier: drilling your own blunders until they stick. D tier: bullet under 2000 and blitz without increment. What did I get wrong? Comment your S tier. |

### Top 5 caption (Elliot's script; on screen each habit is one short line)

```
Stuck at your rating? Stop doing these 5 things.

5. Watching videos without playing along. Chess creators have a lot of good knowledge, but if you don't practice or play along with them, you won't retain anything.

4. Playing bullet under 2000 Elo. Bullet trains pattern recognition, instincts and mouse speed. Under 2000 it mostly trains your mistakes.

3. Playing without an increment. Without an increment you miss out on a third of every game: all endgames become premove chaos.

2. Solving random puzzles. You solve 10 puzzles a day, but you never go back to the ones you missed.

1. Only relying on game review. Game review makes you think you're learning, but you get the answer before you search for it. Use a system that forces you to reflect on your moves, and only then check your ideas with an engine.

I see these 5 blunders over and over in people who want to get better. I wanted a free training tool built on actually good advice, and to make sure I was right, I used it to reach 2370 blitz. Comment "blunder" for my full guide on improving in chess.
```

## Open points

- **Top 5 headline**: the on-screen hook is "Stuck at your rating? Stop doing
  these 5." in place of "Top 5 ways you aren't getting better"; the list is yours.
- **Bullet (item 4)**: the script's sentence only said what bullet is good for.
  "It trains speed. And your mistakes." is an added line: keep, change or cut.
- **"Comment blunder for my full guide"**: the guide has to exist before this goes
  out, and replies are sent by hand (never automated).
- **Tier list**: the placements and the script are a draft built from the Top 5
  opinions. Every row is one line in `week2.ts`.
- **Small samples**: the two "4 players" videos say "real players" in the headline
  and give the count on the plate under the board.
- **On screen the font is all caps**, so "ELO" appears in the two Guess the Elo
  videos; captions say "Elo".
- **Posting**: 14 videos on two channels is 28 posts and Buffer holds 10 at a
  time, so the queue needs topping up during the week. Variations can go out as
  trial Reels. Posts that get a sound added in the app go out by hand.

## Sources for the trend read

- https://virlo.ai/data/viral-hooks
- https://virlo.ai/trending-on-tiktok-this-week
- https://www.revid.ai/blog/short-form-video-trends
- https://ugccopilot.ai/blog/viral-hooks-that-convert/
- https://tokchart.com/tiktok-trending-sounds/united-states
- https://planoly.com/blog/commercially-licensed-vs-trending-sounds-what-can-brands-use
- https://www.soundstripe.com/blogs/instagram-music-library
