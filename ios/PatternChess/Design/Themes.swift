import SwiftUI
import UIKit

/// The site's themes (src/lib/themeIds.ts; palettes from src/styles/themes.css)
/// and piece sets (src/lib/pieceSets.ts). The pick comes from the profile
/// (`profiles.theme`, `profiles.piece_set`), so iOS shows what the player chose
/// on the web; `PC.*` tokens read the current palette. The default theme keeps
/// following the system appearance (paper in light, inverse in dark).
enum PCTheme: String, CaseIterable, Identifiable {
    case `default`, inverse, frozen, green, purple, walnut, tournament, slate, rose, midnight

    var id: String { rawValue }

    /// `BOARD_THEME_LABEL`.
    var label: String {
        switch self {
        case .default: "Default"
        case .inverse: "Inverse"
        case .frozen: "Frozen"
        case .green: "Green"
        case .purple: "Purple"
        case .walnut: "Walnut"
        case .tournament: "Tournament"
        case .slate: "Slate"
        case .rose: "Rose"
        case .midnight: "Midnight"
        }
    }

    /// The five originals are free; the rest are rewards (src/lib/rewards.ts)
    /// or Supporter perks.
    var isFree: Bool { [.default, .inverse, .frozen, .green, .purple].contains(self) }

    /// Positions trained that unlock a reward theme (`REWARDS` path rungs);
    /// nil = free, or unlocked by an achievement (`Rewards`).
    var unlockRung: Int? { Rewards.rung(.theme(rawValue)) }

    var palette: PCPalette {
        switch self {
        case .default: return PCPalette(
            bg: .init(244, 244, 240), surface: .init(255, 255, 255), surface3: .init(238, 238, 232),
            ink: .init(26, 26, 26), textSecondary: .init(90, 90, 90),
            accent: .init(139, 105, 20), accentLight: .init(196, 155, 42),
            boardLight: .init(240, 217, 181), boardDark: .init(192, 173, 144),
            lastMove: .init(139, 105, 20, 0.45), selected: .init(139, 105, 20, 0.55), moveDest: .init(26, 26, 26, 0.35)
        )
        case .inverse: return PCPalette(
            bg: .init(26, 26, 26), surface: .init(38, 38, 36), surface3: .init(50, 50, 48),
            ink: .init(244, 244, 240), textSecondary: .init(170, 170, 162),
            accent: .init(196, 155, 42), accentLight: .init(228, 184, 66),
            boardLight: .init(138, 130, 117), boardDark: .init(90, 84, 74),
            lastMove: .init(228, 184, 66, 0.5), selected: .init(228, 184, 66, 0.6), moveDest: .init(26, 26, 26, 0.4)
        )
        case .frozen: return PCPalette(
            bg: .init(234, 241, 248), surface: .init(255, 255, 255), surface3: .init(218, 229, 240),
            ink: .init(15, 34, 53), textSecondary: .init(76, 102, 130),
            accent: .init(26, 91, 150), accentLight: .init(58, 143, 208),
            boardLight: .init(221, 233, 245), boardDark: .init(58, 143, 208),
            lastMove: .init(26, 91, 150, 0.45), selected: .init(26, 91, 150, 0.55), moveDest: .init(15, 34, 53, 0.35)
        )
        case .green: return PCPalette(
            bg: .init(238, 243, 234), surface: .init(255, 255, 255), surface3: .init(222, 232, 214),
            ink: .init(26, 46, 26), textSecondary: .init(78, 100, 78),
            accent: .init(47, 107, 47), accentLight: .init(91, 168, 91),
            boardLight: .init(225, 236, 217), boardDark: .init(91, 168, 91),
            lastMove: .init(47, 107, 47, 0.45), selected: .init(47, 107, 47, 0.55), moveDest: .init(26, 46, 26, 0.35)
        )
        case .purple: return PCPalette(
            bg: .init(240, 235, 245), surface: .init(255, 255, 255), surface3: .init(226, 216, 234),
            ink: .init(34, 22, 54), textSecondary: .init(92, 78, 116),
            accent: .init(91, 58, 143), accentLight: .init(139, 91, 201),
            boardLight: .init(230, 220, 239), boardDark: .init(139, 91, 201),
            lastMove: .init(91, 58, 143, 0.45), selected: .init(91, 58, 143, 0.55), moveDest: .init(34, 22, 54, 0.35)
        )
        case .walnut: return PCPalette(
            bg: .init(246, 240, 230), surface: .init(255, 252, 246), surface3: .init(236, 226, 210),
            ink: .init(43, 30, 20), textSecondary: .init(110, 88, 68),
            accent: .init(140, 82, 36), accentLight: .init(190, 122, 60),
            boardLight: .init(232, 201, 155), boardDark: .init(162, 106, 63),
            lastMove: .init(205, 160, 40, 0.5), selected: .init(205, 160, 40, 0.6), moveDest: .init(43, 30, 20, 0.35)
        )
        case .tournament: return PCPalette(
            bg: .init(242, 243, 238), surface: .init(255, 255, 255), surface3: .init(228, 231, 222),
            ink: .init(30, 38, 28), textSecondary: .init(88, 98, 84),
            accent: .init(86, 118, 64), accentLight: .init(118, 150, 86),
            boardLight: .init(238, 238, 210), boardDark: .init(118, 150, 86),
            lastMove: .init(246, 246, 105, 0.6), selected: .init(246, 246, 105, 0.7), moveDest: .init(30, 38, 28, 0.3)
        )
        case .slate: return PCPalette(
            bg: .init(236, 238, 241), surface: .init(255, 255, 255), surface3: .init(222, 226, 231),
            ink: .init(28, 33, 40), textSecondary: .init(86, 96, 110),
            accent: .init(70, 92, 120), accentLight: .init(106, 132, 166),
            boardLight: .init(217, 222, 229), boardDark: .init(125, 138, 154),
            lastMove: .init(106, 132, 166, 0.55), selected: .init(106, 132, 166, 0.65), moveDest: .init(28, 33, 40, 0.35)
        )
        case .rose: return PCPalette(
            bg: .init(248, 238, 240), surface: .init(255, 255, 255), surface3: .init(240, 222, 227),
            ink: .init(58, 24, 36), textSecondary: .init(122, 84, 96),
            accent: .init(160, 58, 92), accentLight: .init(206, 102, 136),
            boardLight: .init(246, 221, 227), boardDark: .init(201, 123, 146),
            lastMove: .init(160, 58, 92, 0.4), selected: .init(160, 58, 92, 0.5), moveDest: .init(58, 24, 36, 0.35)
        )
        case .midnight: return PCPalette(
            bg: .init(16, 21, 34), surface: .init(26, 32, 48), surface3: .init(36, 44, 64),
            ink: .init(232, 236, 244), textSecondary: .init(150, 160, 184),
            accent: .init(120, 150, 230), accentLight: .init(156, 182, 246),
            boardLight: .init(154, 168, 196), boardDark: .init(86, 101, 138),
            lastMove: .init(156, 182, 246, 0.5), selected: .init(156, 182, 246, 0.6), moveDest: .init(16, 21, 34, 0.4)
        )
        }
    }
}

