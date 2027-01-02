import Foundation
import Observation

/// One payout this session.
struct GoldPayout: Identifiable, Equatable {
    let id = UUID()
    var reason: String
    var breakdown: GoldBreakdown
    /// What paid it, biggest first (achievements).
    var names: [String] = []
}

/// The player's gold, knight and map, as the server has them. `on` is false
/// until the server answers `gold.state`: one that doesn't have the journey
/// yet (`unknown_rpc`) leaves the whole feature out of sight, and the next
/// open asks again, so it appears by itself once the server ships it.
@MainActor
@Observable
final class GoldStore {
    private(set) var on = false
    private(set) var balance = 0
    private(set) var journey: JourneyState?
    private(set) var multiplier: GoldMultiplier?
    /// Item ids the knight shows (worn, minus hidden slots).
    private(set) var shown: [String] = []
    /// Every owned item's level, for the player's own knight.
    var levels: [String: Int] { Dictionary((journey?.items ?? []).map { ($0.id, $0.level) }) { a, _ in a } }
    /// Payouts since the session started (the tally).
    private(set) var session: [GoldPayout] = []
    /// The latest payout, for the coin that pops over a drill.
    private(set) var latest: GoldPayout?
    /// Back pay from the first read, shown once.
    var backpay: Int?
    /// The server sells looks for gold and keeps the newer faces (`cosmetics.owned` answers).
    private(set) var shopOn = false
    private(set) var owned: Set<String> = []
    /// Achievements wait to be collected (`achievements.ready` answers).
    private(set) var collectOn = false
    private(set) var ready: [AchievementPurse] = []
    private(set) var collected: [AchievementPurse] = []
    /// The last Collect, while its toast shows.
    var justCollected: GoldPayout?
    /// Ids whose Collect is on its way.
    private(set) var collecting: Set<String> = []
    /// Campaign duels sell hints and take-backs (`bots.buyAssist` answers).
    private(set) var assistOn = false
    /// Gear won since the armory was last open, newest store order.
    private(set) var newGear: [String] = []
    /// Whose gold this is (the seen-gear list is per player).
    var userId: String?
    private var claimedDay: String?
    private var claimTries = 0

    var sessionTotal: Int { session.map(\.breakdown.total).reduce(0, +) }

    /// Everything, on open and after a purchase.
    func load() async {
        do {
            let s = try await API.goldState()
            balance = s.balance
            on = true
            if let b = s.paid.first(where: { $0.reason == "backpay" }) { backpay = b.amount }
        } catch let e as APIError where e.code == "unknown_rpc" {
            on = false
            shopOn = false
            collectOn = false
            assistOn = false
            return
        } catch {
            // Offline: keep what's on screen.
            return
        }
        async let shop: Void = loadShop()
        async let purses: Void = loadPurses()
        await loadJourney()
        _ = await (shop, purses)
    }

    private func loadShop() async {
        do {
            owned = try await API.ownedCosmetics()
            shopOn = true
        } catch let e as APIError where e.code == "unknown_rpc" {
            shopOn = false
        } catch {}
    }

    // MARK: Achievements

    var readyGold: Int { ready.map(\.amount).reduce(0, +) }

    func loadPurses() async {
        guard on else { return }
        do {
            let p = try await API.achievementPurses()
            ready = p.ready
            collected = p.collected
            collectOn = true
        } catch let e as APIError where e.code == "unknown_rpc" {
            collectOn = false
            ready = []
            collected = []
        } catch {}
    }

    /// Pays what the player pressed Collect on. False when it didn't go through.
    @discardableResult
    func collect(_ ids: [String]) async -> Bool {
        let want = ids.filter { !collecting.contains($0) }
        guard !want.isEmpty else { return true }
        collecting.formUnion(want)
        defer { collecting.subtract(want) }
        do {
            let r = try await API.collectAchievements(want)
            ready = r.ready
            collected = r.paid + collected
            let names = r.paid.sorted { $0.amount > $1.amount }.compactMap { p in Achievements.all.first { $0.id == p.id }?.title }
            pay("achievement", .flat(r.total), names: names)
            if r.total > 0 { justCollected = latest }
            balance = r.balance
            return true
        } catch {
            await loadPurses()
            return false
        }
    }

    // MARK: Duel help

    /// Asked once a duel opens: an empty purchase is refused (never charged) by a server that sells help.
    func checkAssist() async {
        guard on, !assistOn else { return }
        do {
            _ = try await API.buyDuelAssist(botId: "none", kind: "hint", gameKey: "00000000", ply: 0)
        } catch let e as APIError where e.code == "not_campaign" {
            assistOn = true
        } catch {}
    }

    enum Assist: String {
        case hint, takeBack
        @MainActor var price: Int { JourneyEngine.shared.assistPrice(self) }
    }

