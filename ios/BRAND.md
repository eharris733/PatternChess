# PatternChess on iOS: brand rules

The website's brand (paper, ink, gold, square corners), made chunkier so it feels good under a thumb.
Everything here exists in `PatternChess/Design/`. Launch a Debug build with `PC_DEBUG_SHEET=gallery` to see all of it
(`PC_GALLERY_DARK=1` for dark, `PC_GALLERY_END=1` for the lower half, `PC_DEBUG_THEME=<id>` for a theme).

## Logo

- The mark is four gold squares and the knight's path. Use the `brand-mark` assets; on dark pages, `brand-mark-light`.
- Never recolour, stretch, tilt, outline or shadow it. No chess-knight symbol stands in for it.
- The name is set in Georgia, with "Chess" in italic gold.
- The app icon and launch screen come from `node scripts/ios/make-app-icon.mjs`.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `PC.bg` | `#F4F4F0` | `#1A1A1A` | The page |
| `PC.surface` | `#FFFFFF` | `#262624` | Cards, secondary buttons |
| `PC.ink` | `#1A1A1A` | `#F4F4F0` | All text and outlines |
| `PC.action` | `#C49B2A` | `#E4B842` | The main button, progress, "you are here" |
| `PC.actionEdge` | `#8B6914` | by theme | The edge under the main button |
| `PC.correct` / `PC.incorrect` | `#1F7A1F` / `#C42820` | same | Fills with white on top |

- Always use the tokens, never a hex value in a screen: the player can pick from ten themes.
- Feedback colours as text use the `…Text` versions, which stay readable on dark pages.
- Gold means "do this" or "progress". Green and red are only for right and wrong, won and lost.
- Text is ink. No grey sentences.

## Type

- **Inter Bold** for headings: `display` 32, `headingXL` 28, `headingLG` 22, `headingMD` 18. Sentence case.
- **Inter** for copy: `body` 16, `small` 14.
- **JetBrains Mono** for numbers, moves, pills, tabs and buttons. Buttons are in capitals; nothing else is.
- Nothing under 12pt, except the board's coordinates. Every size follows the phone's text setting.

## Shape

- Square corners everywhere. Outlines are 2pt (`PC.border`), small parts 1.5pt.
- Screen gutter 16pt. Tap targets at least 44pt (`PC.tap`).
- **Shadow means "press me"**: tappable cards (`.buttonStyle(.pcCard())`) stand on a 4pt hard shadow and sink into it.
  A static card has no shadow, apart from the one card a screen is about.

## Buttons

- `.pcPrimary`: gold on a dark-gold edge. One per screen, for the next thing to do.
- `.pcSecondary`: the same key in the surface colour. `compact: true` inside a card.
- Buttons that decide where the player goes next sit in `PCBottomBar`, always in view.
- Labels say what happens: "Fix my first blunder", "Save my plan".

## Icons

- `Icon(.train)` is full colour with a thick ink outline, like the villain portraits. `Glyph(.close)` is one colour, for controls.
- One picture, one meaning. Check `PCIcon` before adding another.
- Draw new ones in `scripts/ios/make-icons.mjs`. Never use SF Symbols or emoji (the Apple logo on the sign-in button is the one exception).

## Shared parts

| Need | Use |
|---|---|
| Header on a pushed or full-screen view | `PCTopBar` |
| The app talking to the player | `CoachCard` (the mark beside a speech card) |
| Progress through a fixed number of steps | `StepProgress` |
| A number with a label | `StatTile` |
| Choosing between a few views | `PCSegmented` |
| On or off | `.toggleStyle(.pc)` |
| "Are you sure?" | `.pcConfirm` |
| Loading | `SkeletonCards` for a list, `PCLoader` for a short wait |
| Nothing here / it broke | `PCEmptyState` / `PCErrorState` (always with "Try again") |

There is no mascot. Bishopman and the villains belong to Play.

## Motion, haptics and sound

- Movement explains something: a piece moves, a counter counts, a button sinks. Nothing loops for decoration.
- Confetti is for a finished plan, a beaten villain, or a good review score.
- Respect Reduce Motion. Sounds follow the player's setting.

## Words

- Direct and warm, for someone who plays chess. Short sentences.
- Say "Elo". Never promise a rating.
- Every number shown is the player's own.
- State things positively, and leave out anything the screen already shows.
- Progress labels come from `SrBucket`, kinds from `DrillKind`, plans from `CommitmentLevel`. Don't invent new ones.
