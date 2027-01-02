# Dialogue requests: The Lord of the Board

For Kaleth. Written 2027-01-01 from the playthrough feedback: "you should only say the same thing a couple times, the dialogue should be way richer."

## What changed in the app

- A challenger never says the same line twice in one duel. Each moment's lines are dealt like cards; when a moment runs out the challenger says nothing for it (no repeats). A rematch carries on the deal, so it opens on lines the player hasn't heard yet.
- A line stays in the speech bubble for four plies, then the bubble clears, so an old "Check!" doesn't hang around.
- "Thinking…" no longer replaces the last line. The bar under the board says whose turn it is.

So the more lines a moment has, the longer a challenger keeps talking. A typical duel has 5 to 10 captures each way and a handful of checks, which is why the targets below are higher for captures.

## How to write them

- Add them to each challenger's `quotes` in `src/bots/lord-of-the-board.json` (or send them in any form and we'll paste them in verbatim).
- One or two short sentences each; they show in a speech bubble beside the board.
- The Graegan is silent: its lines are sounds (`…sssk…`), in italics.
- No line can appear twice within one moment (a test checks it).

## Existing moments: lines now and lines wanted

Targets per challenger: greeting 6, gives you check 8, takes one of your pieces 10, you take one of theirs 10, wins the duel 4, loses the duel 4, draw 3.

| Challenger | greet | check | botCapture | yourCapture | win | loss | draw | Total to write |
|---|---|---|---|---|---|---|---|---|
| Radomir | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| Loche | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| Ida Valaris | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| The Graegan (silent) | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| Aeryn | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| Lord Brun | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| Malluk of Khy | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| Imogen | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| Lady Imatra | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |
| Apollyon | 3 now, +3 | 3 now, +5 | 3 now, +7 | 3 now, +7 | 2 now, +2 | 2 now, +2 | 1 now, +2 | 28 |

Moments: `greet` = the greeting (the intro, then one per rematch); `check` = the challenger gives you check; `botCapture` = the challenger takes one of your pieces (knight or bigger); `yourCapture` = you take one of theirs (knight or bigger); `win` = the challenger wins the duel; `loss` = the challenger loses the duel; `draw` = the duel is drawn.

James (the result popup, one line per duel): win 3 now, +3; loss 2 now, +3; draw 1 now, +2. Total 8.

Total for the existing moments: 288 lines.

## New moments (not in the game yet)

These would make a challenger react to how the game is going, not only to captures and checks. Each needs a small code change once the lines exist; every challenger has 0 now.

| Moment | When | Lines wanted per challenger |
|---|---|---|
| `yourCheck` | You give the challenger check | 6 |
| `yourBlunder` | You blunder (the challenger just won material or a winning position) | 5 |
| `hisBlunder` | The challenger blunders (you are suddenly winning) | 5 |
| `winning` | The challenger is clearly ahead | 4 |
| `losing` | The challenger is clearly behind | 4 |
| `drawRefused` | The challenger turns down your draw offer | 3 |
| `takeBack` | You pay gold to take a move back | 3 |
| `hint` | You pay gold for a hint | 3 |

That is 33 lines per challenger, 330 for all 10. Write any subset: a moment with no lines simply stays quiet.
