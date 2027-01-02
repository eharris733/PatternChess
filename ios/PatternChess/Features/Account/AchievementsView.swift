import SwiftUI

/// Account → Achievements (the web's /achievements page): every achievement by
/// category, earned or with its progress, and how many players hold it.
struct AchievementsView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.openURL) private var openURL
    @State private var model = AchievementsModel.shared
    @State private var sharing: AchievementCardInput?
    var onBack: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Achievements", leading: .back, onLeading: onBack)
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if model.ready {
                        summary
                        if app.gold.ready.count > 1 {
                            CollectButton(ids: app.gold.ready.map(\.id), gold: app.gold.readyGold, word: "Collect all", wide: true, id: "achievements-collect-all")
                        }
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
            await app.gold.loadPurses()
        }
        .onChange(of: model.unseenIds) { _, ids in if !ids.isEmpty { model.markViewed() } }
        .collectedToast()
        .sheet(item: $sharing) { AchievementShareSheet(input: $0) }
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
                if let purse = app.gold.ready.first(where: { $0.id == a.id }) {
                    CollectButton(ids: [a.id], gold: purse.amount, id: "achievement-collect-\(a.id)").padding(.top, 2)
                }
                if a.earned {
                    Button { share(a.def) } label: { GlyphLabel("Share", .share, size: 14) }
                        .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                        .padding(.top, 2)
                        .accessibilityLabel("Share \(a.def.title)")
                        .accessibilityIdentifier("achievement-share-\(a.id)")
                } else if let action = a.def.action, let link = AchievementLink(href: action.href) {
                    Button { follow(a.def, link) } label: {
                        if link.leavesApp { GlyphLabel(action.label, .globe, size: 14) } else { Text(action.label) }
                    }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .padding(.top, 2)
                    .accessibilityIdentifier("achievement-action-\(a.id)")
                }
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12, fill: a.earned ? PC.surface : PC.surface3)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("achievement-\(a.id)")
    }

    private func share(_ def: AchievementDef) {
        sharing = AchievementCardInput.make(def, profile: app.profile, rarityPct: model.rarityPct(def.id))
    }

    /// A locked achievement's call to action: the screen in the app that earns
    /// it, the website for what only the website has, or the external link.
    private func follow(_ def: AchievementDef, _ link: AchievementLink) {
        switch link {
        case .external(let url):
            openURL(url)
            if let field = Achievements.followField[def.metric] {
                Task {
                    await app.update([field: .bool(true)])
                    if let p = app.profile { model.refreshProfileMetrics(p) }
                }
            }
        case .website(let url):
            openURL(url)
        case .endgames:
            router.showAccount = false
            Task {
                // Let the account sheet go before the endgames screen covers it.
                try? await Task.sleep(for: .milliseconds(450))
                router.openEndgames()
            }
        case .invite:
            let url = AchievementShare.inviteURL(app.profile)
            SharePresenter.present(items: ["I train my own blunders on PatternChess. Come compete with me on the leaderboard.", url]) { completed in
                guard completed else { return }
                Task {
                    try? await API.incrementShares()
                    await app.reloadProfile()
                }
            }
        }
    }
}

/// Where an achievement's call to action (`action.href`, a web path or an
/// absolute URL) goes in the app. Web paths with an in-app screen open it;
/// the rest open the website. Nil hides the button (a feature not released).
enum AchievementLink: Equatable {
    case external(URL)
    case website(URL)
    case endgames
    case invite

    init?(href: String) {
        if href.hasPrefix("https://") {
            guard let url = URL(string: href) else { return nil }
            self = .external(url)
            return
        }
        switch href {
        case "/endgames": self = .endgames
        case "/leaderboards": self = .invite
        // Learn is unreleased (RELEASED.learn in src/lib/features.ts): no link.
        case "/learn": return nil
        default:
            guard href.hasPrefix("/"), let url = URL(string: href, relativeTo: APIConfig.siteURL)?.absoluteURL else { return nil }
            self = .website(url)
        }
    }

    /// Opens Safari (a globe on the button).
    var leavesApp: Bool {
        switch self {
        case .external, .website: true
        case .endgames, .invite: false
        }
    }
}