struct RGBA {
    var r: Int, g: Int, b: Int
    var a: CGFloat = 1
    init(_ r: Int, _ g: Int, _ b: Int, _ a: CGFloat = 1) { self.r = r; self.g = g; self.b = b; self.a = a }
    var ui: UIColor { PC.rgb(r, g, b, a) }

    func mixed(with o: RGBA, _ t: Double) -> RGBA {
        func m(_ x: Int, _ y: Int) -> Int { Int((Double(x) * (1 - t) + Double(y) * t).rounded()) }
        return RGBA(m(r, o.r), m(g, o.g), m(b, o.b), a)
    }

    /// WCAG relative luminance.
    var luminance: Double {
        func lin(_ v: Int) -> Double {
            let c = Double(v) / 255
            return c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    }

    func contrast(with o: RGBA) -> Double {
        let hi = max(luminance, o.luminance), lo = min(luminance, o.luminance)
        return (hi + 0.05) / (lo + 0.05)
    }
}

struct PCPalette {
    var bg: RGBA, surface: RGBA, surface3: RGBA
    var ink: RGBA, textSecondary: RGBA
    var accent: RGBA, accentLight: RGBA
    var boardLight: RGBA, boardDark: RGBA
    var lastMove: RGBA, selected: RGBA, moveDest: RGBA

    /// The edge a primary button stands on: the accent darkened on dark pages,
    /// where `accent` itself is bright.
    var actionEdge: RGBA { bg.luminance < 0.2 ? accentLight.mixed(with: RGBA(0, 0, 0), 0.45) : accent }
    var surfaceEdge: RGBA { surface.mixed(with: ink, 0.2) }
    /// Dark or white, whichever has more contrast on the primary button.
    var onAction: RGBA {
        let dark = RGBA(26, 26, 26), white = RGBA(255, 255, 255)
        return accentLight.contrast(with: dark) >= accentLight.contrast(with: white) ? dark : white
    }
}

/// Piece sets bundled as `piece-<set>-wK` image sets (cburnett is the plain
/// `piece-wK`). Raw values are the web's ids (`PIECE_SETS`), written as-is to
/// `profiles.piece_set`. Licences: public/pieces/LICENSES.md.
enum PCPieceSet: String, CaseIterable, Identifiable {
    case cburnett, chessnut, rhosgfx, fantasy, celtic, spatial, sticker
    // The Lord of the Board story rewards (scripts/gen-story-pieces.py).
    case roughWooden = "rough-wooden"
    case chivalric, dallenhorn, ascendant, chaos

