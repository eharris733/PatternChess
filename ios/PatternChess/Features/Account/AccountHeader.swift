import SwiftUI

/// The top of the account sheet, like the web's /profile header: your pixel
/// avatar (tap to edit), name, flair (or "Choose flair"), the achievements
/// trophy with its unseen badge, and your rank.
struct AccountHeader: View {
    @Environment(AppModel.self) private var app
    @Environment(AuthStore.self) private var auth
    @Environment(AppRouter.self) private var router
    @State private var achievements = AchievementsModel.shared
    var open: (AccountPage?) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 14) {
                Button { open(.avatar) } label: {
                    MyAvatar(size: 64, bordered: true)
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel("Your avatar")
                .accessibilityHint("Opens the avatar builder")
                .accessibilityIdentifier("account-avatar")
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        ChessTitle(title: app.profile?.chessTitle, size: 19)
                        Text(app.profile?.displayName ?? "Player")
                            .font(PCFont.headingLG)
                            .lineLimit(2)
                            .minimumScaleFactor(0.8)
                        if app.isSupporter { Icon(.supporter, size: 22) }
                    }
                    if let email = auth.user?.email, !SessionUser.isPlaceholderEmail(email) { Text(email).font(PCFont.small).lineLimit(1).truncationMode(.middle) }
                    flairButton
                }
                Spacer(minLength: 0)
                trophy
            }
            if app.gold.on {
                Button { router.openJourney() } label: { RankPanel() }
                    .buttonStyle(PCRowButtonStyle())
                    .accessibilityHint("Opens your knight's journey")
            } else if let mastered = achievements.mastered { RankBadge(mastered: mastered) }
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }

    @ViewBuilder private var flairButton: some View {
        Button { open(.flair) } label: {
            if Flair.byId(app.profile?.flair) != nil {
                FlairBadge(flair: app.profile?.flair)
            } else {
                Text("Choose flair")
                    .font(PCFont.pill)
                    .foregroundStyle(PC.ink)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .overlay(Rectangle().strokeBorder(PC.ink, style: StrokeStyle(lineWidth: PC.hairline, dash: [4, 3])))
            }
        }
        .buttonStyle(PCRowButtonStyle())
        .frame(minHeight: 32)
        .accessibilityIdentifier("choose-flair")
    }

    private var trophy: some View {
        let unseen = achievements.unseenIds.count
        return Button { open(.achievements) } label: {
            Icon(.achievement, size: 34)
                .frame(width: PC.tap + 4, height: PC.tap + 4)
                .background(PC.surface3)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                .overlay(alignment: .topTrailing) {
                    if unseen > 0 {
                        Text(unseen > 2 ? "3+" : "\(unseen)")
                            .font(PCFont.mono(11, .bold))
                            .foregroundStyle(PC.onAction)
                            .padding(.horizontal, 4)
                            .frame(minWidth: 20, minHeight: 20)
                            .background(PC.action)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                            .offset(x: 8, y: -8)
                    }
                }
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel(unseen > 0 ? "Achievements, \(unseen) new" : "Achievements")
        .accessibilityIdentifier("achievements-trophy")
    }
}

/// `RankBadge`: tier by positions mastered, with progress to the next one.
struct RankBadge: View {
    var mastered: Int

    var body: some View {
        let r = Ranks.rankFor(mastered)
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Rank").font(PCFont.label)
                Text(r.current.name).font(PCFont.mono(15, .bold))
                Spacer(minLength: 0)
                Text(mastered == 1 ? "1 position mastered" : "\(mastered) positions mastered").font(PCFont.mono(12))
            }
            PCProgressBar(value: r.fraction, height: 10)
            Text(r.next.map { "\(r.remainingToNext) mastered until \($0.name)" } ?? "Top tier reached").font(PCFont.small)
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("rank-badge")
    }
}
