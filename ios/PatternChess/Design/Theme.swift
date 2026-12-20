import SwiftUI
import UIKit

/// PatternChess brand tokens (src/styles/themes.css: `default` = paper for
/// light mode, `inverse` = ink for dark mode). The rules are in ios/BRAND.md.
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
    /// The hard shadow: ink on light pages, a quieter grey on dark ones.
    static var shadow: Color {
        let ink = UIColor(ink)
        return Color(UIColor { $0.userInterfaceStyle == .dark ? rgb(96, 94, 88) : ink.resolvedColor(with: $0) })
    }
    /// Inverted ink (text on an ink fill).
    static var paper: Color { Appearance.color(\.bg) }
    static var textSecondary: Color { Appearance.color(\.textSecondary) }
    static var accent: Color { Appearance.color(\.accent) }
    static var accentLight: Color { Appearance.color(\.accentLight) }
    /// The primary button: the theme's bright accent on its darker one, with
    /// whichever of dark and white reads better on top.
    static var action: Color { Appearance.color(\.accentLight) }
    static var actionEdge: Color { Appearance.color(\.actionEdge) }
    static var onAction: Color { Appearance.color(\.onAction) }
    /// Dark ink in every theme: text and checks on gold, icon outlines.
    static let inkFixed = Color(rgb(26, 26, 26))
    /// Brand gold never changes (BrandMark).
    static let goldLight = Color(rgb(196, 155, 42))
    static let goldDark = Color(rgb(139, 105, 20))

    // Feedback as a fill (white on top), the same in every theme.
    static let correct = Color(rgb(31, 122, 31))
    static let incorrect = Color(rgb(196, 40, 32))
    static let mistake = Color(rgb(181, 131, 0))
    static let inaccuracy = Color(rgb(26, 107, 184))
    // Feedback as text or a thin line: lighter on dark pages, so it stays
    // above 4.5:1 on both.
    static var correctText: Color { dynamic(rgb(31, 122, 31), rgb(110, 201, 122)) }
    static var incorrectText: Color { dynamic(rgb(196, 40, 32), rgb(255, 138, 128)) }
    static var mistakeText: Color { dynamic(rgb(133, 95, 0), rgb(236, 192, 78)) }
    static var inaccuracyText: Color { dynamic(rgb(26, 107, 184), rgb(122, 184, 240)) }

    // Board: the theme's squares (the default theme keeps the classic
    // Lichess brown in both appearances, like the web).
    static var boardLight: Color { Color((Appearance.boardSkin?.light ?? board.boardLight).ui) }
    static var boardDark: Color { Color((Appearance.boardSkin?.dark ?? board.boardDark).ui) }
    static var boardLastMove: Color { Color((Appearance.boardSkin?.lastMove ?? board.lastMove).ui) }
    static var boardSelected: Color { Color((Appearance.boardSkin?.selected ?? board.selected).ui) }
    static var boardMoveDest: Color { Color((Appearance.boardSkin?.moveDest ?? board.moveDest).ui) }
    private static var board: PCPalette { Appearance.theme.palette }
    static let boardCheck = Color(rgb(196, 40, 32, 0.6))

    static let border: CGFloat = 2
    /// Rules inside a card and the outline of small parts (dots, chips).
    static let hairline: CGFloat = 1.5
    static let shadowOffset: CGFloat = 4
    /// How far a button stands up, and sinks when pressed.
    static let depth: CGFloat = 7
    /// Smallest tap target.
    static let tap: CGFloat = 44
    static let gutter: CGFloat = 16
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
        case .bold, .heavy, .black: name = "JetBrainsMono-Bold"
        case .semibold: name = "JetBrainsMono-SemiBold"
        case .medium: name = "JetBrainsMono-Medium"
        default: name = "JetBrainsMono-Regular"
        }
        return .custom(name, size: size, relativeTo: style)
    }

    static let display = inter(32, .bold, relativeTo: .largeTitle)
    static let headingXL = inter(28, .bold, relativeTo: .largeTitle)
    static let headingLG = inter(22, .bold, relativeTo: .title)
    static let headingMD = inter(18, .bold, relativeTo: .headline)
    static let label = inter(14, .semibold, relativeTo: .subheadline)
    static let body = inter(16, .regular, relativeTo: .body)
    static let bodyStrong = inter(16, .semibold, relativeTo: .body)
    static let small = inter(14, .regular, relativeTo: .footnote)
    static let number = mono(30, .bold, relativeTo: .title)
    static let button = mono(17, .bold, relativeTo: .callout)
    static let pill = mono(12, .bold, relativeTo: .caption)
}

