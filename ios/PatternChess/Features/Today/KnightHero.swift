import SwiftUI

/// The top of Today (KnightHero.tsx): the knight in the gear it wears, the
/// greeting, the rank and what the next one needs, the rating goal, and the
/// two doors into the game.
struct KnightHero: View {
    var greeting: String
    var goalLine: GoalLine?
    var goalLoaded: Bool
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    /// "40 gold to your next jump" while one is out of reach (a jump in reach is a notice below).
    private var jumpLine: String? {
        guard let s = app.gold.journey, !s.firstJump, let next = JourneyEngine.shared.cheapest(s), next.cost > s.gold else { return nil }
        return NextJumpBar.line(s, next)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 14) {
                Button { router.openJourney(.armory) } label: {
                    PixelPictureView(
                        picture: JourneyEngine.shared.knight(app.gold.shown, Avatar.resolve(app.profile?.avatar, seed: app.profile?.id ?? "player"), banner: true, levels: app.gold.levels),
                        size: 112
                    )
                    .background(Color(hex: "#EFE4C8"))
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel("Your knight")
                .accessibilityIdentifier("knight-hero-knight")
                VStack(alignment: .leading, spacing: 8) {
                    Text(greeting).font(PCFont.headingMD)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("dash-greeting")
                    if let r = JourneyEngine.shared.rank(app.totals ?? TrainingTotals()) { rank(r) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            GoalLineView(line: goalLine, loading: !goalLoaded)
            if let jumpLine { Text(jumpLine).font(PCFont.label).accessibilityIdentifier("knight-hero-jump") }
            HStack(spacing: 10) {
                Button("Journey") { router.openJourney() }
                    .buttonStyle(.pc(.secondary, compact: true)).accessibilityIdentifier("knight-hero-journey")
                Button("Armory") { router.openJourney(.armory) }
                    .buttonStyle(.pc(.secondary, compact: true))
                    .overlay(alignment: .topTrailing) { if !app.gold.newGear.isEmpty { NewDot().padding(7) } }
                    .accessibilityHint(app.gold.newGear.isEmpty ? "" : "New gear")
                    .accessibilityIdentifier("knight-hero-armory")
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 14)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("knight-hero")
    }

    private func rank(_ r: KnightRankProgress) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 8) {
                RankShield(rank: r.number, size: 32)
                Text(r.current.name).font(PCFont.bodyStrong).lineLimit(1).minimumScaleFactor(0.8)
                Spacer(minLength: 2)
                Text(r.renown > 0 ? "★\(r.renown)" : "\(r.number) / \(JourneyEngine.shared.ranks.count)").font(PCFont.mono(13, .bold)).fixedSize()
            }
            PCProgressBar(value: r.fraction, height: 10)
            Text(JourneyCopy.toNext(r)).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("knight-hero-rank")
    }
}

/// What's waiting (DashboardNotices.tsx): one box per thing the player can act
/// on now, each with one button. Nothing waiting, nothing drawn.
struct TodayNotices: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    struct Notice: Identifiable, Equatable {
        enum Kind: String { case achievements, rent, jump, armory }
        var kind: Kind
        var text: String
        var id: String { kind.rawValue }
    }

    static func list(_ app: AppModel) -> [Notice] {
        let gold = app.gold
        let engine = JourneyEngine.shared
        var out: [Notice] = []
        if gold.collectOn, let first = gold.ready.first {
            let title = Achievements.all.first { $0.id == first.id }?.title ?? first.id
            out.append(Notice(kind: .achievements, text: gold.ready.count == 1 ? "\(title) is ready to collect"
                              : "\(gold.ready.count) achievements ready to collect"))
        }
        guard let s = gold.journey else { return out }
        let today = app.plan.today
        if app.profile?.lastDrillLocalDate != today, let text = rent(s, today: today) { out.append(Notice(kind: .rent, text: text)) }
        if s.firstJump {
            out.append(Notice(kind: .jump, text: "Make your first jump: it's free"))
        } else if let next = engine.cheapest(s), next.kind != .short, next.cost <= s.gold {
            out.append(Notice(kind: .jump, text: "You can jump now"))
        }
        let fresh = gold.newGear.compactMap { engine.item($0) }
        if let first = fresh.first {
            out.append(Notice(kind: .armory, text: fresh.count == 1 ? "New in your armory: \(first.name)" : "\(fresh.count) new items in your armory"))
        }
        return out
    }

    /// Rent waits for a day you train; nil when none does.
    static func rent(_ s: JourneyState, today: String) -> String? {
        guard s.rentPerDay > 0 else { return nil }
        let waiting = JourneyEngine.shared.rentDays(s.rentThrough, today: today) * s.rentPerDay
        guard waiting > 0 else { return nil }
        let held = s.maps.flatMap { m in
            m.claimed.compactMap { sq -> String? in
                if case .estate(let id)? = JourneyEngine.shared.map(m.id)?.squares[sq]?.prize { JourneyEngine.shared.estate(id)?.name } else { nil }
            }
        }
        let who = held.count == 1 ? "Your \(held[0]) has" : "Your estates have"
        return "\(who) \(waiting.formatted()) gold waiting. Train a position to collect it."
    }

