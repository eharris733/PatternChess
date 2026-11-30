import SwiftUI
import UIKit

/// PatternChess brand tokens (src/styles/themes.css: `default` = paper for
/// light mode, `inverse` = ink for dark mode). Feedback colours stay constant
/// across appearances, like tailwind.config.ts.
enum PC {
    static func rgb(_ r: Int, _ g: Int, _ b: Int, _ a: CGFloat = 1) -> UIColor {
        UIColor(red: CGFloat(r) / 255, green: CGFloat(g) / 255, blue: CGFloat(b) / 255, alpha: a)
    }

    static func dynamic(_ light: UIColor, _ dark: UIColor) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? dark : light })
    }

    // Theme tokens (Themes.swift): the profile's theme, the default one
    // following light/dark.
    static var bg: Color { Appearance.color(\.bg) }
    static var surface: Color { Appearance.color(\.surface) }
    static var surface3: Color { Appearance.color(\.surface3) }
    /// `--text-primary`: all copy, borders and the hard card shadow.
    static var ink: Color { Appearance.color(\.ink) }
    /// Inverted ink (text on an ink fill).
    static var paper: Color { Appearance.color(\.bg) }
    static var textSecondary: Color { Appearance.color(\.textSecondary) }
    static var accent: Color { Appearance.color(\.accent) }
    static var accentLight: Color { Appearance.color(\.accentLight) }
    /// Brand gold never changes (BrandMark).
    static let goldLight = Color(rgb(196, 155, 42))
    static let goldDark = Color(rgb(139, 105, 20))

    static let correct = Color(rgb(31, 122, 31))
    static let incorrect = Color(rgb(196, 40, 32))
    static let mistake = Color(rgb(181, 131, 0))
    static let inaccuracy = Color(rgb(26, 107, 184))

    // Board: the theme's squares (the default theme keeps the classic
    // Lichess brown in both appearances, like the web).
    static var boardLight: Color { Color(board.boardLight.ui) }
    static var boardDark: Color { Color(board.boardDark.ui) }
    static var boardLastMove: Color { Color(board.lastMove.ui) }
    static var boardSelected: Color { Color(board.selected.ui) }
    static var boardMoveDest: Color { Color(board.moveDest.ui) }
    private static var board: PCPalette { Appearance.theme.palette }
    static let boardCheck = Color(rgb(196, 40, 32, 0.6))

    static let border: CGFloat = 1.5
    static let shadowOffset: CGFloat = 3
    static let corner: CGFloat = 0
}

// MARK: - Type

/// Inter for headings and copy (semibold, sentence case); JetBrains Mono for
/// numbers, evals, SAN, buttons, pills and tabs (CLAUDE.md "Type + copy").
enum PCFont {
    static func inter(_ size: CGFloat, _ weight: Font.Weight = .regular, relativeTo style: Font.TextStyle = .body) -> Font {
        let name: String
        switch weight {
        case .bold, .heavy, .black: name = "Inter-Bold"
        case .semibold: name = "Inter-SemiBold"
        case .medium: name = "Inter-Medium"
        default: name = "Inter-Regular"
        }
        return .custom(name, size: size, relativeTo: style)
    }

    static func mono(_ size: CGFloat, _ weight: Font.Weight = .regular, relativeTo style: Font.TextStyle = .body) -> Font {
        let name: String
        switch weight {
        case .semibold, .bold, .heavy, .black: name = "JetBrainsMono-SemiBold"
        case .medium: name = "JetBrainsMono-Medium"
        default: name = "JetBrainsMono-Regular"
        }
        return .custom(name, size: size, relativeTo: style)
    }

    static let headingXL = inter(28, .semibold, relativeTo: .largeTitle)
    static let headingLG = inter(22, .semibold, relativeTo: .title)
    static let headingMD = inter(17, .semibold, relativeTo: .headline)
    static let label = inter(13, .semibold, relativeTo: .subheadline)
    static let body = inter(15, .regular, relativeTo: .body)
    static let small = inter(13, .regular, relativeTo: .footnote)
    static let number = mono(28, .semibold, relativeTo: .title)
    static let button = mono(14, .semibold, relativeTo: .callout)
    static let pill = mono(11, .medium, relativeTo: .caption)
}

// MARK: - Card

/// The site look: surface fill, ink border, hard offset shadow.
struct PCCardModifier: ViewModifier {
    var padding: CGFloat = 16
    var fill: Color = PC.surface
    var shadow: Bool = true

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(fill)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(
                Rectangle().fill(PC.ink)
                    .offset(x: shadow ? PC.shadowOffset : 0, y: shadow ? PC.shadowOffset : 0)
            )
            .padding(.trailing, shadow ? PC.shadowOffset : 0)
            .padding(.bottom, shadow ? PC.shadowOffset : 0)
    }
}

extension View {
    func pcCard(padding: CGFloat = 16, fill: Color = PC.surface, shadow: Bool = true) -> some View {
        modifier(PCCardModifier(padding: padding, fill: fill, shadow: shadow))
    }
}

