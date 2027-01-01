import Foundation
import Observation

/// One payout this session.
struct GoldPayout: Identifiable, Equatable {
    let id = UUID()
    var reason: String
    var breakdown: GoldBreakdown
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
    /// Payouts since the session started (the tally).
    private(set) var session: [GoldPayout] = []
    /// The latest payout, for the coin that pops over a drill.
    private(set) var latest: GoldPayout?
    /// Back pay from the first read, shown once.
    var backpay: Int?
    /// The server sells looks for gold and keeps the newer faces (`cosmetics.owned` answers).
    private(set) var shopOn = false
    private(set) var owned: Set<String> = []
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
            return
        } catch {
            // Offline: keep what's on screen.
            return
        }
        async let shop: Void = loadShop()
        await loadJourney()
        await shop
    }

    private func loadShop() async {
        do {
            owned = try await API.ownedCosmetics()
            shopOn = true
        } catch let e as APIError where e.code == "unknown_rpc" {
            shopOn = false
        } catch {}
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

    func pay(_ reason: String, _ b: GoldBreakdown) {
        guard b.total > 0 else { return }
        on = true
        let p = GoldPayout(reason: reason, breakdown: b)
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
