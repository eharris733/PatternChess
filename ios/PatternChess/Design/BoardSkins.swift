import SwiftUI

/// Board skins (src/lib/boardSkins.ts, src/styles/boardSkins.css): the squares
/// alone, over any theme. Each belongs to the piece set of the same id and is
/// earned with it in The Lord of the Board. Raw values are the web's ids,
/// written as-is to `profiles.board_skin` (nil = the theme's own board).
/// Art: `board-skin-<id>` from public/boards (ios/scripts/export-play-art.mjs).
enum PCBoardSkin: String, CaseIterable, Identifiable {
    case roughWooden = "rough-wooden"
    case chivalric, dallenhorn, ascendant, chaos

    var id: String { rawValue }

    /// `BOARD_SKIN_LABEL`.
    var label: String {
        switch self {
        case .roughWooden: "Rough Wooden"
        case .chivalric: "Chivalric"
        case .dallenhorn: "Dallenhorn"
        case .ascendant: "Ascendant"
        case .chaos: "Planes of Chaos"
        }
    }

    /// The whole 8×8 board, a light square top left.
    var imageName: String { "board-skin-\(rawValue)" }

    /// The flat colours that stand in for the art, and its highlights.
    var light: RGBA {
        switch self {
        case .roughWooden: RGBA(234, 216, 180)
        case .chivalric: RGBA(223, 229, 234)
        case .dallenhorn: RGBA(217, 205, 184)
        case .ascendant: RGBA(243, 238, 221)
        case .chaos: RGBA(211, 200, 221)
        }
    }
    var dark: RGBA {
        switch self {
        case .roughWooden: RGBA(168, 139, 105)
        case .chivalric: RGBA(131, 151, 173)
        case .dallenhorn: RGBA(160, 108, 104)
        case .ascendant: RGBA(147, 166, 210)
        case .chaos: RGBA(129, 104, 163)
        }
    }
    private func highlight(_ a: CGFloat) -> RGBA {
        switch self {
        case .roughWooden: RGBA(214, 158, 36, a)
        case .chivalric: RGBA(214, 170, 40, a)
        case .dallenhorn: RGBA(222, 168, 34, a)
        case .ascendant: RGBA(226, 176, 44, a)
        case .chaos: RGBA(64, 214, 186, a)
        }
    }
    var lastMove: RGBA { highlight(0.5) }
    var selected: RGBA { highlight(0.62) }
    var moveDest: RGBA { RGBA(26, 26, 26, 0.4) }
}

/// A 4×2 strip of a board (`BoardSkinStrip`): the corner with the light square.
struct BoardSkinStrip: View {
    let skin: PCBoardSkin
    var width: CGFloat = 64

    var body: some View {
        Image(skin.imageName)
            .resizable()
            .frame(width: width * 2, height: width * 2)
            .frame(width: width, height: width / 2, alignment: .topLeading)
            .clipped()
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            .accessibilityHidden(true)
    }
}
