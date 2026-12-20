import Foundation

/// The fields scenario derivation reads from a game (`games.scenarioGames`).
struct ScenarioGameRow: Decodable, Sendable {
    var id: String
    var platform: String?
    var result: String?
    var userColor: String?

    enum CodingKeys: String, CodingKey {
        case id, platform, result
        case userColor = "user_color"
    }
}

/// Dropped-point endgames: derivation, verification verdicts and the
/// "trainable" rule. Ports src/services/endgameScenarioService.ts,
/// src/services/endgameScenarioVerifier.ts and `isTrainableScenario` in
/// src/models/endgameScenario.ts, so a player who only uses the app gets the
/// same endgames the website would find.
enum EndgameScenarios {
    /// `TRAINABLE_MIN_START_CP`: a play-out to win starts only from a position
    /// the player was over +1.00 in; one to hold may start level.
    static let trainableMinStartCp = 100
    /// `DESERVED_WIN_CP`: from here the position deserved the win.
    static let deservedWinCp = 300
    /// `LEVEL_VERIFIED_MIN_CP`: a level ending still counts as holdable when
    /// the deep re-check says at least this.
    static let levelVerifiedMinCp = -50

    struct Candidate: Equatable, Sendable {
        var gameId: String
        var blunderId: String
        var startFen: String
        var userColor: String
        var deservedResult: String
        var actualResult: String
    }

    /// `resolveOutcome` for the fields we have: the player-side result code or a PGN score.
    static func outcome(result: String?, userColor: String?) -> String? {
        guard let r = result?.lowercased() else { return nil }
        if r == "win" { return "win" }
        if GameOutcome.losses.contains(r) { return "loss" }
        if GameOutcome.draws.contains(r) { return "draw" }
        if r == "1-0" || r == "0-1", let userColor {
            return (r == "1-0") == (userColor == "white") ? "win" : "loss"
        }
        return nil
    }

    /// `deservedOf`: win from +3.00; a draw between +1.00 and +3.00 in a lost game.
    private static func deserved(_ evalBefore: Int, outcome: String) -> String? {
        if evalBefore >= deservedWinCp { return "win" }
        return evalBefore > trainableMinStartCp && outcome == "loss" ? "draw" : nil
    }

    /// `deriveScenarioCandidates`: one per drawn or lost game, the first
    /// endgame blunder in move order that had something to drop (`deserved`),
    /// else the first one within a pawn of level in a lost game (hold the draw).
    static func derive(games: [ScenarioGameRow], blunders: [BlunderRow]) -> [Candidate] {
        var byGame: [String: [BlunderRow]] = [:]
        for b in blunders { if let g = b.gameId { byGame[g, default: []].append(b) } }
        var out: [Candidate] = []
        for game in games {
            guard let color = game.userColor, color == "white" || color == "black" else { continue }
            guard let outcome = outcome(result: game.result, userColor: color), outcome == "loss" || outcome == "draw" else { continue }
            guard let list = byGame[game.id] else { continue }
            let inOrder = list.sorted { $0.moveNumber < $1.moveNumber }
            let better = inOrder.first { deserved($0.evalBefore ?? 0, outcome: outcome) != nil }
            let level = inOrder.first { b in outcome == "loss" && b.evalBefore.map { abs($0) <= trainableMinStartCp } ?? false }
            guard let b = better ?? level else { continue }
            out.append(Candidate(gameId: game.id, blunderId: b.id, startFen: b.fen, userColor: color,
                                 deservedResult: deserved(b.evalBefore ?? 0, outcome: outcome) ?? "draw",
                                 actualResult: outcome))
        }
        return out
    }

    /// `verdictFor`: keep a win the deep search still rates +3.00, and an ending to hold while it really holds.
    static func keep(deserved: String, userCp: Int) -> Bool {
        userCp >= (deserved == "win" ? deservedWinCp : levelVerifiedMinCp)
    }

    /// `isTrainableScenario`: the deep re-check's eval when there is one, else
    /// the sync eval of the source blunder; a row with neither stays.
    static func isTrainable(_ s: EndgameScenarioRow, startEvalCp: Int?) -> Bool {
        let hold = s.target == .draw
        if s.verifiedAt != nil, let cp = s.verifyEvalCp { return hold ? cp >= levelVerifiedMinCp : cp > trainableMinStartCp }
        if let startEvalCp { return hold ? startEvalCp >= -trainableMinStartCp : startEvalCp > trainableMinStartCp }
        return true
    }

