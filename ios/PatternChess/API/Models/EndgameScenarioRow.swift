import Foundation

/// An `endgame_scenarios` row (endgameScenarios.list: live rows, newest first).
/// One dropped-point play-out per game; on the SR ladder like drills.
struct EndgameScenarioRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var userId: String?
    var gameId: String
    var blunderId: String?
    var startFen: String
    /// `white` | `black`
    var userColor: String
    /// `win` | `draw`: what the position deserved.
    var deservedResult: String
    /// `loss` | `draw`: what the game ended as.
    var actualResult: String
    /// `pending` | `passed` | `failed`
    var status: String
    var attempts: Int?
    var lastPlayedAt: String?
    var createdAt: String?
    var verifiedAt: String?
    var retiredAt: String?
    var verifyEvalCp: Int?
    // SR state
    var cycleNumber: Int?
    var timesCorrect: Int?
    var timesAttempted: Int?
    var lastDrillFailed: Bool?
    var lastDrilledAt: String?
    var nextDrillAt: String?
    // Not columns: set on the phone.
    /// A built-in practice position (Core/PracticeEndgames.swift): from no game (`gameId` is "").
    var practice: Practice?
    /// Eval before the source blunder (cp, the player's side), when it is known.
    var startEvalCp: Int?

    struct Practice: Codable, Hashable, Sendable {
        var positionId: String
        /// The named theme it stands for.
        var name: String?
    }

    enum CodingKeys: String, CodingKey {
        case id
        case userId = "user_id"
        case gameId = "game_id"
        case blunderId = "blunder_id"
        case startFen = "start_fen"
        case userColor = "user_color"
        case deservedResult = "deserved_result"
        case actualResult = "actual_result"
        case status, attempts
        case lastPlayedAt = "last_played_at"
        case createdAt = "created_at"
        case verifiedAt = "verified_at"
        case retiredAt = "retired_at"
        case verifyEvalCp = "verify_eval_cp"
        case cycleNumber = "cycle_number"
        case timesCorrect = "times_correct"
        case timesAttempted = "times_attempted"
        case lastDrillFailed = "last_drill_failed"
        case lastDrilledAt = "last_drilled_at"
        case nextDrillAt = "next_drill_at"
    }

    var lastPlayedDate: Date? { lastPlayedAt.flatMap(ISODate.parse) }
    var nextDrillDate: Date? { nextDrillAt.flatMap(ISODate.parse) }
    var lastDrilledDate: Date? { lastDrilledAt.flatMap(ISODate.parse) }
    var cycle: Int { cycleNumber ?? 0 }
    var side: BoardSide { userColor == "black" ? .black : .white }
    var target: Adjudication.Target { deservedResult == "draw" ? .draw : .win }
    /// `startCp`: the start's eval from the player's side: the re-check's, else the sync one.
    var startCp: Int? { verifyEvalCp ?? startEvalCp }
    /// `isLevelHold`: a level ending the player went on to lose. The goal is
    /// the draw, and the side holding may read slightly worse on the way.
    var isLevelHold: Bool { target == .draw && startCp.map { $0 <= EndgameScenarios.trainableMinStartCp } ?? false }
    /// Holds that play by `Adjudication.practiceHoldRules`.
    var rules: Adjudication.Rules {
        (practice != nil && target == .draw) || isLevelHold ? Adjudication.practiceHoldRules : Adjudication.finishRules
    }
    /// `isScenarioDue` (src/models/endgameScenario.ts): never scheduled, or next_drill_at <= now.
    func isDue(now: Date = Date()) -> Bool { nextDrillDate.map { $0 <= now } ?? true }
}
