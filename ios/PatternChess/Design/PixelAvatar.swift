import SwiftUI

/// A pixel avatar (Core/Avatar.swift), drawn as crisp squares: no smoothing
/// between pixels at any size, like the web's `shape-rendering: crispEdges`.
struct PixelAvatar: View {
    var parts: AvatarParts
    var size: CGFloat
    /// An ink outline (the profile header and the builder's preview).
    var bordered = false

    var body: some View {
        let runs = Avatar.runs(parts)
        Canvas { context, canvasSize in
            let unit = canvasSize.width / CGFloat(Avatar.grid)
            for r in runs {
                // Snap to whole points so neighbouring runs meet with no seam.
                let x0 = (CGFloat(r.x) * unit).rounded(.down)
                let x1 = (CGFloat(r.x + r.w) * unit).rounded(.up)
                let y0 = (CGFloat(r.y) * unit).rounded(.down)
                let y1 = (CGFloat(r.y + 1) * unit).rounded(.up)
                let rect = CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
                context.fill(Path(rect), with: .color(Color(hex: r.color)), style: FillStyle(antialiased: false))
            }
        }
        .frame(width: size, height: size)
        .overlay { if bordered { Rectangle().strokeBorder(PC.ink, lineWidth: PC.border) } }
        .accessibilityHidden(true)
    }
}

/// The signed-in player's avatar: their own, or the default generated from their id.
struct MyAvatar: View {
    @Environment(AppModel.self) private var app
    var size: CGFloat
    var bordered = false

    var body: some View {
        let parts = Avatar.resolve(app.profile?.avatar, seed: app.profile?.id ?? "player")
        // One knight = your avatar: the face you made, in the gear you show.
        if app.gold.on, app.gold.journey != nil {
            KnightBust(parts: parts, loadout: app.gold.shown, baron: app.isSupporter, size: size)
        } else {
            PixelAvatar(parts: parts, size: size, bordered: bordered)
        }
    }
}

/// A chosen flair as a small pill (`FlairBadge`). Renders nothing for unknown ids.
struct FlairBadge: View {
    var flair: String?
    var compact = false

    var body: some View {
        if let def = Flair.byId(flair) {
            HStack(spacing: 4) {
                Icon(def.icon.pcIcon, size: compact ? 13 : 16)
                Text(def.title).lineLimit(1)
            }
            .font(PCFont.mono(compact ? 12 : 13, .semibold, relativeTo: .caption))
            .foregroundStyle(def.tone.color)
            .padding(.horizontal, compact ? 5 : 7)
            .padding(.vertical, compact ? 1 : 3)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(def.tone.color, lineWidth: PC.hairline))
            .fixedSize()
            .accessibilityLabel("Flair: \(def.title)")
        }
    }
}

extension FlairIcon {
    var pcIcon: PCIcon {
        switch self {
        case .flame: .streak
        case .calendar: .calendar
        case .clock: .clock
        case .opening: .openings
        case .endgame: .endgames
        case .trophy: .achievement
        case .heart: .supporter
        case .portal: .portal
        }
    }
}

extension FlairTone {
    /// `FLAIR_TONE_CLASS`, as text-safe colours on light and dark pages.
    var color: Color {
        switch self {
        case .gold: PC.dynamic(PC.rgb(139, 105, 20), PC.rgb(228, 184, 66))
        case .accent: PC.accent
        case .correct: PC.correctText
        case .inaccuracy: PC.inaccuracyText
        case .mistake: PC.mistakeText
        }
    }
}
