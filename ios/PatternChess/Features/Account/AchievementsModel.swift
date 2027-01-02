import SwiftUI

/// The player's achievements, flair and cosmetic unlocks, read the way the web's
/// `useAchievements` reads them. One shared copy, keyed by user id, refreshed
/// at most every few minutes (or on demand from Account → Achievements).
///
/// Per-device id sets in UserDefaults mirror the web's localStorage ones:
/// - `pc:ach-seen:<uid>`: earned ids already celebrated (the first evaluation
///   seeds it silently, so an existing player isn't celebrated for their history)
/// - `pc:ach-viewed:<uid>`: earned ids seen on the Achievements screen (the trophy badge)
/// - `pc:ach-recorded:<uid>`: ids sent to `achievements.record` (rarity)
/// - `pc:ach-known:<uid>`: metrics read at least once. An achievement whose
///   metric was unknown before is seeded silently when it first loads, so a
///   call that failed earlier never turns old achievements into a celebration.
@MainActor
@Observable
final class AchievementsModel {
    static let shared = AchievementsModel()

    private(set) var userId: String?
    private(set) var metrics: AchievementMetrics?
    private(set) var evaluated: [EvaluatedAchievement] = []
    private(set) var rarity: AchievementRarity?
    /// Story challengers whose rewards are earned; nil until `bots.progress` answers.
    private(set) var storyEarned: Set<String>?
    private(set) var loading = false
    private(set) var loadedAt: Date?
    /// Earned ids not yet seen on the Achievements screen.
    private(set) var unseenIds: [String] = []
    /// Newly earned achievements waiting for their celebration.
    var celebrations: [AchievementDef] = []

    /// Whose gold to re-read once new unlocks are recorded.
    @ObservationIgnored private weak var app: AppModel?

    private static let staleAfter: TimeInterval = 5 * 60

    var ready: Bool { metrics != nil }
    var earnedIds: Set<String> { Set(evaluated.filter(\.earned).map(\.id)) }
    var earnedCount: Int { evaluated.filter(\.earned).count }

    /// The mastered count for the rank badge (nil until the stat rows load).
    var mastered: Int? { metrics?[.mastered] }

    /// What the player has for cosmetic unlocks (`useRewardState`).
    func rewardState(_ app: AppModel) -> RewardState {
        RewardState(trained: app.totals?.positions ?? 0, achievements: earnedIds, isSupporter: app.isSupporter, story: storyEarned, bought: app.gold.owned)
    }

    func flairs(_ app: AppModel) -> [EvaluatedFlair] {
        Flair.evaluate(evaluated, supporterActive: app.isSupporter, supporterEarly: app.supporter?.early ?? false,
                       storyEarned: storyEarned ?? [])
    }

    /// Reads every metric source. Skips the work when a fresh read exists unless `force`.
    func load(_ app: AppModel, force: Bool = false) async {
        guard !app.isSignedOut, let profile = app.profile else { return }
        self.app = app
        if userId != profile.id {
            reset()
            userId = profile.id
        }
        if loading { return }
        if !force, let at = loadedAt, Date().timeIntervalSince(at) < Self.staleAfter {
            refreshProfileMetrics(profile)
            return
        }
        loading = true
        defer { loading = false }

        async let statRows = try? API.allBlunderStatRows()
        async let games = try? API.games()
        async let scenarios = try? API.endgameScenarios()
        async let totals = try? API.trainingTotals()
        async let bookDepth = try? API.bookDepthRows()
        async let story = try? API.storyRewardProgress()
        async let rarityTask = try? API.achievementRarity()

        let input = AchievementMetricsBuilder.Inputs(
            profile: app.profile ?? profile, statRows: await statRows, games: await games,
            scenarios: await scenarios, totals: await totals ?? app.totals, bookDepthRows: await bookDepth
        )
        if let s = await story { storyEarned = s.earned }
        if let r = await rarityTask { rarity = r }
        guard userId == profile.id else { return }
        apply(AchievementMetricsBuilder.metrics(input))
        loadedAt = Date()
    }

    /// Profile-only metrics (streaks, shares, accounts) move without a full reload.
    func refreshProfileMetrics(_ profile: ProfileRow) {
        guard var m = metrics, userId == profile.id else { return }
        let fresh = AchievementMetricsBuilder.metrics(.init(profile: profile))
        for (k, v) in fresh.values { m[k] = v }
        if m != metrics { apply(m) }
    }

    /// The Achievements screen was opened: everything earned so far counts as seen.
    func markViewed() {
        guard let uid = userId else { return }
        let key = "pc:ach-viewed:\(uid)"
        Self.write(key, Self.read(key).union(earnedIds))
        unseenIds = []
    }

    func rarityPct(_ id: String) -> Double? { rarity?.pct[id] }

    private func reset() {
        metrics = nil
        evaluated = []
        rarity = nil
        storyEarned = nil
        loadedAt = nil
        unseenIds = []
        celebrations = []
    }