    /// Engine scores are side-to-move relative; flip when the player isn't on move.
    static func userPov(fen: String, userColor: String, scoreCp: Int) -> Int {
        let stm = fen.split(separator: " ").dropFirst().first == "b" ? "black" : "white"
        return stm == userColor ? scoreCp : -scoreCp
    }
}

/// Finds, stores and re-checks dropped-point endgames on the phone (the web's
/// `scanForScenarios` + `startEndgameScenarioVerification`).
@MainActor
final class EndgameScenarioStore {
    static let shared = EndgameScenarioStore()

    /// Source blunder id → its eval before the mistake (cp, player's side).
    private(set) var startEvals: [String: Int] = [:]
    private var upserted = Set<String>()
    private var verifying = false

    /// Derive and upsert any new scenarios, then return every live row.
    func scanAndList() async throws -> [EndgameScenarioRow] {
        let rpc = RPCClient.shared
        if let blunders = try? await rpc.call("blunders.endgameCandidates", as: [BlunderRow].self) {
            for b in blunders { if let ev = b.evalBefore { startEvals[b.id] = ev } }
            let ids = Array(Set(blunders.compactMap(\.gameId)))
            var games: [ScenarioGameRow] = []
            for start in stride(from: 0, to: ids.count, by: 200) {
                let chunk = Array(ids[start..<min(start + 200, ids.count)])
                if let rows = try? await rpc.call(
                    "games.scenarioGames", ["ids": .array(chunk.map { .string($0) })], as: [ScenarioGameRow].self
                ) { games += rows }
            }
            let fresh = EndgameScenarios.derive(games: games, blunders: blunders).filter { !upserted.contains($0.blunderId) }
            if !fresh.isEmpty {
                let rows: [RPCValue?] = fresh.map { c in
                    .object([
                        "game_id": .string(c.gameId), "blunder_id": .string(c.blunderId),
                        "start_fen": .string(c.startFen), "user_color": .string(c.userColor),
                        "deserved_result": .string(c.deservedResult), "actual_result": .string(c.actualResult),
                    ])
                }
                for start in stride(from: 0, to: rows.count, by: 500) {
                    try? await rpc.send("endgameScenarios.upsert", ["rows": .array(Array(rows[start..<min(start + 500, rows.count)]))])
                }
                for c in fresh { upserted.insert(c.blunderId) }
            }
        }
        return try await API.endgameScenarios()
    }

    /// The rows offered for training, with the source blunder's eval attached.
    func trainable(_ rows: [EndgameScenarioRow]) -> [EndgameScenarioRow] {
        rows.compactMap { row in
            var r = row
            r.startEvalCp = row.blunderId.flatMap { startEvals[$0] }
            return EndgameScenarios.isTrainable(r, startEvalCp: r.startEvalCp) ? r : nil
        }
    }

    /// Re-check up to `limit` unverified starts with a short search each and
    /// stamp the verdict. Stops when `shouldStop` says so (a play-out started,
    /// the screen closed, sync needs the engine). Returns whether anything changed.
    func verify(_ rows: [EndgameScenarioRow], limit: Int = 8, ms: Int = 2000,
                shouldStop: @MainActor () -> Bool) async -> Bool {
        guard !verifying else { return false }
        verifying = true
        defer { verifying = false }
        var changed = false
        let todo = rows.filter { $0.verifiedAt == nil && $0.retiredAt == nil }.prefix(limit)
        for row in todo {
            if shouldStop() || Task.isCancelled { break }
            guard let ev = try? await StockfishEngine.shared.evaluate(
                fen: row.startFen, depth: 50, movetimeMs: ms, timeout: TimeInterval(ms) / 1000 + 20
            ) else { break }
            if shouldStop() || Task.isCancelled { break }
            let userCp = EndgameScenarios.userPov(fen: row.startFen, userColor: row.userColor, scoreCp: ev.scoreCp)
            let retire = !EndgameScenarios.keep(deserved: row.deservedResult, userCp: userCp) && row.status != "passed"
            do {
                try await RPCClient.shared.send(
                    "endgameScenarios.markVerified",
                    ["id": .string(row.id), "verifyEvalCp": .int(userCp), "retired": .bool(retire)]
                )
                changed = true
            } catch {
                break
            }
        }
        return changed
    }
}
