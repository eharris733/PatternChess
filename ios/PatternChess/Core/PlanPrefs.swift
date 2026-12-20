import Foundation

/// The player's own daily plan (`profiles.daily_plan`, D1 0028; NULL = the
/// default plan): which goals, in which order, how many openings and endgames.
/// Ports src/lib/planPrefs.ts; the server validates with the same rules.
struct PlanPrefs: Codable, Hashable, Sendable {
    /// The goals the player kept, in their order (the lesson only shows while a course is followed).
    var order: [PlanStepId]
    var openings: Int?
    var endgames: Int?
    /// The level a hand-made plan started from (casual | regular | serious | obsessed).
    var base: String?

    static let defaultOrder: [PlanStepId] = [.train, .openings, .endgames, .lesson, .play]
    static let openingsRange = 1...20
    static let endgamesRange = 1...10
    static let baseLevels = ["casual", "regular", "serious", "obsessed"]

    init(order: [PlanStepId], openings: Int? = nil, endgames: Int? = nil, base: String? = nil) {
        self.order = order
        self.openings = openings
        self.endgames = endgames
        self.base = base
    }

    /// `sanitizePlanPrefs`: unknown goals dropped, counts clamped; no goal at all = throws (reads as nil).
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let raw = try c.decode([String].self, forKey: .order).compactMap(PlanStepId.init(rawValue:))
        var seen = Set<PlanStepId>()
        order = raw.filter { seen.insert($0).inserted }
        guard order.contains(where: { $0 != .lesson }) else {
            throw DecodingError.dataCorruptedError(forKey: .order, in: c, debugDescription: "no goals")
        }
        func count(_ key: CodingKeys, _ range: ClosedRange<Int>) -> Int? {
            guard let v = try? c.decode(Double.self, forKey: key), v.isFinite else { return nil }
            return Int(min(Double(range.upperBound), max(Double(range.lowerBound), v.rounded())))
        }
        openings = count(.openings, Self.openingsRange)
        endgames = count(.endgames, Self.endgamesRange)
        base = (try? c.decode(String.self, forKey: .base)).flatMap { Self.baseLevels.contains($0) ? $0 : nil }
    }

    enum CodingKeys: String, CodingKey { case order, openings, endgames, base }

    private static func unique(_ ids: [PlanStepId]) -> [PlanStepId] {
        var seen = Set<PlanStepId>()
        return ids.filter { seen.insert($0).inserted }
    }

    /// `defaultPlanOrder`: the onboarding focus picks first, in the order they
    /// were picked. Tactics, converting and defending are all trained in Blunders.
    static func defaultPlanOrder(_ focus: [String]?) -> [PlanStepId] {
        let picked = (focus ?? []).map { f -> PlanStepId in
            switch f {
            case "openings": .openings
            case "endgames": .endgames
            default: .train
            }
        }
        return unique(picked + defaultOrder)
    }

    /// `planOrder`: the player's own order, else the default for their focus.
    /// A course followed after the plan was saved still shows, before Play.
    static func planOrder(_ prefs: PlanPrefs?, focus: [String]?) -> [PlanStepId] {
        guard let prefs else { return defaultPlanOrder(focus) }
        if prefs.order.contains(.lesson) { return prefs.order }
        var order = prefs.order
        order.insert(.lesson, at: order.firstIndex(of: .play) ?? order.endIndex)
        return order
    }

    /// `stepRemoved`: the player took this goal out of the plan.
    static func stepRemoved(_ prefs: PlanPrefs?, _ step: PlanStepId) -> Bool {
        guard let prefs else { return false }
        return step != .lesson && !prefs.order.contains(step)
    }
}
