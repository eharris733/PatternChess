import Foundation

struct CourseRecommendation: Equatable, Sendable, Identifiable {
    var course: Course
    var score: Double
    /// One sentence on why, from the player's own numbers.
    var reason: String
    var id: String { course.slug }
}

/// "Recommended for you": ranks the catalog by the player's own data. Ports
/// src/lib/courseRecommend.ts: change both sides together.
enum CourseRecommend {
    struct OpeningStat: Equatable, Sendable {
        var family: String
        /// `white` | `black` | nil.
        var color: String?
        var games: Int
        /// Games where your own theory exit cost you.
        var costlyExits: Int
    }

    struct PhaseCounts: Equatable, Sendable {
        var opening = 0, middlegame = 0, endgame = 0
        var total: Int { opening + middlegame + endgame }
        subscript(_ phase: String) -> Int {
            switch phase {
            case "opening": opening
            case "middlegame": middlegame
            case "endgame": endgame
            default: 0
            }
        }
    }

    struct Input: Sendable {
        var openings: [OpeningStat] = []
        var motifCounts: [String: Int] = [:]
        /// Tactic blunders that could carry motif tags: the motif share's denominator.
        var motifTagged: Int?
        var phaseCounts = PhaseCounts()
        /// Endgames you let slip, per family; nil = a prior split.
        var endgameTypeCounts: [EndgameType: Int]?
        var finished: Set<String> = []
    }

    static let minOpeningGames = 5
    static let minMotifBlunders = 3
    static let minPhaseBlunders = 5

    /// Rough share of endgame trouble per family when the scenario scan hasn't run.
    private static let endgameTypePrior: [EndgameType: Double] = [
        .rook: 0.4, .pawn: 0.2, .minor: 0.15, .rookMinor: 0.1, .queen: 0.05, .queenMinor: 0.05, .mixed: 0.05,
    ]
    private static let phaseWords = ["opening": "the opening", "middlegame": "the middlegame", "endgame": "the endgame"]

    /// "40%", or "under 1%" so a real share never rounds to a misleading 0%.
    static func percent(_ part: Int, _ whole: Int) -> String {
        guard whole > 0 else { return "0%" }
        let p = 100 * Double(part) / Double(whole)
        if p > 0 && p < 1 { return "under 1%" }
        return "\(min(100, Int(p.rounded())))%"
    }

    /// "A", "A or B", "A, B or C".
    private static func orList(_ items: [String]) -> String {
        guard items.count > 1, let last = items.last else { return items.first ?? "" }
        return items.dropLast().joined(separator: ", ") + " or " + last
    }

    private static func scoreOpening(_ course: Course, _ input: Input) -> (Double, String)? {
        let keys = course.topic.keys, color = course.topic.color
        let matched = input.openings.filter { keys.contains($0.family) && (color == nil || $0.color == color) }
        let games = matched.map(\.games).reduce(0, +)
        guard games >= minOpeningGames else { return nil }
        let costly = matched.map(\.costlyExits).reduce(0, +)
        let totalGames = input.openings.map(\.games).reduce(0, +)
        let totalCostly = input.openings.map(\.costlyExits).reduce(0, +)
        let gameShare = Double(games) / Double(max(1, totalGames))
        let leakShare = totalCostly > 0 ? Double(costly) / Double(totalCostly) : gameShare
        // Name the family you actually play most among the course's keys.
        var order: [String] = [], byFamily: [String: Int] = [:]
        for o in matched {
            if byFamily[o.family] == nil { order.append(o.family) }
            byFamily[o.family, default: 0] += o.games
        }
        var family = order[0]
        for f in order where byFamily[f]! > byFamily[family]! { family = f }
        let sideGames = color == nil ? totalGames : input.openings.filter { $0.color == color }.map(\.games).reduce(0, +)
        let side = color.map { " as \($0 == "white" ? "White" : "Black")" } ?? ""
        let share = "You play the \(family) in \(percent(games, sideGames)) of your games\(side)"
        return (0.5 * gameShare + 0.5 * leakShare,
                costly > 0 ? "\(share), and left theory with a mistake in \(costly) of them." : "\(share).")
    }

    private static func scoreMotif(_ course: Course, _ input: Input) -> (Double, String)? {
        var hits: [(k: String, n: Int)] = []
        for k in course.topic.keys {
            let n = input.motifCounts[k] ?? 0
            // Most blunders first; ties keep the course's order.
            if n > 0 { hits.insert((k, n), at: hits.firstIndex { $0.n < n } ?? hits.count) }
        }
        let count = hits.reduce(0) { $0 + $1.n }
        guard count >= minMotifBlunders else { return nil }
        let total = input.motifCounts.values.reduce(0, +)
        let tagged = input.motifTagged ?? 0
        let blunders = max(tagged > 0 ? tagged : input.phaseCounts.total, count)
        let labels = hits.map { "\"\(Labels.motif[$0.k] ?? $0.k)\"" }
        return (1.5 * Double(count) / Double(max(1, total)),
                "\(count.formatted()) of your blunders (\(percent(count, blunders))) \(count == 1 ? "is" : "are") tagged \(orList(labels)).")
    }

