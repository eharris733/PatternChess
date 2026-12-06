# Checkham City rage shorts: concepts + scripts (draft for review)

Four 12–20 s vertical videos (1080×1920). The villains from `/play` play out real, famous blunder traps, and the comedy comes from the gap between how smart the victim feels and how fast it falls apart. They are written to be sent to a friend ("this is you"), which is the signal Instagram weighs most for reach to non-followers.

## Shared format

- **Look:** the comic style of the villain portraits (`BotPortrait.tsx`): paper background, ink outlines, halftone, hard shadows, gold accents. Headlines are mono caps. The board is the share-image board.
- **Hook:** the joke is on screen in the first frame, with no countdown or "find the move" wait. Each video tells one story that pays off at checkmate.
- **Sound:** no narrator by default. Everything is synthesized, as the app's sounds are:
  - a low synthesized beat underneath;
  - wooden move clicks;
  - a boom and screen shake on the blunder;
  - a sad-trombone "wah wah" at mate;
  - a bubble pop for each villain line.

  A Kokoro-narrated variant would be a separate test.
- **Villain lines:** speech bubbles with the portrait. The face switches between neutral, smug and shocked. Lines come from `roster.json` where one fits, plus new ones in the same voice.
- **Ending:** the mate holds about 1.5 s, then a 1.5 s card: the villain smug plus "Checkham City. Beat the villains at patternchess.com". The last frame cuts straight back to the first, so the video loops.
- **Safe zones:** nothing in the top 220 px or the bottom 480 px, and nothing in the right-hand 140 px below y≈800 (TikTok's button rail). The meter sits between the board and that rail.
- **Games:** famous traps, chosen because their moves are public and every chess player recognizes the pain. The data version (below) swaps in positions from PatternChess games with real counts.

---

## 1. "The pawn is free." (Poisoned Pawn, rage meter)

**Game:** the Blackburne–Shilling trap. White takes "free" material three times and is mated on move 7.
`1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4?! 4.Nxe5? Qg5 5.Nxf7?? Qxg2 6.Rf1 Qxe4+ 7.Be2 Nf3#`

**Hook (frame 1):** "THE PAWN IS FREE" in big type, with "(it is not free)" in small gold underneath. Poisoned Pawn is smug.

**Rage meter:** a vertical gauge beside the board labelled "RAGE". It sits at 0 while White feels clever and climbs as each mistake lands.

| t (s) | Board | On screen | Villain bubble | Meter |
|---|---|---|---|---|
| 0.0 | start, moves 1–3 fast (0.3 s each) | THE PAWN IS FREE / (it is not free) | "Have a pawn. No strings attached. Just roots." | 0 |
| 3.0 | **4.Nxe5** | white label: "free pawn lol" | "Oh, you took it. Lovely." | 0 |
| 4.5 | 4...Qg5 | "she's attacking my knight AND g2? whatever" | | 10 |
| 6.0 | **5.Nxf7** (fork on queen + rook) | "FORK. I'm a genius." | | 0 (drops back) |
| 7.5 | 5...Qxg2, shake | "wait" | "Pruned." | 40 |
| 9.0 | 6.Rf1 6...Qxe4+ | "WAIT" | "Feel that sting?" | 70 |
| 10.5 | 7.Be2 | "ok I'm fine I'm fine" | | 80 |
| 11.5 | **7...Nf3#**, boom, red flash, "CHECKMATE" stamp | | "Composted." | meter bursts out of its frame |
| 13.0 | end card | "Took 3 free things. Lost 1 king." | | |

**Caption:** "every free pawn has thorns #chess #chesstok #chessmemes"

---

## 2. "The 5 stages of grief, but you just took a queen" (Bishopman, Légal's mate)

**Game:** Légal's mate. Black takes White's queen and is mated two moves later.
`1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6? 5.Nxe5!! Bxd1?? 6.Bxf7+ Ke7 7.Nd5#`

The board is flipped (Black's view, the victim). Bishopman's portrait is the victim, and the stage label sits over it as a chapter card.

| t (s) | Board | Stage card | Bishopman |
|---|---|---|---|
| 0.0 | moves 1–4 fast | "POV: they just hung their queen" | smug |
| 2.5 | 5.Nxe5 | "they blundered their queen??" | smug |
| 3.5 | **5...Bxd1** (gold flash on capture) | STAGE 0: GREED | smug, gold sparkle |
| 5.0 | 6.Bxf7+ | STAGE 1: DENIAL. "it's just a check" | neutral |
| 6.5 | 6...Ke7 | STAGE 2: BARGAINING. "if I just walk away…" | neutral |
| 8.0 | **7.Nd5#**, boom | STAGE 3: ANGER | shocked, screen shake, red |
| 9.5 | the mating net lit up (three minor pieces glowing) | STAGE 4: ACCEPTANCE. "three minor pieces. I had their QUEEN." | shocked, then a slow fade to grey |
| 11.5 | end card | "Bishopman has been there. Have you?" | |

**Caption:** "the queen was bait the whole time #chess #chessmemes"

---

## 3. "Smothered Mate is typing…" (DM-thread format)

**Game:** the Caro-Kann smothered-mate trap. Black plays a natural developing move and is mated on move 6.
`1.e4 c6 2.d4 d5 3.Nc3 dxe4 4.Nxe4 Nd7 5.Qe2 Ngf6?? 6.Nd6#`

**Layout:** the board on top and a phone-style chat thread below it. Smothered Mate's messages are on the left with his portrait as the avatar; yours are on the right. Every move arrives as a message, then plays on the board.

| t (s) | Board | Chat |
|---|---|---|
| 0.0 | start | Smothered Mate: "Sit down. We're going to talk about your king's future." |
| 1.5 | 1.e4 c6 2.d4 d5 | You: "Caro-Kann. Solid. Safe. Boring." |
| 3.5 | 3.Nc3 dxe4 4.Nxe4 Nd7 | Smothered Mate: "Cosy in there?" |
| 5.5 | 5.Qe2 | You: "lol why is his queen on e2" |
| 7.0 | **5...Ngf6** (natural move!) | You: "developing. textbook." · Smothered Mate is typing… (the dots hold for 1.5 s) |
| 9.5 | **6.Nd6#**, the knight lands, boom; the king's escape squares fill with "your own pieces" labels | Smothered Mate: "Your pieces kept your king nice and cosy." |
| 11.0 | | You: "…" · Read 11:58 PM |
| 12.0 | end card | "Everyone pays Smothered Mate." |

**Caption:** "move 6. he didn't even need his queen #chess #carokann"

This format has room for repeats: every villain gets a "typing…" episode.

---

## 4. "He gave up everything." (The Clown with the Crown, the Immortal Game)

**Game:** Anderssen–Kieseritzky, London 1851. White gives up a bishop, both rooks and the queen, then mates with three minor pieces.

**Gimmick:** a large "MATERIAL" counter from White's side drops with each sacrifice (-3, -8, -13, -22). The Clown gets more delighted as it falls.

| t (s) | Board | Counter | Clown bubble |
|---|---|---|---|
| 0.0 | start | 0 | "Let's play a game where I give you everything… and you still lose." |
| 1.5 | moves 1–10 fast-forward (0.15 s each, speed lines) | -3 (bishop on b5 lost early) | "Ha! A bishop! I love bishops." |
| 5.0 | 11…cxb5 … 17…Qxb2 | | |
| 7.0 | **18.Bd6!! Bxg1** (rook gone) | -8 | "Take it! Take everything!" |
| 8.5 | 19.e5 **Qxa1+** (second rook gone) | -13 | "Oops. Did you take that? Delightful." |
| 10.0 | 20.Ke2 Na6 21.Nxg7+ Kd8 | | "Knock knock." |
| 11.5 | **22.Qf6+!! Nxf6** (queen gone) | -22 | "Who's there?" |
| 13.0 | **23.Be7#**, boom, confetti made of captured pieces | a big -22 with "STILL WON" stamped across it | "And that's the joke! You're the punchline!" |
| 15.0 | end card | "London, 1851. Still the funniest game ever played." | |

**Caption:** "down two rooks and a queen. still checkmate. #chess #immortalgame"

---

## The data version (once the formats are proven)

Each format maps onto PatternChess's own data, which is the part no other account can copy:

- **#1 and #2:** swap the famous trap for a "fall" position (the same losing move by ≥ 3 players), and show the count as the hook: "37 PatternChess players took this pawn."
- **#3:** any opening position where players often blunder into a smothered or back-rank mate.
- **#4:** the user's own game with the biggest swing.

Same renderer, new positions, so the pipeline can generate these automatically, rotating villains and formats so no two days look alike.

## Questions for you

1. Should the victim be "you" (the viewer, POV style) or Bishopman, or should that differ per video as drafted?
2. Sound: music bed only, or also a cartoony synthesized "voice" (squeaks and grumbles) for the villains? I'd avoid TTS reading the bubbles.
3. Length: 12–15 s (more loops) or 18–20 s (more story)?
4. End card: just "patternchess.com", or a call to action such as "Beat the villains free"?
5. Should any of these lean harder into meme or brainrot energy (zooms, impact frames, "bro" captions), or stay comic-book clean?