    var body: some View {
        let list = Self.list(app)
        if !list.isEmpty {
            VStack(spacing: 12) { ForEach(list) { row($0) } }
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("dash-notices")
        }
    }

    private func row(_ n: Notice) -> some View {
        HStack(spacing: 12) {
            icon(n.kind)
                .frame(width: 44, height: 44)
                .background(Color(hex: "#EFE4C8"))
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            Text(n.text).font(PCFont.bodyStrong).fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("notice-\(n.id)")
            button(n.kind).fixedSize()
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 10)
    }

    @ViewBuilder private func icon(_ k: Notice.Kind) -> some View {
        switch k {
        case .achievements: Icon(.achievement, size: 32)
        case .rent: CoinIcon(size: 28)
        case .jump: StartFlag(size: 30)
        case .armory: GearIcon(id: app.gold.newGear.first ?? "", size: 34)
        }
    }

    @ViewBuilder private func button(_ k: Notice.Kind) -> some View {
        switch k {
        case .achievements:
            CollectButton(ids: app.gold.ready.map(\.id), gold: app.gold.readyGold, id: "notice-achievements-go")
        case .rent:
            Button("Train") { router.openPlanStep(.train, app: app) }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true)).accessibilityIdentifier("notice-rent-go")
        case .jump:
            Button("Jump") { router.openJourney() }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true)).accessibilityIdentifier("notice-jump-go")
        case .armory:
            Button("Open armory") { router.openJourney(.armory) }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true)).accessibilityIdentifier("notice-armory-go")
        }
    }
}

/// "Collect +25": pays achievements once.
struct CollectButton: View {
    var ids: [String]
    var gold: Int
    /// "Collect", "Collect all", or nothing beside the coin in a small tile.
    var word: String? = "Collect"
    var wide = false
    var id: String
    @Environment(AppModel.self) private var app

    var body: some View {
        Button {
            Task { if await app.gold.collect(ids) { Haptics.success(); Sounds.play(.correct) } else { Haptics.error() } }
        } label: {
            HStack(spacing: 5) {
                CoinIcon(size: 16)
                Text("\(word.map { "\($0) " } ?? "")+\(gold)")
            }
        }
        .buttonStyle(.pc(.primary, fullWidth: wide, compact: true))
        .disabled(!app.gold.collecting.isEmpty)
        .accessibilityLabel("Collect \(gold) gold")
        .accessibilityIdentifier(id)
    }
}

/// The trophy case (TrophyCase.tsx): what's ready to collect, then what's won,
/// then the closest ones still to earn.
struct TrophyCase: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var model = AchievementsModel.shared
    @State private var showAll = false

    struct Slot: Identifiable, Equatable {
        enum Kind: Equatable { case ready(Int), won, next }
        var id: String
        var kind: Kind
    }

    static let size = 6

    static func slots(_ all: [EvaluatedAchievement], ready: [AchievementPurse], collected: [AchievementPurse]) -> [Slot] {
        let known = Set(all.map(\.id)), waiting = Set(ready.map(\.id))
        var out = ready.filter { known.contains($0.id) }.prefix(size).map { Slot(id: $0.id, kind: .ready($0.amount)) }
        var shown = Set(out.map(\.id))
        func add(_ id: String, _ kind: Slot.Kind) {
            guard out.count < size, shown.insert(id).inserted else { return }
            out.append(Slot(id: id, kind: kind))
        }
        for c in collected where known.contains(c.id) { add(c.id, .won) }
        // Earned without gold: still a trophy.
        for a in all where a.earned && !waiting.contains(a.id) && out.count < 3 { add(a.id, .won) }
        for a in all.filter({ !$0.earned && !waiting.contains($0.id) }).sorted(by: { $0.fraction > $1.fraction }) { add(a.id, .next) }
        return out
    }

    var body: some View {
        let gold = app.gold
        let byId = Dictionary(model.evaluated.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Text("Trophy case").font(PCFont.headingMD).accessibilityAddTraits(.isHeader)
                if !gold.ready.isEmpty {
                    Text("\(gold.ready.count)").font(PCFont.mono(13, .bold)).foregroundStyle(PC.onAction)
                        .padding(.horizontal, 6).frame(minWidth: 24, minHeight: 24).background(PC.action)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                        .accessibilityLabel("\(gold.ready.count) to collect")
                }
                Spacer(minLength: 4)
                Button(model.ready ? "See all (\(model.earnedCount)/\(model.evaluated.count))" : "See all") { showAll = true }
                    .font(PCFont.label).underline().frame(minHeight: PC.tap)
                    .accessibilityIdentifier("trophy-case-all")
            }
            VStack(spacing: 12) {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8, alignment: .top), count: 3), spacing: 8) {
                    if model.ready {
                        ForEach(Self.slots(model.evaluated, ready: gold.ready, collected: gold.collected)) { s in
                            if let a = byId[s.id] { tile(a, s.kind) }
                        }
                    } else {
                        ForEach(0..<Self.size, id: \.self) { _ in Skeleton(height: 116) }
                    }
                }
                if gold.ready.count > 1 {
                    CollectButton(ids: gold.ready.map(\.id), gold: gold.readyGold, word: "Collect all", wide: true, id: "trophy-case-collect-all")
                }
            }
            .pcCard(padding: 10)
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("trophy-case")
        .sheet(isPresented: $showAll) {
            AchievementsView(onBack: { showAll = false }).pcScreen().environment(app).environment(router)
        }
    }

    private func tile(_ a: EvaluatedAchievement, _ kind: Slot.Kind) -> some View {
        let next = kind == .next
        var gold: Int?
        if case .ready(let n) = kind { gold = n }
        return VStack(spacing: 6) {
            Icon(a.def.icon.pcIcon, size: 34).saturation(next ? 0 : 1).opacity(next ? 0.55 : 1)
            Text(a.def.title).font(PCFont.pill).multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.85)
            Spacer(minLength: 0)
            if let gold {
                CollectButton(ids: [a.id], gold: gold, word: nil, wide: true, id: "trophy-collect-\(a.id)")
            } else if next {
                Text(Achievements.progressLabel(a)).font(PCFont.mono(12, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                PCProgressBar(value: a.fraction, height: 7)
            }
        }
        .padding(8)
        .frame(maxWidth: .infinity, minHeight: 124)
        .background(gold != nil ? PC.action.opacity(0.18) : next ? PC.surface : PC.surface3)
        .overlay(Rectangle().strokeBorder(gold != nil ? PC.goldDark : PC.ink.opacity(next ? 0.5 : 1),
                                          style: StrokeStyle(lineWidth: PC.border, dash: next ? [5, 4] : [])))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("trophy-\(a.id)")
    }
}