// MARK: - Buttons

struct PCButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary, ink, plain }
    var kind: Kind = .primary
    var fullWidth = true
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        let fill: Color
        let fg: Color
        switch kind {
        // `.btn-primary`: gold-dark (= the theme's accent) with page-colour
        // text, so a dark theme's light gold gets dark text, not white.
        case .primary: fill = PC.accent; fg = PC.paper
        case .secondary: fill = PC.surface; fg = PC.ink
        case .ink: fill = PC.ink; fg = PC.paper
        case .plain: fill = .clear; fg = PC.ink
        }
        let hasShadow = kind == .primary || kind == .ink
        return configuration.label
            .font(PCFont.button)
            .foregroundStyle(fg)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.vertical, 13)
            .padding(.horizontal, 16)
            .frame(maxWidth: fullWidth ? .infinity : nil)
            .background(fill)
            .overlay(Rectangle().strokeBorder(kind == .plain ? .clear : PC.ink, lineWidth: PC.border))
            .background(
                Rectangle().fill(PC.ink)
                    .offset(x: hasShadow && !pressed ? PC.shadowOffset : 0, y: hasShadow && !pressed ? PC.shadowOffset : 0)
            )
            .offset(x: hasShadow && pressed ? PC.shadowOffset - 1 : 0, y: hasShadow && pressed ? PC.shadowOffset - 1 : 0)
            .opacity(isEnabled ? 1 : 0.45)
            .contentShape(Rectangle())
    }
}

extension ButtonStyle where Self == PCButtonStyle {
    static var pcPrimary: PCButtonStyle { PCButtonStyle(kind: .primary) }
    static var pcSecondary: PCButtonStyle { PCButtonStyle(kind: .secondary) }
    static var pcInk: PCButtonStyle { PCButtonStyle(kind: .ink) }
    static func pc(_ kind: PCButtonStyle.Kind, fullWidth: Bool = true) -> PCButtonStyle {
        PCButtonStyle(kind: kind, fullWidth: fullWidth)
    }
}

// MARK: - Small pieces

/// Mono pill (SR bucket, kind, motif, lock).
struct Pill: View {
    var text: String
    var systemImage: String? = nil
    var fill: Color = PC.surface3
    var fg: Color = PC.ink

    var body: some View {
        HStack(spacing: 4) {
            if let systemImage { Image(systemName: systemImage).font(.system(size: 9, weight: .bold)) }
            Text(text)
        }
        .font(PCFont.pill)
        .foregroundStyle(fg)
        .padding(.horizontal, 7)
        .padding(.vertical, 3)
        .background(fill)
        .overlay(Rectangle().strokeBorder(PC.ink.opacity(0.8), lineWidth: 1))
    }
}

/// Lock badge for supporter / daily-limit gates (Chessigma's "Locked" tag).
struct LockBadge: View {
    var text = "Locked"
    var body: some View {
        Pill(text: text, systemImage: "lock.fill", fill: PC.accentLight, fg: PC.ink)
    }
}

/// Four rungs of the SR ladder (`MasteryDots` on the web).
struct MasteryDots: View {
    var filled: Int
    var total: Int = 4
    var failed = false

    var body: some View {
        HStack(spacing: 4) {
            ForEach(0..<total, id: \.self) { i in
                Rectangle()
                    .fill(i < filled ? (failed ? PC.incorrect : PC.accent) : Color.clear)
                    .frame(width: 9, height: 9)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
            }
        }
        .accessibilityElement()
        .accessibilityLabel("Mastery \(min(filled, total)) of \(total)")
    }
}

/// Thin horizontal progress bar with an ink outline.
struct PCProgressBar: View {
    var value: Double // 0...1
    var tint: Color = PC.accent
    var height: CGFloat = 8

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Rectangle().fill(PC.surface3)
                Rectangle().fill(tint).frame(width: max(0, min(1, value)) * geo.size.width)
            }
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
        }
        .frame(height: height)
    }
}

/// The PatternChess mark (from BrandLogo.tsx), ink adapting to appearance.
struct BrandMark: View {
    @Environment(\.colorScheme) private var scheme
    var size: CGFloat = 28
    var body: some View {
        Image(scheme == .dark ? "brand-mark-light" : "brand-mark")
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .accessibilityLabel("PatternChess")
    }
}

/// "Pattern" + italic gold "Chess", as on the site's lockup.
struct BrandLockup: View {
    var size: CGFloat = 22
    var body: some View {
        HStack(spacing: 6) {
            BrandMark(size: size * 1.2)
            (Text("Pattern").foregroundColor(PC.ink) + Text("Chess").italic().foregroundColor(PC.goldLight))
                .font(.custom("Georgia", size: size))
        }
    }
}

/// Section label above a group of cards.
struct SectionLabel: View {
    var text: String
    var body: some View {
        Text(text)
            .font(PCFont.label)
            .foregroundStyle(PC.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension View {
    /// Page background for every screen.
    func pcScreen() -> some View {
        background(PC.bg.ignoresSafeArea())
    }
}
