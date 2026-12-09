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
    /// `TRAINABLE_MIN_START_CP`: a play-out starts only from a position the
    /// player was over +1.00 in (the fail rule is a negative score).
    static let trainableMinStartCp = 100
    /// `DESERVED_WIN_CP`: from here the position deserved the win.
    static let deservedWinCp = 300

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

    /// `deriveScenarioCandidates`: the first endgame blunder per drawn or lost
    /// game that started over +1.00 (win target from +3.00, draw target
    /// between +1.00 and +3.00 in a lost game).
    static func derive(games: [ScenarioGameRow], blunders: [BlunderRow]) -> [Candidate] {
        var byGame: [String: [BlunderRow]] = [:]
        for b in blunders { if let g = b.gameId { byGame[g, default: []].append(b) } }
        var out: [Candidate] = []
        for game in games {
            guard let color = game.userColor, color == "white" || color == "black" else { continue }
            guard let outcome = outcome(result: game.result, userColor: color), outcome == "loss" || outcome == "draw" else { continue }
            guard let list = byGame[game.id] else { continue }
            for b in list.sorted(by: { $0.moveNumber < $1.moveNumber }) {
                let ev = b.evalBefore ?? 0
                var deserved: String?
                if ev >= deservedWinCp { deserved = "win" }
                else if ev > trainableMinStartCp && outcome == "loss" { deserved = "draw" }
                guard let deserved else { continue }
                out.append(Candidate(gameId: game.id, blunderId: b.id, startFen: b.fen, userColor: color,
                                     deservedResult: deserved, actualResult: outcome))
                break
            }
        }
        return out
    }

    /// `verdictFor`: keep a start the deep search still rates over +1.00 (+3.00 for a win).
    static func keep(deserved: String, userCp: Int) -> Bool {
        deserved == "win" ? userCp >= deservedWinCp : userCp > trainableMinStartCp
    }

    /// `isTrainableScenario`: the deep re-check's eval when there is one, else
    /// the sync eval of the source blunder; a row with neither stays.
    static func isTrainable(_ s: EndgameScenarioRow, startEvalCp: Int?) -> Bool {
        if s.verifiedAt != nil, let cp = s.verifyEvalCp { return cp > trainableMinStartCp }
        if let startEvalCp { return startEvalCp > trainableMinStartCp }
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

    /// The rows offered for training.
    func trainable(_ rows: [EndgameScenarioRow]) -> [EndgameScenarioRow] {
        rows.filter { EndgameScenarios.isTrainable($0, startEvalCp: $0.blunderId.flatMap { startEvals[$0] }) }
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
