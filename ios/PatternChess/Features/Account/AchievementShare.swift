import LinkPresentation
import SwiftUI
import UIKit

/// What an achievement share card says (`AchievementCardInput` on the web).
struct AchievementCardInput: Equatable, Identifiable {
    var id: String
    var title: String
    var description: String
    var categoryLabel: String
    /// The player's handle or first name: the card credits whoever earned it.
    var playerLabel: String?
    var flairTitle: String?
    var avatar: AvatarParts?
    /// "Only 4% of players have this"; nil when the rarity is unknown.
    var rarityLine: String?

    /// The card for `def`, credited to the signed-in player.
    @MainActor
    static func make(_ def: AchievementDef, profile: ProfileRow?, rarityPct: Double?) -> AchievementCardInput {
        let first = profile?.displayName?.split(whereSeparator: \.isWhitespace).first.map(String.init)
        let label = [profile?.lichessUsername, profile?.chesscomUsername, first]
            .compactMap { $0 }
            .first { !$0.isEmpty }
        return AchievementCardInput(
            id: def.id,
            title: def.title,
            description: def.description,
            categoryLabel: def.category.label,
            playerLabel: label,
            flairTitle: Flair.byId(profile?.flair)?.title,
            avatar: profile.map { Avatar.resolve($0.avatar, seed: $0.id) },
            rarityLine: rarityLine(rarityPct)
        )
    }

    /// `shareRarity`: "Only 3% of players have this" under 5%, else "40% of players have this".
    static func rarityLine(_ pct: Double?) -> String? {
        guard let pct, let label = Achievements.rarityLabel(pct) else { return nil }
        return "\(pct < Achievements.rarePct ? "Only " : "")\(label) have this"
    }

    var shareText: String { "I unlocked \"\(title)\" on PatternChess." }
}

/// The 1200×630 "Achievement unlocked" card, laid out like the web's
/// `renderAchievementCard` (src/share/achievementCard.ts): an ink panel with the
/// brand mark, the title and what it took, how rare it is, who earned it, and
/// the PatternChess footer. Fixed colours and sizes: it is an image, not UI.
struct AchievementShareCard: View {
    var input: AchievementCardInput

    static let size = CGSize(width: 1200, height: 630)
    private static let footer: CGFloat = 90
    private static let ink = Color(red: 26 / 255, green: 26 / 255, blue: 26 / 255)
    private static let paper = Color(red: 244 / 255, green: 244 / 255, blue: 240 / 255)

    private static func inter(_ size: CGFloat, bold: Bool) -> Font {
        .custom(bold ? "Inter-Bold" : "Inter-Regular", fixedSize: size)
    }
    private static func mono(_ size: CGFloat) -> Font { .custom("JetBrainsMono-Bold", fixedSize: size) }

    var body: some View {
        let panel = Self.size.height - Self.footer
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                brandPanel(panel)
                copy
                    .padding(.horizontal, 64)
                    .frame(width: Self.size.width - panel, height: panel, alignment: .topLeading)
            }
            footerBar
        }
        .frame(width: Self.size.width, height: Self.size.height)
        .background(Self.paper)
        .environment(\.colorScheme, .light)
    }

    private func brandPanel(_ side: CGFloat) -> some View {
        Canvas { ctx, size in
            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Self.ink))
            let cell = size.width / 8
            for r in 0..<8 { for c in 0..<8 where (r + c) % 2 == 0 {
                ctx.fill(Path(CGRect(x: CGFloat(c) * cell, y: CGFloat(r) * cell, width: cell, height: cell)),
                         with: .color(Self.paper.opacity(0.05)))
            } }
        }
        .frame(width: side, height: side)
        .overlay {
            Image("brand-mark-light").resizable().scaledToFit().frame(width: side * 0.6, height: side * 0.6)
        }
    }

    private var copy: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("ACHIEVEMENT UNLOCKED")
                .font(Self.mono(26)).foregroundStyle(PC.goldDark)
                .padding(.top, 104)
            Text(input.title)
                .font(Self.inter(76, bold: true)).foregroundStyle(Self.ink)
                .lineLimit(2).minimumScaleFactor(0.6)
                .lineSpacing(4)
                .padding(.top, 22)
            Text(input.description)
                .font(Self.inter(32, bold: false)).foregroundStyle(Self.ink.opacity(0.85))
                .lineLimit(input.rarityLine == nil ? 3 : 2)
                .lineSpacing(8)
                .padding(.top, 18)
            if let rarity = input.rarityLine {
                Text(rarity.uppercased())
                    .font(Self.mono(26)).foregroundStyle(PC.goldDark)
                    .padding(.top, 14)
            }
            Spacer(minLength: 12)
            Rectangle().fill(Self.ink).frame(width: 60, height: 4)
            HStack(spacing: 18) {
                if let avatar = input.avatar {
                    PixelAvatar(parts: avatar, size: 56)
                        .padding(2)
                        .background(Self.ink)
                }
                Text(credit.uppercased())
                    .font(Self.mono(24)).foregroundStyle(Self.ink)
                    .lineLimit(1).minimumScaleFactor(0.6)
                Spacer(minLength: 12)
                if hasCredit {
                    Text(input.categoryLabel.uppercased())
                        .font(Self.mono(24)).foregroundStyle(PC.goldLight)
                        .lineLimit(1)
                }
            }
            .padding(.top, 14)
            .padding(.bottom, 28)
        }
    }

    private var hasCredit: Bool { input.playerLabel != nil || input.flairTitle != nil }

    /// "ELLIOT · TACTICIAN", or the category when nobody is named.
    private var credit: String {
        let who = [input.playerLabel, input.flairTitle].compactMap { $0 }.joined(separator: " · ")
        return who.isEmpty ? input.categoryLabel : who
    }

    private var footerBar: some View {
        let h = Self.footer, pad = h * 0.25
        return HStack(spacing: pad * 0.6) {
            Image("brand-mark-light").resizable().scaledToFit().frame(width: h - pad * 2, height: h - pad * 2)
            Text("PATTERNCHESS").font(Self.mono((h * 0.34).rounded())).foregroundStyle(Self.paper)
            Spacer(minLength: 8)
            Text("TRAIN YOUR BLUNDERS · PATTERNCHESS.COM")
                .font(Self.mono((h * 0.28).rounded())).foregroundStyle(PC.goldLight)
        }
        .padding(.horizontal, pad)
        .frame(width: Self.size.width, height: h)
        .background(Self.ink)
    }
}