// MARK: - Card

/// Surface fill and an ink outline. `shadow` adds the site's hard offset
/// shadow: for the one card a screen is about. Tappable cards use
/// `PCCardButtonStyle`, which has the shadow and sinks into it.
struct PCCardModifier: ViewModifier {
    var padding: CGFloat = 16
    var fill: Color = PC.surface
    var shadow: Bool = false

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(fill)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .background(
                Rectangle().fill(PC.shadow)
                    .offset(x: shadow ? PC.shadowOffset : 0, y: shadow ? PC.shadowOffset : 0)
            )
            .padding(.trailing, shadow ? PC.shadowOffset : 0)
            .padding(.bottom, shadow ? PC.shadowOffset : 0)
    }
}

extension View {
    func pcCard(padding: CGFloat = 16, fill: Color = PC.surface, shadow: Bool = false) -> some View {
        modifier(PCCardModifier(padding: padding, fill: fill, shadow: shadow))
    }
}

/// A card you can tap: it stands on its hard shadow and sinks into it.
struct PCCardButtonStyle: ButtonStyle {
    var padding: CGFloat = 16
    var fill: Color = PC.surface

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        return configuration.label
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(fill)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .offset(x: pressed ? PC.shadowOffset : 0, y: pressed ? PC.shadowOffset : 0)
            .background(Rectangle().fill(PC.shadow).offset(x: PC.shadowOffset, y: PC.shadowOffset))
            .padding(.trailing, PC.shadowOffset)
            .padding(.bottom, PC.shadowOffset)
            .contentShape(Rectangle())
            .animation(.easeOut(duration: 0.08), value: pressed)
            .pressHaptic(pressed)
    }
}

extension ButtonStyle where Self == PCCardButtonStyle {
    static func pcCard(padding: CGFloat = 16, fill: Color = PC.surface) -> PCCardButtonStyle {
        PCCardButtonStyle(padding: padding, fill: fill)
    }
}

/// A tappable row that nudges on press and never fades (`.plain` dims its
/// label while pressed or disabled, which reads as washed-out text).
struct PCRowButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .offset(x: configuration.isPressed ? 1 : 0, y: configuration.isPressed ? 1 : 0)
            .pressHaptic(configuration.isPressed)
    }
}

private struct PressHaptic: ViewModifier {
    var pressed: Bool
    func body(content: Content) -> some View {
        content.onChange(of: pressed) { _, down in if down { Haptics.tap() } }
    }
}

private extension View {
    func pressHaptic(_ pressed: Bool) -> some View { modifier(PressHaptic(pressed: pressed)) }
}

// MARK: - Buttons