    func buyAssist(_ kind: Assist, botId: String, gameKey: String, ply: Int) async -> Purchase {
        do {
            balance = try await API.buyDuelAssist(botId: botId, kind: kind.rawValue, gameKey: gameKey, ply: ply).balance
            return .bought
        } catch {
            if let s = try? await API.goldState() { balance = s.balance }
            return (error as? APIError)?.code == "short" ? .short : .failed
        }
    }

    // MARK: Gear not looked at yet

    private var seenKey: String? { userId.map { "pc:armory-seen:\($0)" } }

    /// The first read for a player counts everything owned as seen, so history is never new.
    private func refreshNewGear(_ s: JourneyState, defaults: UserDefaults = .standard) {
        guard let seenKey else { return }
        let owned = s.items.map(\.id)
        guard let seen = defaults.stringArray(forKey: seenKey) else {
            defaults.set(owned, forKey: seenKey)
            newGear = []
            return
        }
        // Gear already worn is never new.
        newGear = s.items.filter { !$0.equipped && !seen.contains($0.id) }.map(\.id)
    }

    /// The armory was opened.
    func markGearSeen(defaults: UserDefaults = .standard) {
        guard let seenKey, let s = journey, !newGear.isEmpty else { return }
        defaults.set(Array(Set(s.items.map(\.id)).union(defaults.stringArray(forKey: seenKey) ?? [])).sorted(), forKey: seenKey)
        newGear = []
    }

    enum Purchase { case bought, short, failed }

    func buy(_ item: RewardItem) async -> Purchase {
        guard let key = item.shopKey else { return .failed }
        let parts = key.split(separator: ":", maxSplits: 1).map(String.init)
        do {
            balance = try await API.buyCosmetic(kind: parts[0], id: parts[1])
            owned.insert(key)
            return .bought
        } catch {
            if let s = try? await API.goldState() { balance = s.balance }
            return (error as? APIError)?.code == "short" ? .short : .failed
        }
    }

    @discardableResult
    func loadJourney() async -> Error? {
        guard on else { return nil }
        async let mult = try? API.goldMultiplier()
        do {
            apply(try await API.journeyState())
        } catch {
            if let m = await mult { multiplier = m }
            return error
        }
        if let m = await mult { multiplier = m }
        return nil
    }

    func apply(_ s: JourneyState) {
        journey = s
        balance = s.gold
        shown = JourneyEngine.shared.shownItems(s)
        refreshNewGear(s)
    }

    /// Reads the balance again after something whose answer doesn't say what it
    /// paid (a finished lesson), and shows what landed.
    func recheck(as reason: String) async {
        guard on, let s = try? await API.goldState() else { return }
        let other = s.paid.map(\.amount).reduce(0, +)
        let gained = s.balance - balance - other
        if gained > 0 { pay(reason, .flat(gained)) }
        balance = s.balance
    }

    // MARK: Payouts

    func startSession() {
        session = []
        latest = nil
    }

    func paid(_ gold: DrillGold?) {
        guard let gold, gold.earned > 0, let reason = gold.reason else { return }
        pay(reason, gold.breakdown ?? .flat(gold.earned))
    }

    func pay(_ reason: String, _ b: GoldBreakdown, names: [String] = []) {
        guard b.total > 0 else { return }
        on = true
        let p = GoldPayout(reason: reason, breakdown: b, names: names)
        session.append(p)
        latest = p
        balance += b.total
    }

    /// A session ended: the finished plan's bonus, then estate rent, then the real balance.
    func sessionEnded(plan: DailyPlan) async {
        guard on else { return }
        if plan.allDone { await claimDaily(plan.today) }
        if let s = journey, s.rentPerDay > 0, s.rentThrough != plan.today { _ = await collectRent(today: plan.today) }
        await loadJourney()
    }

    /// Once a day; asked again a few times when the day's counts are still being written.
    private func claimDaily(_ day: String) async {
        if claimedDay != day { claimedDay = day; claimTries = 0 }
        guard claimTries < 3 else { return }
        claimTries += 1
        if let r = try? await API.claimDailyGold(localDate: day), r.gold > 0 {
            claimTries = 3
            pay("daily_plan", r.breakdown ?? .flat(r.gold))
        }
    }

    /// Gold collected; 0 when nothing trained today. Nil when it didn't go through.
    func collectRent(today: String) async -> Int? {
        guard let gold = try? await API.collectRent(localDate: today) else { return nil }
        pay("rent", .flat(gold))
        return gold
    }
}

extension GoldBreakdown {
    static func flat(_ n: Int) -> GoldBreakdown { GoldBreakdown(base: n, gear: 0, streak: 0, combo: 0, baron: 0, total: n) }
}