    var id: String { rawValue }

    /// `PIECE_SET_INFO[...].label`.
    var label: String {
        switch self {
        case .cburnett: "Classic"
        case .chessnut: "Chessnut"
        case .rhosgfx: "Vector"
        case .fantasy: "Fantasy"
        case .celtic: "Celtic"
        case .spatial: "Spatial"
        case .sticker: "Sticker"
        case .roughWooden: "Rough Wooden"
        case .chivalric: "Chivalric"
        case .dallenhorn: "Dallenhorn"
        case .ascendant: "Ascendant"
        case .chaos: "Planes of Chaos"
        }
    }

    /// Positions trained that unlock it (`REWARDS`); nil = free (cburnett), an achievement or the story.
    var unlockRung: Int? { Rewards.rung(.pieceSet(rawValue)) }

    func imageName(_ code: String) -> String {
        self == .cburnett ? "piece-\(code)" : "piece-\(rawValue)-\(code)"
    }
}

/// Observable face of `Appearance`: views that must redraw on a new pick read
/// `key` (the tab shell uses it as its `.id`, RootView for the colour scheme).
@MainActor
@Observable
final class LookModel {
    static let shared = LookModel()
    private(set) var key = "default|cburnett|"
    var forcedScheme: ColorScheme? { _ = key; return Appearance.forcedScheme }

    /// From the profile (`theme`, `piece_set`, `board_skin`); unknown ids fall back to the defaults.
    func apply(theme: String?, pieceSet: String?, boardSkin: String? = nil) {
        let t = theme.flatMap(PCTheme.init(rawValue:)) ?? .default
        let p = pieceSet.flatMap(PCPieceSet.init(rawValue:)) ?? .cburnett
        let b = boardSkin.flatMap(PCBoardSkin.init(rawValue:))
        let next = "\(t.rawValue)|\(p.rawValue)|\(b?.rawValue ?? "")"
        guard next != key else { return }
        Appearance.theme = t
        Appearance.pieceSet = p
        Appearance.boardSkin = b
        key = next
    }
}

/// The current look, read by `PC.*` and the board (set through `LookModel`).
enum Appearance {
    static var theme: PCTheme = .default
    static var pieceSet: PCPieceSet = .cburnett
    /// nil = the theme's own squares.
    static var boardSkin: PCBoardSkin?

    /// A token in the current theme; the default theme follows light/dark.
    static func color(_ token: KeyPath<PCPalette, RGBA>) -> Color {
        if theme == .default {
            let light = PCTheme.default.palette[keyPath: token].ui
            let dark = PCTheme.inverse.palette[keyPath: token].ui
            return Color(UIColor { $0.userInterfaceStyle == .dark ? dark : light })
        }
        return Color(theme.palette[keyPath: token].ui)
    }

    /// Dark page (inverse, midnight): status bar and system controls go light.
    static var forcedScheme: ColorScheme? {
        switch theme {
        case .default: nil
        case .inverse, .midnight: .dark
        default: .light
        }
    }

    /// Whether the player may pick it (client-checked, like the web's
    /// rewards, `itemAvailable`): free, the current pick, or unlocked by a
    /// rung, an achievement or the story (supporters have all but story items).
    static func unlocked(_ t: PCTheme, rewards: RewardState, current: String?) -> Bool {
        t.rawValue == current || Rewards.available(.theme(t.rawValue), rewards)
    }

    static func unlocked(_ s: PCPieceSet, rewards: RewardState, current: String?) -> Bool {
        s == .cburnett || s.rawValue == current || Rewards.available(.pieceSet(s.rawValue), rewards)
    }

    static func unlocked(_ b: PCBoardSkin, rewards: RewardState, current: String?) -> Bool {
        b.rawValue == current || Rewards.available(.board(b.rawValue), rewards)
    }
}

extension Color {
    /// "#2B4C7E" (the villains' own colours in roster.json).
    init(hex: String) {
        let v = UInt32(hex.drop { $0 == "#" }, radix: 16) ?? 0
        self.init(.sRGB, red: Double(v >> 16 & 255) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255)
    }
}