/// A key standing on its own edge: the face sinks into the edge when pressed.
/// One `.primary` per screen; everything else is `.secondary` or `.plain`.
struct PCButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary, ink, danger, plain }
    var kind: Kind = .primary
    var fullWidth = true
    /// Shorter, for a button inside a card.
    var compact = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed && kind != .plain
        let depth: CGFloat = kind == .plain ? 0 : compact ? 5 : PC.depth
        return configuration.label
            .font(compact ? PCFont.mono(14, .bold, relativeTo: .callout) : PCFont.button)
            .textCase(.uppercase)
            .foregroundStyle(isEnabled ? fg : PC.ink.opacity(0.55))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .padding(.horizontal, compact ? 12 : 16)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: compact ? 40 : 50)
            .background(isEnabled ? face : PC.surface3)
            .overlay(Rectangle().strokeBorder(kind == .plain ? .clear : line, lineWidth: PC.border))
            .offset(y: pressed ? depth - 1 : 0)
            .padding(.bottom, depth)
            .background {
                if kind != .plain {
                    Rectangle().fill(isEnabled ? edge : PC.surface3)
                        .overlay(Rectangle().strokeBorder(line, lineWidth: PC.border))
                        .padding(.top, depth)
                }
            }
            .opacity(kind == .plain && configuration.isPressed ? 0.6 : 1)
            .contentShape(Rectangle())
            .animation(.easeOut(duration: 0.06), value: pressed)
            .pressHaptic(configuration.isPressed)
    }

    private var line: Color { isEnabled ? PC.ink : PC.ink.opacity(0.45) }

    private var face: Color {
        switch kind {
        case .primary: PC.action
        case .secondary: PC.surface
        case .ink: PC.ink
        case .danger: PC.incorrect
        case .plain: .clear
        }
    }

    private var edge: Color {
        switch kind {
        case .primary: PC.actionEdge
        case .secondary: Appearance.color(\.surfaceEdge)
        case .ink: PC.textSecondary
        case .danger: Color(PC.rgb(128, 22, 18))
        case .plain: .clear
        }
    }

    private var fg: Color {
        switch kind {
        case .primary: PC.onAction
        case .secondary, .plain: PC.ink
        case .ink: PC.paper
        case .danger: .white
        }
    }
}

extension ButtonStyle where Self == PCButtonStyle {
    static var pcPrimary: PCButtonStyle { PCButtonStyle(kind: .primary) }
    static var pcSecondary: PCButtonStyle { PCButtonStyle(kind: .secondary) }
    static var pcInk: PCButtonStyle { PCButtonStyle(kind: .ink) }
    static func pc(_ kind: PCButtonStyle.Kind, fullWidth: Bool = true, compact: Bool = false) -> PCButtonStyle {
        PCButtonStyle(kind: kind, fullWidth: fullWidth, compact: compact)
    }
}

// MARK: - Small pieces

/// Mono pill (SR bucket, kind, motif, lock).
struct Pill: View {
    var text: String
    var glyph: PCGlyph? = nil
    var fill: Color = PC.surface3
    var fg: Color = PC.ink

    var body: some View {
        HStack(spacing: 4) {
            if let glyph { Glyph(glyph, size: 11) }
            Text(text).lineLimit(1)
        }
        .font(PCFont.pill)
        .foregroundStyle(fg)
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(fill)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
    }
}

/// Lock badge for supporter / daily-limit gates.
struct LockBadge: View {
    var text = "Locked"
    var body: some View {
        Pill(text: text, glyph: .lock, fill: PC.action, fg: PC.onAction)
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
                    .fill(i < filled ? (failed ? PC.incorrect : PC.action) : PC.surface)
                    .frame(width: 12, height: 12)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
            }
        }
        .accessibilityElement()
        .accessibilityLabel("Mastery \(min(filled, total)) of \(total)")
    }
}

/// Horizontal progress bar with an ink outline.
struct PCProgressBar: View {
    var value: Double // 0...1
    var tint: Color = PC.action
    var height: CGFloat = 14

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Rectangle().fill(PC.surface3)
                Rectangle().fill(tint).frame(width: max(0, min(1, value)) * geo.size.width)
            }
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .animation(.easeOut(duration: 0.3), value: value)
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
            .font(PCFont.headingMD)
            .foregroundStyle(PC.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

extension View {
    /// Page background for every screen.
    func pcScreen() -> some View {
        background(PC.bg.ignoresSafeArea())
    }
}