    private func apply(_ m: AchievementMetrics) {
        guard let uid = userId else { return }
        metrics = m
        evaluated = Achievements.evaluate(m)
        let earned = evaluated.filter(\.earned).map(\.id)
        let earnedSet = Set(earned)

        // Celebration: only for metrics that were already known before this read.
        let knownKey = "pc:ach-known:\(uid)", seenKey = "pc:ach-seen:\(uid)"
        let knownBefore = Self.read(knownKey)
        let seen = Self.read(seenKey)
        let fresh = evaluated.filter { $0.earned && !seen.contains($0.id) && knownBefore.contains($0.def.metric.rawValue) }
        if !fresh.isEmpty { celebrations.append(contentsOf: fresh.map(\.def)) }
        Self.write(seenKey, seen.union(earnedSet))
        Self.write(knownKey, knownBefore.union(m.values.keys.map(\.rawValue)))

        // Trophy badge: the first full read marks everything viewed.
        let viewedKey = "pc:ach-viewed:\(uid)"
        if UserDefaults.standard.object(forKey: viewedKey) == nil { Self.write(viewedKey, earnedSet) }
        let viewed = Self.read(viewedKey)
        unseenIds = earned.filter { !viewed.contains($0) }

        // Rarity: send each earned id once per device (the server ignores repeats).
        let recordedKey = "pc:ach-recorded:\(uid)"
        let recorded = Self.read(recordedKey)
        let toRecord = earned.filter { !recorded.contains($0) }
        if !toRecord.isEmpty {
            Task {
                guard (try? await API.recordAchievements(toRecord)) != nil else { return }
                Self.write(recordedKey, Self.read(recordedKey).union(toRecord))
                // They may pay: show what's ready to collect.
                await app?.gold.loadPurses()
            }
        }
    }

    private static func read(_ key: String) -> Set<String> {
        Set(UserDefaults.standard.stringArray(forKey: key) ?? [])
    }

    private static func write(_ key: String, _ ids: Set<String>) {
        UserDefaults.standard.set(ids.sorted(), forKey: key)
    }
}

/// Celebrates newly earned achievements once: a banner, confetti, the
/// achievement chime and an unlock haptic. Never during a drill (it is
/// attached to Today and Account only).
struct AchievementCelebration: ViewModifier {
    @Environment(AppModel.self) private var app
    @State private var model = AchievementsModel.shared
    @State private var showing: AchievementDef?
    @State private var sharing: AchievementCardInput?
    @State private var confetti = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .overlay { if showing != nil { ConfettiView(trigger: confetti).allowsHitTesting(false) } }
            .overlay(alignment: .top) {
                if let def = showing {
                    AchievementBanner(def: def, purse: app.gold.ready.first { $0.id == def.id }, onClose: { dismiss() }, onShare: {
                        sharing = AchievementCardInput.make(def, profile: app.profile, rarityPct: model.rarityPct(def.id))
                        dismiss()
                    })
                        .padding(.horizontal, PC.gutter)
                        .padding(.top, 8)
                        .transition(reduceMotion ? .opacity : .move(edge: .top).combined(with: .opacity))
                }
            }
            .onChange(of: model.celebrations.count, initial: true) { _, _ in next() }
            .sheet(item: $sharing) { AchievementShareSheet(input: $0) }
    }

    private func next() {
        guard showing == nil, !model.celebrations.isEmpty else { return }
        let def = model.celebrations.removeFirst()
        withAnimation(.snappy) { showing = def }
        confetti += 1
        Sounds.play(.achievement)
        Haptics.unlock()
        let id = def.id
        Task {
            // Long enough to reach the Share button.
            try? await Task.sleep(for: .seconds(6))
            if showing?.id == id { dismiss() }
        }
    }

    private func dismiss() {
        withAnimation(.snappy) { showing = nil }
        Task {
            try? await Task.sleep(for: .milliseconds(350))
            next()
        }
    }
}

private struct AchievementBanner: View {
    var def: AchievementDef
    /// Its gold, when it's waiting to be collected.
    var purse: AchievementPurse?
    var onClose: () -> Void
    var onShare: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Button(action: onClose) {
                HStack(spacing: 12) {
                    Icon(def.icon.pcIcon, size: 40)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Achievement unlocked").font(PCFont.pill).foregroundStyle(PC.goldDark)
                        Text(def.title).font(PCFont.headingMD).foregroundStyle(PC.ink)
                        Text(def.description).font(PCFont.small).foregroundStyle(PC.ink).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityLabel("Achievement unlocked: \(def.title). \(def.description)")
            if let purse {
                CollectButton(ids: [purse.id], gold: purse.amount, id: "achievement-banner-collect").fixedSize()
            } else {
                Button(action: onShare) { GlyphLabel("Share", .share, size: 14) }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityLabel("Share \(def.title)")
                    .accessibilityIdentifier("achievement-banner-share")
            }
        }
        .pcCard(padding: 12, shadow: true)
    }
}

extension View {
    func achievementCelebration() -> some View { modifier(AchievementCelebration()) }
}

extension AchievementIcon {
    var pcIcon: PCIcon {
        switch self {
        case .trophy: .achievement
        case .opening: .openings
        case .endgame: .endgames
        case .learn: .openings
        case .clock: .clock
        case .calendar: .calendar
        }
    }
}
