import Foundation

/// The numbers behind "Your game" on Today: each row's fact, bars and the
/// positions its button practices. Ports src/chess/blunderContext.ts and the
/// aggregates in src/services/db/stats.ts. Pure, so it's tested.
enum GameStats {
    // MARK: How the game stood

    /// `GameStateBucket`, in `GAME_STATE_ORDER`.
    enum State: String, CaseIterable, Sendable {
        case missedWin, roughlyEqual, alreadyLosing

        /// `yg.state.*`.
        var label: String {
            switch self {
            case .missedWin: "When you were winning"
            case .roughlyEqual: "When it was level"
            case .alreadyLosing: "When you were losing"
            }
        }
    }

    /// `classifyGameState`: winning from 75% winning chances, losing from 25% down.
    static func state(evalBefore: Int) -> State {
        let pct = WinningChances.winPercent(Double(evalBefore))
        if pct >= 75 { return .missedWin }
        if pct <= 25 { return .alreadyLosing }
        return .roughlyEqual
    }

    // MARK: The clock

    /// `parseStartIncrement`: "180+2" or "60", in centiseconds.
    static func startIncrement(_ timeControl: String?) -> (start: Double, inc: Double)? {
        guard let timeControl else { return nil }
        let parts = timeControl.split(separator: "+", omittingEmptySubsequences: false)
        guard parts.count <= 2, parts.allSatisfy({ !$0.isEmpty && $0.allSatisfy { $0.isASCII && $0.isNumber } }),
              let start = Double(parts[0])
        else { return nil }
        return (start * 100, parts.count == 2 ? (Double(parts[1]) ?? 0) * 100 : 0)
    }

    /// The clock when the player made the blunder: the one after their move
    /// before, or the starting clock on move one.
    private static func clock(_ b: BlunderStatRow, _ g: GameStatRow?) -> (before: Double, start: Double, inc: Double, ply: Int, clocks: [Double?])? {
        guard let g, let clocks = g.clockPerPly, !clocks.isEmpty, let move = b.moveNumber,
              let tc = startIncrement(g.timeControl), tc.start > 0 else { return nil }
        let ply = (move - 1) * 2 + (b.sideToMove == "white" ? 0 : 1)
        if ply < 2 { return (tc.start, tc.start, tc.inc, ply, clocks) }
        guard clocks.indices.contains(ply - 2), let before = clocks[ply - 2] else { return nil }
        return (before, tc.start, tc.inc, ply, clocks)
    }

    /// `computeTimeRemainingPercent`.
    static func timeLeftPercent(_ b: BlunderStatRow, _ g: GameStatRow?) -> Double? {
        clock(b, g).map { $0.before / $0.start * 100 }
    }

    /// Under 10% of the starting clock.
    static func inTimeTrouble(_ b: BlunderStatRow, _ g: GameStatRow?) -> Bool {
        timeLeftPercent(b, g).map { $0 < 10 } ?? false
    }

    /// `isLongThink`: at least a fifth of the starting clock on one move.
    static func isLongThink(_ b: BlunderStatRow, _ g: GameStatRow?) -> Bool {
        guard let c = clock(b, g), c.clocks.indices.contains(c.ply), let after = c.clocks[c.ply] else { return false }
        return max(0, c.before - after + c.inc) >= 0.2 * c.start
    }

    /// Average seconds per move in each phase (`getUserTimeManagement`): bullet
    /// games and anything over ten minutes a move are left out.
    static func pace(_ games: [GameStatRow]) -> (seconds: [BlunderPhase: Double], moves: Int) {
        var sum: [BlunderPhase: Double] = [:]
        var plies: [BlunderPhase: Int] = [:]
        for g in games {
            guard g.userColor == "white" || g.userColor == "black", let clocks = g.clockPerPly, !clocks.isEmpty else { continue }
            let tc = startIncrement(g.timeControl)
            if let tc, tc.start < 18_000 { continue }
            let inc = tc?.inc ?? 0
            let start = tc?.start ?? clocks[0] ?? 0
            for i in stride(from: g.userColor == "white" ? 0 : 1, to: clocks.count, by: 2) {
                guard let after = clocks[i] else { continue }
                let before = i < 2 ? start : (clocks[i - 2] ?? after + inc)
                let spent = before - after + inc
                guard spent > 0, spent <= 60_000 else { continue }
                let move = i / 2 + 1
                let phase: BlunderPhase = move <= 12 ? .opening : move > 32 ? .endgame : .middlegame
                sum[phase, default: 0] += spent
                plies[phase, default: 0] += 1
            }
        }
        return (Dictionary(uniqueKeysWithValues: plies.map { ($0.key, (sum[$0.key] ?? 0) / Double($0.value) / 100) }), plies.values.reduce(0, +))
    }

    // MARK: Players rated like you

    /// `ratingBand`.
    static func band(_ rating: Double) -> String {
        if rating < 1400 { return "<1400" }
        if rating < 1800 { return "1400-1799" }
        if rating < 2200 { return "1800-2199" }
        return "2200+"
    }

