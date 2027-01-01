import Foundation

/// The built-in practice endgames (src/services/practiceEndgames.ts): an
/// engine-checked set bundled from the website. Each one becomes an
/// `EndgameScenarioRow` with `practice` set, so the play-out and the mastery
/// ladder treat it like an endgame from the player's own games. Progress is
/// one `endgame_practice` row per position played.
enum PracticeEndgames {
    struct Position: Decodable, Sendable {
        var id: String
        var fen: String
        /// `win` | `draw`.
        var target: String
        var color: String
        var type: String
        /// The named theme it stands for, when it has one.
        var name: String?
    }

    /// The player's progress on one position (`endgamePractice.list`).
    struct Progress: Decodable, Sendable {
        var positionId: String
        var status: String?
        var attempts: Int?
        var lastPlayedAt: String?
        var cycleNumber: Int?
        var timesCorrect: Int?
        var timesAttempted: Int?
        var lastDrillFailed: Bool?
        var lastDrilledAt: String?
        var nextDrillAt: String?

        enum CodingKeys: String, CodingKey {
            case positionId = "position_id"
            case status, attempts
            case lastPlayedAt = "last_played_at"
            case cycleNumber = "cycle_number"
            case timesCorrect = "times_correct"
            case timesAttempted = "times_attempted"
            case lastDrillFailed = "last_drill_failed"
            case lastDrilledAt = "last_drilled_at"
            case nextDrillAt = "next_drill_at"
        }
    }

    /// `PRACTICE_POSITIONS`.
    static let positions: [Position] = {
        guard let url = Bundle.main.url(forResource: "practiceEndgames", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let list = try? JSONDecoder().decode([Position].self, from: data)
        else {
            assertionFailure("practiceEndgames.json missing from the bundle")
            return []
        }
        return list
    }()

    /// `practiceScenarios`: the whole set, with the player's progress where they have some.
    static func scenarios(_ rows: [Progress] = []) -> [EndgameScenarioRow] {
        let byId = Dictionary(rows.map { ($0.positionId, $0) }, uniquingKeysWith: { _, new in new })
        return positions.map { p in
            let r = byId[p.id]
            return EndgameScenarioRow(
                id: "practice:\(p.id)", gameId: "", startFen: p.fen, userColor: p.color,
                deservedResult: p.target, actualResult: "loss", status: r?.status ?? "pending",
                attempts: r?.attempts, lastPlayedAt: r?.lastPlayedAt, cycleNumber: r?.cycleNumber,
                timesCorrect: r?.timesCorrect, timesAttempted: r?.timesAttempted,
                lastDrillFailed: r?.lastDrillFailed, lastDrilledAt: r?.lastDrilledAt, nextDrillAt: r?.nextDrillAt,
                practice: .init(positionId: p.id, name: p.name)
            )
        }
    }

    /// `practiceOrder`: started ones that are due again, then new ones, then whatever comes back soonest.
    static func order(_ list: [EndgameScenarioRow], now: Date = Date()) -> [EndgameScenarioRow] {
        func rank(_ s: EndgameScenarioRow) -> Int { s.nextDrillDate.map { $0 <= now ? 0 : 2 } ?? 1 }
        return list.sorted { a, z in
            let ra = rank(a), rz = rank(z)
            if ra != rz { return ra < rz }
            return (a.nextDrillDate ?? .distantPast) < (z.nextDrillDate ?? .distantPast)
        }
    }
}

extension API {
    /// `getPracticeEndgames`: the built-in set with the player's progress.
    static func practiceEndgames() async throws -> [EndgameScenarioRow] {
        PracticeEndgames.scenarios(try await RPCClient.shared.call("endgamePractice.list", as: [PracticeEndgames.Progress].self))
    }

    /// `updatePracticeSr`: a practice result on the ladder. A play-out with a
    /// take back on a position never scheduled keeps it due: no next date.
    static func updateEndgamePracticeSr(positionId: String, patch: EndgameScenarioSrPatch, scheduled: Bool,
                                          solved: Bool = false, missed: Bool = false) async throws -> DrillGold? {
        var fields: [String: RPCValue?] = [
            "status": .string(patch.status.rawValue), "attempts": .int(patch.attempts),
            "last_played_at": .string(patch.lastPlayedAt), "cycle_number": .int(patch.cycleNumber),
            "times_correct": .int(patch.timesCorrect), "times_attempted": .int(patch.timesAttempted),
            "last_drill_failed": .bool(patch.lastDrillFailed), "last_drilled_at": .string(patch.lastDrilledAt),
        ]
        if scheduled { fields["next_drill_at"] = .string(patch.nextDrillAt) }
        return try await RPCClient.shared.call("endgamePractice.updateSr", [
            "positionId": .string(positionId), "patch": .object(fields), "solved": .bool(solved), "missed": .bool(missed),
        ], as: DrillWriteReply?.self)?.gold
    }

    /// The named endings whose lesson the player finished.
    static func endgameLessonsDone() async throws -> [String] {
        try await RPCClient.shared.call("endgameLessons.list", as: [String].self)
    }

    static func markEndgameLessonDone(_ theme: EndgameTheme) async throws {
        try await RPCClient.shared.send("endgameLessons.markDone", ["lesson": .string(theme.rawValue)])
    }
}
