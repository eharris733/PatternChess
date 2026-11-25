import Foundation

// English label maps. Raw values are the same string ids the web and the
// server use; `label` is the only source of the user-facing text (never
// hand-roll these in views). Declaration order = the web's display order.

/// SR bucket. Ports `SrBucket` + `SR_BUCKET_LABEL` + `SR_BUCKET_ORDER` (src/models/blunder.ts).
enum SrBucket: String, Codable, CaseIterable, Sendable {
    case new, learning, tryAgain, mastered

    var label: String {
        switch self {
        case .new: return "New"
        case .learning: return "Learning"
        case .tryAgain: return "Try again"
        case .mastered: return "Mastered"
        }
    }
}

/// Trainable-item kind. Ports `DrillKind` + `DRILL_KIND_LABEL` (src/models/blunder.ts).
enum DrillKind: String, Codable, CaseIterable, Sendable {
    case tactic, endgame, opening

    var label: String {
        switch self {
        case .tactic: return "Tactic"
        case .endgame: return "Endgame"
        case .opening: return "Opening"
        }
    }

    /// `parseKind`: anything unknown is a tactic.
    init(parsing raw: String?) { self = raw.flatMap(DrillKind.init(rawValue:)) ?? .tactic }
}

/// Game phase. Ports `BlunderPhase` + `PHASE_LABEL` + `PHASE_ORDER` (src/models/blunder.ts).
enum BlunderPhase: String, Codable, CaseIterable, Sendable {
    case opening, middlegame, endgame

    var label: String {
        switch self {
        case .opening: return "Opening"
        case .middlegame: return "Middlegame"
        case .endgame: return "Endgame"
        }
    }

    /// `parsePhase`: anything unknown is middlegame.
    init(parsing raw: String?) { self = raw.flatMap(BlunderPhase.init(rawValue:)) ?? .middlegame }
}

/// Tactical motif. Ports `Motif` + `MOTIF_LABEL` (src/chess/motifs.ts).
enum Motif: String, Codable, CaseIterable, Sendable {
    case hangingPiece
    case leftPieceHanging
    case missedMate
    case allowedMate
    case missedFork
    case allowedFork
    case missedSkewer
    case allowedSkewer
    case missedPin
    case allowedPin
    case missedDiscoveredAttack
    case allowedDiscoveredAttack
    case backRankWeakness
    case trappedPiece
    case defensiveMistake

    var label: String {
        switch self {
        case .hangingPiece: return "Missed hanging piece"
        case .leftPieceHanging: return "Left a piece hanging"
        case .missedMate: return "Missed mate"
        case .allowedMate: return "Allowed mate"
        case .missedFork: return "Missed fork"
        case .allowedFork: return "Allowed fork"
        case .missedSkewer: return "Missed skewer"
        case .allowedSkewer: return "Allowed skewer"
        case .missedPin: return "Missed pin"
        case .allowedPin: return "Allowed pin"
        case .missedDiscoveredAttack: return "Missed discovered attack"
        case .allowedDiscoveredAttack: return "Allowed discovered attack"
        case .backRankWeakness: return "Back-rank weakness"
        case .trappedPiece: return "Trapped piece"
        case .defensiveMistake: return "Defensive mistake"
        }
    }

    /// `parseMotifs`: keeps the known ids, drops the rest.
    static func parse(_ raw: [String]?) -> [Motif] { (raw ?? []).compactMap(Motif.init(rawValue:)) }
}

/// Endgame family. Ports `EndgameType` + `ENDGAME_TYPE_LABEL` + `ENDGAME_TYPE_ORDER` (src/chess/endgameType.ts).
enum EndgameType: String, Codable, CaseIterable, Sendable {
    case pawn
    case rook
    case minor
    case queen
    case rookMinor = "rook-minor"
    case queenMinor = "queen-minor"
    case mixed

    var label: String {
        switch self {
        case .pawn: return "Pawn endgames"
        case .rook: return "Rook endgames"
        case .minor: return "Minor-piece endgames"
        case .queen: return "Queen endgames"
        case .rookMinor: return "Rook + minor piece"
        case .queenMinor: return "Queen + minor piece"
        case .mixed: return "Mixed endgames"
        }
    }
}

/// Why a move left theory. Ports `DeviationReason` + `DEVIATION_REASON_LABEL` (src/chess/openingDeviation.ts).
enum DeviationReason: String, Codable, CaseIterable, Sendable {
    case notInBook = "not_in_book"
    case losingLine = "losing_line"
    case engineRejected = "engine_rejected"
    case pastBook = "past_book"

    var label: String {
        switch self {
        case .notInBook: return "Left the book"
        case .losingLine: return "Losing line"
        case .engineRejected: return "Popular but unsound"
        case .pastBook: return "Mistake after theory"
        }
    }
}

/// Endgame play-out status. Ports `ScenarioStatus` + `SCENARIO_STATUS_LABEL` (src/models/endgameScenario.ts).
enum ScenarioStatus: String, Codable, CaseIterable, Sendable {
    case pending, passed, failed

    var label: String {
        switch self {
        case .pending: return "Unplayed"
        case .passed: return "Rescued"
        case .failed: return "Try again"
        }
    }

    /// `endgameScenarioFromJson`'s status rule: anything unknown is pending.
    init(parsing raw: String?) { self = raw.flatMap(ScenarioStatus.init(rawValue:)) ?? .pending }
}

/// The label maps keyed by string id, for code that holds raw ids (e.g. decoded rows).
enum Labels {
    private static func map<E: CaseIterable & RawRepresentable>(_ label: (E) -> String) -> [String: String]
    where E.RawValue == String {
        Dictionary(uniqueKeysWithValues: E.allCases.map { ($0.rawValue, label($0)) })
    }

    /// `SR_BUCKET_LABEL`.
    static let srBucket: [String: String] = map { (b: SrBucket) in b.label }
    /// `DRILL_KIND_LABEL`.
    static let drillKind: [String: String] = map { (k: DrillKind) in k.label }
    /// `PHASE_LABEL`.
    static let phase: [String: String] = map { (p: BlunderPhase) in p.label }
    /// `MOTIF_LABEL`.
    static let motif: [String: String] = map { (m: Motif) in m.label }
    /// `ENDGAME_TYPE_LABEL`.
    static let endgameType: [String: String] = map { (t: EndgameType) in t.label }
    /// `MOVE_CLASSIFICATION_LABEL`.
    static let moveClassification: [String: String] = map { (c: MoveClassification) in c.label }
    /// `DEVIATION_REASON_LABEL`.
    static let deviationReason: [String: String] = map { (r: DeviationReason) in r.label }
    /// `SCENARIO_STATUS_LABEL`.
    static let scenarioStatus: [String: String] = map { (s: ScenarioStatus) in s.label }
    /// `COMMITMENT_LABEL` (src/lib/dailyGoal.ts).
    static let commitment: [String: String] = map { (l: CommitmentLevel) in l.label }
}