    /// Where players rated like this one blunder: each phase's share, or nil.
    static func phaseBenchmark(band: String, rows: [PhaseBenchmark.Row] = PhaseBenchmark.rows) -> [BlunderPhase: Double]? {
        var out: [BlunderPhase: Double] = [:]
        for p in BlunderPhase.allCases {
            guard let v = rows.first(where: { $0.kind == "phase_blunder_rate" && $0.bucket == "\(p.rawValue):\(band)" })?.value else { return nil }
            out[p] = v
        }
        let total = out.values.reduce(0, +)
        return total > 0 ? out.mapValues { $0 / total } : nil
    }

    // MARK: The ladder

    static func ladder(_ rows: [BlunderStatRow]) -> [SrBucket: Int] {
        Dictionary(grouping: rows) {
            SpacedRepetition.srBucket(timesAttempted: $0.timesAttempted ?? 0, lastDrillFailed: $0.lastDrillFailed ?? false,
                                      cycleNumber: $0.cycleNumber ?? 0)
        }.mapValues(\.count)
    }

    // MARK: Motifs

    /// Every named motif with a count, the most common first.
    static func motifs(_ counts: [String: Int]) -> [(motif: Motif, count: Int)] {
        Motif.allCases.compactMap { m in counts[m.rawValue].flatMap { $0 > 0 ? (m, $0) : nil } }
            .enumerated()
            .sorted { ($1.element.1, $0.offset) < ($0.element.1, $1.offset) }
            .map { (motif: $0.element.0, count: $0.element.1) }
    }

    // MARK: The opening to fix

    struct OpeningToFix: Equatable { var family: String; var side: BoardSide; var moves: Int }

    /// `headlineOpening` + `trainableLeaks`: the opening whose costly theory
    /// exits hit the most games, and how many different moves there are to fix.
    static func openingToFix(_ rows: [OpeningDeviationRow]) -> OpeningToFix? {
        struct Leak { var count = 0; var costly = false; var scored = false }
        struct Group { var games = 0; var leaks: [String: Leak] = [:] }
        var groups: [String: Group] = [:]
        for r in rows where r.status != "skipped" {
            guard let side = r.userColor.flatMap(BoardSide.init(rawValue:)), let family = r.openingFamily else { continue }
            let key = OpeningKey.make(family, side)
            groups[key, default: Group()].games += 1
            guard r.status == "user_left", let epd = r.epdBefore, let uci = r.playedUci else { continue }
            var leak = groups[key]!.leaks["\(epd)|\(uci)"] ?? Leak()
            leak.count += 1
            if r.chancesLost != nil {
                leak.scored = true
                if let c = r.classification, c != "good" { leak.costly = true }
            }
            groups[key]!.leaks["\(epd)|\(uci)"] = leak
        }
        let ranked = groups.compactMap { key, g -> (key: String, rank: (Int, Int, Int), moves: Int)? in
            let costly = g.leaks.values.filter(\.costly)
            guard !costly.isEmpty else { return nil }
            return (key, (costly.map(\.count).reduce(0, +), costly.map(\.count).max() ?? 0, g.games),
                    g.leaks.values.filter { $0.costly || !$0.scored }.count)
        }
        return ranked.sorted { $0.rank != $1.rank ? $0.rank > $1.rank : $0.key < $1.key }.first
            .map { OpeningToFix(family: OpeningKey.family($0.key), side: OpeningKey.side($0.key), moves: $0.moves) }
    }
}

/// How often players in each rating band blunder per phase
/// (public/benchmarks/v1.json, shared with the web).
enum PhaseBenchmark {
    struct Row: Decodable, Sendable { var kind: String; var bucket: String; var value: Double }
    private struct File: Decodable { var data: [Row] }

    static let rows: [Row] = {
        guard let url = Bundle.main.url(forResource: "v1", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode(File.self, from: data))?.data ?? []
    }()
}

/// Everything "Your game" reads, worked out once from the stat rows.
struct GameFacts: Equatable, Sendable {
    /// Below these a share says nothing yet, so the row waits (YourGame.tsx).
    static let minTagged = 10
    static let minBlunders = 20
    static let minOpeningGames = 10
    static let minTimedMoves = 50
    static let topMotifs = 4
    static let topOpenings = 3
    /// One practice session from a row.
    static let sessionSize = 20

    struct MotifCount: Equatable, Sendable { var motif: Motif; var count: Int }

    struct Endgames: Equatable, Sendable {
        var wins = 0, draws = 0, openWins = 0, openDraws = 0
        var total: Int { wins + draws }
        var rescued: Int { total - openWins - openDraws }

        /// `yg.endgames.*`: what's left to take back.
        var fact: String {
            if openWins > 0 { return "\(openWins) \(openWins == 1 ? "win" : "wins") to take back" }
            if openDraws > 0 { return "\(openDraws) \(openDraws == 1 ? "draw" : "draws") to take back" }
            return "Every dropped point won back"
        }
    }