enum AchievementShare {
    /// The card as a PNG-ready image (2400×1260: crisp on retina and in feeds).
    @MainActor
    static func image(_ input: AchievementCardInput) -> UIImage? {
        let renderer = ImageRenderer(content: AchievementShareCard(input: input))
        renderer.proposedSize = ProposedViewSize(AchievementShareCard.size)
        renderer.scale = 2
        return renderer.uiImage
    }

    /// The invite link that goes with every share, so a friend who joins
    /// credits the sharer (`inviteUrl`).
    @MainActor
    static func inviteURL(_ profile: ProfileRow?) -> URL {
        if let code = profile?.referralCode, !code.isEmpty, let url = URL(string: "https://patternchess.com/?ref=\(code)") {
            return url
        }
        return APIConfig.siteURL
    }
}

/// "Share this achievement": the card as it will be shared, then the system
/// share sheet (image, a line of text and the invite link). Sharing counts
/// toward the share achievements, like `recordShare` on the web.
struct AchievementShareSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    var input: AchievementCardInput
    @State private var image: UIImage?
    @State private var shared = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("Share this achievement").font(PCFont.headingMD).foregroundStyle(PC.ink)
                Spacer()
                Button { dismiss() } label: { Glyph(.close, size: 18).frame(width: PC.tap, height: PC.tap) }
                    .buttonStyle(PCRowButtonStyle())
                    .accessibilityLabel("Close")
                    .accessibilityIdentifier("achievement-share-close")
            }
            Group {
                if let image {
                    Image(uiImage: image).resizable().scaledToFit()
                } else {
                    Rectangle().fill(PC.surface3)
                        .aspectRatio(AchievementShareCard.size.width / AchievementShareCard.size.height, contentMode: .fit)
                        .overlay { PCLoader(size: 28) }
                }
            }
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .accessibilityLabel("Achievement card: \(input.title)")
            .accessibilityIdentifier("achievement-share-preview")
            Text(shared ? "Shared. Thanks for spreading the word." : "Your invite link goes with it, so friends who join count as yours.")
                .font(PCFont.small).foregroundStyle(PC.ink)
                .fixedSize(horizontal: false, vertical: true)
            Button { share() } label: { GlyphLabel("Share", .share) }
                .buttonStyle(.pcPrimary)
                .disabled(image == nil)
                .accessibilityIdentifier("achievement-share-go")
            Spacer(minLength: 0)
        }
        .padding(PC.gutter)
        .background(PC.bg.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .task(id: input) { image = AchievementShare.image(input) }
    }

    private func share() {
        guard let image else { return }
        Haptics.select()
        let url = AchievementShare.inviteURL(app.profile)
        let card = ShareImageItem(image: image, title: input.shareText)
        SharePresenter.present(items: [card, input.shareText, url]) { completed in
            guard completed else { return }
            shared = true
            Haptics.success()
            Analytics.capture("achievement_shared", ["achievement": input.id])
            Task {
                try? await API.incrementShares()
                await app.reloadProfile()
                if let p = app.profile { AchievementsModel.shared.refreshProfileMetrics(p) }
            }
        }
    }
}

/// The card as the share sheet's lead item, so its header previews the card
/// (with the line we share) instead of the invite link's page.
final class ShareImageItem: NSObject, UIActivityItemSource {
    let image: UIImage
    let title: String

    init(image: UIImage, title: String) {
        self.image = image
        self.title = title
    }

    func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any { image }

    func activityViewController(_ controller: UIActivityViewController, itemForActivityType type: UIActivity.ActivityType?) -> Any? { image }

    func activityViewControllerLinkMetadata(_ controller: UIActivityViewController) -> LPLinkMetadata? {
        let meta = LPLinkMetadata()
        meta.title = title
        meta.imageProvider = NSItemProvider(object: image)
        meta.iconProvider = NSItemProvider(object: image)
        return meta
    }
}