    private static func scorePhase(_ course: Course, _ input: Input) -> (Double, String)? {
        let phase = course.topic.keys.first ?? ""
        let count = input.phaseCounts[phase]
        guard count >= minPhaseBlunders else { return nil }
        let total = input.phaseCounts.total
        var share = Double(count) / Double(max(1, total))
        var reason = "\(percent(count, total)) of your blunders came in \(phaseWords[phase] ?? phase): \(count.formatted()) \(count == 1 ? "position" : "positions")."
        if let type = course.topic.endgameType.flatMap(EndgameType.init(rawValue:)) {
            let typeTotal = input.endgameTypeCounts?.values.reduce(0, +) ?? 0
            if let counts = input.endgameTypeCounts, typeTotal > 0 {
                let n = counts[type] ?? 0
                guard n > 0 else { return nil }
                share *= Double(n) / Double(typeTotal)
                reason = "\(type.label): \(n.formatted()) of the \(typeTotal.formatted()) \(typeTotal == 1 ? "endgame" : "endgames") you let slip (\(percent(n, typeTotal)))."
            } else {
                share *= endgameTypePrior[type] ?? 0
            }
        }
        return (0.5 * share, reason)
    }

    /// Every course that matches your data, best first (finished ones left out; ties keep catalog order).
    static func rank(_ courses: [Course], _ input: Input) -> [CourseRecommendation] {
        var out: [CourseRecommendation] = []
        for course in courses where !input.finished.contains(course.slug) {
            let scored = switch course.topic.type {
            case "opening": scoreOpening(course, input)
            case "motif": scoreMotif(course, input)
            default: scorePhase(course, input)
            }
            if let (score, reason) = scored, score > 0 { out.append(.init(course: course, score: score, reason: reason)) }
        }
        return sorted(out)
    }

    /// The top `n`: at most two of one topic type while others qualify.
    static func recommend(_ courses: [Course], _ input: Input, n: Int = 3) -> [CourseRecommendation] {
        let ranked = rank(courses, input)
        var picked: [CourseRecommendation] = [], perType: [String: Int] = [:]
        for r in ranked where picked.count < n && perType[r.course.topic.type, default: 0] < 2 {
            picked.append(r)
            perType[r.course.topic.type, default: 0] += 1
        }
        for r in ranked where picked.count < n && !picked.contains(r) { picked.append(r) }
        return sorted(picked)
    }

    private static func sorted(_ xs: [CourseRecommendation]) -> [CourseRecommendation] {
        xs.enumerated().sorted { $0.element.score != $1.element.score ? $0.element.score > $1.element.score : $0.offset < $1.offset }
            .map(\.element)
    }

    /// The player's numbers from the app's stat rows (`useCourseRecommendations`).
    static func input(games: [GameStatRow], blunders: [BlunderStatRow], motifs: MotifCounts,
                      deviations: [OpeningDeviationRow], scenarios: [EndgameScenarioRow], finished: Set<String>) -> Input {
        // `costlyExitGames`: your own exits, from a position and move that cost something at least once.
        var exits: [String: (n: Int, costly: Bool)] = [:]
        for r in deviations where r.status == "user_left" {
            guard let color = r.userColor, let epd = r.epdBefore, let uci = r.playedUci else { continue }
            let key = "\(r.openingFamily ?? "Unclassified")|\(color)|\(epd)|\(uci)"
            let costly = r.chancesLost != nil && ["inaccuracy", "mistake", "blunder"].contains(r.classification ?? "")
            let old = exits[key] ?? (0, false)
            exits[key] = (old.n + 1, old.costly || costly)
        }
        var costlyGames: [String: Int] = [:]
        for (key, e) in exits where e.costly {
            costlyGames[key.split(separator: "|").prefix(2).joined(separator: "|"), default: 0] += e.n
        }
        var order: [String] = [], stats: [String: OpeningStat] = [:]
        for g in games {
            guard let family = g.openingFamily?.trimmingCharacters(in: .whitespaces), !family.isEmpty else { continue }
            let key = "\(family)|\(g.userColor ?? "")"
            if stats[key] == nil {
                order.append(key)
                stats[key] = OpeningStat(family: family, color: g.userColor, games: 0, costlyExits: costlyGames[key] ?? 0)
            }
            stats[key]!.games += 1
        }
        var phases = PhaseCounts()
        for b in blunders where b.kind == "tactic" {
            switch b.phase {
            case "opening": phases.opening += 1
            case "endgame": phases.endgame += 1
            default: phases.middlegame += 1
            }
        }
        var types: [EndgameType: Int] = [:]
        for s in scenarios where s.retiredAt == nil { types[EndgameType.classify(fen: s.startFen), default: 0] += 1 }
        return Input(openings: order.compactMap { stats[$0] }, motifCounts: motifs.counts, motifTagged: motifs.tagged,
                     phaseCounts: phases, endgameTypeCounts: scenarios.isEmpty ? nil : types, finished: finished)
    }
}
