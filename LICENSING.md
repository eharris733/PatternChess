# Licensing

Copyright 2026 EH Solutions LLC, except for the third-party parts below.

| Part | Licence |
|---|---|
| The website, the iOS app and everything else in this repo | [GNU General Public License v3.0](LICENSE) only (`GPL-3.0-only`) |
| The server: `functions/`, `workers/` and `d1/` | [PolyForm Noncommercial 1.0.0](functions/LICENSE) |

- **Website and app:** use them, change them and share them. If you give someone your version, it has to be under the GPL too, with its source.
- **Server:** fork it and run it for anything noncommercial. For commercial use, ask first: elliot@patternchess.com. The server imports some files from `src/`, so you may also use those files under the server's licence as part of the server.
- **Name and logo:** neither licence lets you use the PatternChess name, logo or app icon for your own product. Please rename your fork.

The website and app are GPL because they include GPL code. The server includes none, and has to stay that way: never import a GPL package into `functions/` or `workers/`.

## Third-party parts

These keep their own terms:

| Part | Where | Licence |
|---|---|---|
| [Stockfish](https://github.com/official-stockfish/Stockfish) | `public/stockfish/` ([stockfish.js](https://github.com/nmrugg/stockfish.js)), and the iOS app through [chesskit-engine](https://github.com/chesskit-app/chesskit-engine) | GPL-3.0 |
| [Maia](https://github.com/CSSLab/maia-chess) chess nets | `public/maia/` and the iOS app ([details](public/maia/LICENSES.md)) | GPL-3.0 |
| [chessground](https://github.com/lichess-org/chessground) | The website's board (npm) | GPL-3.0-or-later |
| Piece sets | `public/pieces/` ([details](public/pieces/LICENSES.md)) | Varies by set |
| Story music | `public/audio/story/` | Original music by Ari for PatternChess; not covered by the licences above |
| Opening names | `src/generated/openingBook.json`, from lichess-org/chess-openings | CC0 |
| Course and study text | `content/courses/`, `content/learn/` and what's built from them | Belongs to each creator |
| Other packages | `package.json`, `ios/project.yml` | See each package |