/// "+50 gold", and what paid it, after a Collect.
private struct CollectedToast: ViewModifier {
    @Environment(AppModel.self) private var app

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .top) {
                if let p = app.gold.justCollected {
                    HStack(spacing: 12) {
                        CoinIcon(size: 30)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("+\(p.breakdown.total) gold").font(PCFont.mono(18, .bold))
                            Text(JourneyCopy.named(p.names)).font(PCFont.label).lineLimit(1)
                        }
                        Spacer(minLength: 4)
                        Button("Got it") { app.gold.justCollected = nil }.buttonStyle(.pc(.plain, fullWidth: false, compact: true))
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard(padding: 12, shadow: true)
                    .padding(.horizontal, 16).padding(.top, 8)
                    .transition(.opacity)
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("achievement-gold-toast")
                }
            }
            .animation(.snappy, value: app.gold.justCollected)
            .task(id: app.gold.justCollected?.id) {
                guard app.gold.justCollected != nil else { return }
                try? await Task.sleep(for: .seconds(7))
                if !Task.isCancelled { app.gold.justCollected = nil }
            }
    }
}

/// What gold is, on the first tap of the chip (GoldExplainer.tsx).
private struct GoldExplainer: ViewModifier {
    @Environment(AppRouter.self) private var router

    func body(content: Content) -> some View {
        content.overlay {
            if router.explainGold {
                JourneyDialog(id: "gold-explainer", onClose: { router.explainGold = false }) {
                    CoinIcon(size: 64)
                    Text("This is your gold").font(PCFont.headingXL)
                    Text("You earn it by solving positions on the first try, finishing today's plan, collecting achievements and beating challengers.").font(PCFont.body)
                    Text("Spend it on your knight's journey and on gear in the armory. Gear makes every position pay more.").font(PCFont.body)
                    Button("Got it") { router.explainGold = false }.buttonStyle(.pcPrimary).accessibilityIdentifier("gold-explainer-ok")
                    Button("Open the armory") { router.explainGold = false; router.openJourney(.armory) }.buttonStyle(.pcSecondary)
                }
            }
        }
        .animation(.snappy, value: router.explainGold)
    }
}

extension View {
    func collectedToast() -> some View { modifier(CollectedToast()) }
    func goldExplainer() -> some View { modifier(GoldExplainer()) }
}

/// Today's first-visit tour: the knight, the workout, Explore (`dashTour.*`).
enum TodayTour {
    static let tips = [
        "This is your knight. Every position you train earns gold and moves it up the ranks. Spend the gold on the journey and on gear in the armory.",
        "Today's workout. The button starts the next step, and the plan fills in as you train.",
        "More to explore: courses, endgame lessons, leaderboards and tournaments near you.",
    ]
    static let anchors = ["top", "workout", "explore"]
    static func key(_ uid: String) -> String { "pc:dash-tour:\(uid)" }
    static func pending(_ uid: String?, defaults: UserDefaults = .standard) -> Bool {
        uid.map { !defaults.bool(forKey: key($0)) } ?? false
    }
}
