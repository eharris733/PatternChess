import SwiftUI

/// Account → Achievements (the web's /achievements page): every achievement by
/// category, earned or with its progress, and how many players hold it.
struct AchievementsView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL
    @State private var model = AchievementsModel.shared
    var onBack: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Achievements", leading: .back, onLeading: onBack)
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if model.ready {
                        summary
                        ForEach(AchievementCategory.allCases, id: \.self) { cat in
                            let items = model.evaluated.filter { $0.def.category == cat }
                            if !items.isEmpty {
                                VStack(alignment: .leading, spacing: 10) {
                                    SectionLabel(text: cat.label)
                                    ForEach(items) { a in tile(a) }
                                }
                            }
                        }
                    } else if model.loading || app.profile == nil {
                        SkeletonCards(count: 6, height: 64)
                    } else {
                        PCErrorCard(title: "Couldn't load your achievements") {
                            Task { await model.load(app, force: true) }
                        }
                    }
                }
                .padding(16)
            }
            .refreshable { await model.load(app, force: true) }
            .accessibilityIdentifier("achievements-scroll")
        }
        .task {
            await model.load(app)
            model.markViewed()
        }
        .onChange(of: model.unseenIds) { _, ids in if !ids.isEmpty { model.markViewed() } }
    }

    private var summary: some View {
        let earned = model.earnedCount, total = model.evaluated.count
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                Icon(.achievement, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Achievements unlocked").font(PCFont.label)
                    Text("\(earned) / \(total)").font(PCFont.number)
                }
                Spacer(minLength: 0)
            }
            PCProgressBar(value: total > 0 ? Double(earned) / Double(total) : 0)
        }
        .foregroundStyle(PC.ink)
        .pcCard()
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Achievements unlocked \(earned) of \(total)")
    }

    private func tile(_ a: EvaluatedAchievement) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Icon(a.def.icon.pcIcon, size: 40)
                .saturation(a.earned ? 1 : 0)
                .opacity(a.earned ? 1 : 0.55)
            VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(a.def.title).font(PCFont.bodyStrong)
                    Spacer(minLength: 4)
                    if a.earned {
                        Pill(text: "Unlocked", glyph: .check, fill: PC.correct, fg: .white)
                    } else {
                        Text(Achievements.progressLabel(a)).font(PCFont.mono(12, .semibold))
                    }
                }
                Text(a.def.description).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                if !a.earned { PCProgressBar(value: a.fraction, height: 8) }
                if let label = Achievements.rarityLabel(model.rarityPct(a.id)) {
                    let rare = (model.rarityPct(a.id) ?? 100) < Achievements.rarePct
                    Text(rare ? "Rare · \(label)" : label)
                        .font(PCFont.mono(12, rare ? .bold : .regular))
                        .foregroundStyle(rare ? FlairTone.gold.color : PC.ink)
                }
                if !a.earned, let action = a.def.action, action.href.hasPrefix("https://") {
                    Button(action.label) { follow(a.def, action) }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .padding(.top, 2)
                }
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12, fill: a.earned ? PC.surface : PC.surface3)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("achievement-\(a.id)")
    }

    /// External calls to action (Follow @patternchess): open it, then count it.
    private func follow(_ def: AchievementDef, _ action: AchievementDef.Action) {
        guard let url = URL(string: action.href) else { return }
        openURL(url)
        if def.metric == .followedInstagram {
            Task {
                await app.update([.followedInstagram: .bool(true)])
                if let p = app.profile { model.refreshProfileMetrics(p) }
            }
        }
    }
}
