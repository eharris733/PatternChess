import SwiftUI

/// The app's icons (ios/BRAND.md "Icons"), drawn by scripts/ios/make-icons.mjs.
/// Each picture has one meaning. Never use an SF Symbol or an emoji instead:
/// add a drawing to the script.
enum PCIcon: String, CaseIterable {
    // Tabs and activities
    case today, train, play, insights, games
    case openings, endgames, ahead, review, leaderboard, blunder, lesson
    // Streak and rewards
    case streak
    case streakOff = "streak-off"
    case freeze, supporter, medal
    // Achievements and flair
    case achievement, calendar, clock, portal
    // Feedback and states
    case hint, correct, wrong, clean, offline, lock, mail
    // Game facts
    case rapid, blitz, bullet, middlegame, mate
    // Account
    case theme, pieces, account

    var assetName: String { "icon-\(rawValue)" }
}

/// One-colour controls, tinted by `foregroundStyle`.
enum PCGlyph: String, CaseIterable {
    case close, back, forward, up, down, arrow, check, plus, first, last
    case lock, undo, flag, retry, trash, bulb, mail, globe, shield, doc, code
    case sound, moon, user, eye, mistake, signout, play, share

    var assetName: String { "glyph-\(rawValue)" }
}

/// A full-colour icon. Decorative: the text beside it carries the meaning.
struct Icon: View {
    var icon: PCIcon
    var size: CGFloat

    init(_ icon: PCIcon, size: CGFloat = 32) {
        self.icon = icon
        self.size = size
    }

    var body: some View {
        Image(icon.assetName)
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

struct Glyph: View {
    var glyph: PCGlyph
    var size: CGFloat

    init(_ glyph: PCGlyph, size: CGFloat = 16) {
        self.glyph = glyph
        self.size = size
    }

    var body: some View {
        Image(glyph.assetName)
            .renderingMode(.template)
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

/// A button label with a glyph in front (in place of `Label(_:systemImage:)`).
struct GlyphLabel: View {
    var text: String
    var glyph: PCGlyph
    var size: CGFloat

    init(_ text: String, _ glyph: PCGlyph, size: CGFloat = 15) {
        self.text = text
        self.glyph = glyph
        self.size = size
    }

    var body: some View {
        HStack(spacing: 7) {
            Glyph(glyph, size: size)
            Text(text)
        }
    }
}