    // Tactics
    var motifs: [MotifCount] = []
    var tagged = 0
    /// Blunders per phase (ids, for the phase drills).
    var phases: [BlunderPhase: [String]] = [:]
    var band = ""
    var benchmark: [BlunderPhase: Double]?
    // Openings, most played first
    var openings: [OpeningTable.Row] = []
    var openingToFix: GameStats.OpeningToFix?
    var endgames = Endgames()
    /// The kind of ending most of the player's own endgames are.
    var endgameType: (type: EndgameType, count: Int)?
    // Winning positions
    var states: [GameStats.State: [String]] = [:]
    // Time trouble
    var clocked = 0
    var lowTime: [String] = []
    var lowTimeByPhase: [BlunderPhase: Int] = [:]
    var longThinks: [String] = []
    var pace: [BlunderPhase: Double] = [:]
    var timedMoves = 0
    // Progress
    var ladder: [SrBucket: Int] = [:]

    /// The pattern that gets the player most. "Defensive mistake" is everything
    /// without a clearer name, so it only leads when there is nothing else.
    var topMotif: MotifCount? { motifs.first { $0.motif != .defensiveMistake } ?? motifs.first }
    var phaseTotal: Int { phases.values.map(\.count).reduce(0, +) }
    var stateTotal: Int { states.values.map(\.count).reduce(0, +) }
    var positions: Int { ladder.values.reduce(0, +) }
    var rank: RankProgress { Ranks.rankFor(ladder[.mastered] ?? 0) }

    var showsTactics: Bool { topMotif != nil && tagged >= Self.minTagged }
    var showsOpenings: Bool { openings.map(\.games).reduce(0, +) >= Self.minOpeningGames }
    var showsEndgames: Bool { endgames.total > 0 }
    var showsWinning: Bool { stateTotal >= Self.minBlunders }
    var showsTime: Bool { clocked >= Self.minBlunders }

    static func == (a: GameFacts, b: GameFacts) -> Bool {
        a.motifs == b.motifs && a.tagged == b.tagged && a.phases == b.phases && a.band == b.band && a.openings == b.openings
            && a.openingToFix == b.openingToFix && a.endgames == b.endgames && a.states == b.states && a.lowTime == b.lowTime
            && a.longThinks == b.longThinks && a.timedMoves == b.timedMoves && a.ladder == b.ladder
    }

    static func from(
        blunders: [BlunderStatRow], games: [GameStatRow], motifs: MotifCounts?, deviations: [OpeningDeviationRow] = [],
        scenarios: [EndgameScenarioRow] = [], preferred: [TimeControlCategory] = []
    ) -> GameFacts {
        var f = GameFacts()
        // Longest since last seen first, so a row's Practice button starts there.
        let tactics = blunders.filter { ($0.kind ?? "tactic") == "tactic" }.enumerated()
            .sorted { ($0.element.lastDrilledAt ?? "", $0.offset) < ($1.element.lastDrilledAt ?? "", $1.offset) }
            .map(\.element)
        f.motifs = GameStats.motifs(motifs?.counts ?? [:]).map { MotifCount(motif: $0.motif, count: $0.count) }
        f.tagged = motifs?.tagged ?? 0
        f.phases = Dictionary(grouping: tactics) { BlunderPhase(parsing: $0.phase) }.mapValues { $0.map(\.id) }
        let ratings = games.filter { $0.rated ?? true }.compactMap(\.userRating)
        if !ratings.isEmpty {
            f.band = GameStats.band(Double(ratings.reduce(0, +)) / Double(ratings.count))
            f.benchmark = GameStats.phaseBenchmark(band: f.band)
        }
        f.openings = OpeningTable.make(games.map(OpeningTable.Game.init), preferred: preferred).rows
        f.openingToFix = GameStats.openingToFix(deviations)

        for s in scenarios {
            let open = s.status != "passed"
            if s.deservedResult == "draw" {
                f.endgames.draws += 1
                if open { f.endgames.openDraws += 1 }
            } else {
                f.endgames.wins += 1
                if open { f.endgames.openWins += 1 }
            }
        }
        let types = Dictionary(grouping: scenarios) { EndgameType.classify(fen: $0.startFen) }
        f.endgameType = EndgameType.allCases.compactMap { t in types[t].map { (type: t, count: $0.count) } }
            .max { $0.count < $1.count }

        let gameById = Dictionary(games.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        for b in tactics {
            if let cp = b.evalBefore { f.states[GameStats.state(evalBefore: cp), default: []].append(b.id) }
            let g = b.gameId.flatMap { gameById[$0] }
            guard GameStats.timeLeftPercent(b, g) != nil else { continue }
            f.clocked += 1
            if GameStats.inTimeTrouble(b, g) {
                f.lowTime.append(b.id)
                f.lowTimeByPhase[BlunderPhase(parsing: b.phase), default: 0] += 1
            }
            if GameStats.isLongThink(b, g) { f.longThinks.append(b.id) }
        }
        let pace = GameStats.pace(games)
        f.pace = pace.seconds
        f.timedMoves = pace.moves
        f.ladder = GameStats.ladder(blunders)
        return f
    }
}
