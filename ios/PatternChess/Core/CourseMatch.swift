import Foundation

/// The best course for the player's own games: the scores behind
/// "Recommended for you". Ports `rankCourses` (src/lib/courseRecommend.ts).
enum CourseMatch {
    struct Input {
        struct Opening { var family: String; var color: String?; var games: Int; var costlyExits: Int }
        var openings: [Opening] = []
        var motifs: [String: Int] = [:]
        var phases: [BlunderPhase: Int] = [:]
        var endgameTypes: [EndgameType: Int] = [:]
        var finished: Set<String> = []
    }

    /// Rough share of endgame trouble per kind before any endgame was found.
    private static let prior: [EndgameType: Double] = [
        .rook: 0.4, .pawn: 0.2, .minor: 0.15, .rookMinor: 0.1, .queen: 0.05, .queenMinor: 0.05, .mixed: 0.05,
    ]

    static func best(_ courses: [Course], _ input: Input) -> Course? {
        courses.enumerated()
            .filter { !input.finished.contains($0.element.slug) }
            .map { (course: $0.element, index: $0.offset, score: score($0.element, input)) }
            .filter { $0.score > 0 }
            .min { ($1.score, $0.index) < ($0.score, $1.index) }?.course
    }

    static func score(_ course: Course, _ input: Input) -> Double {
        let keys = course.topic.keys
        switch course.topic.type {
        case "opening":
            let matched = input.openings.filter { keys.contains($0.family) && (course.topic.color == nil || $0.color == course.topic.color) }
            let games = matched.map(\.games).reduce(0, +)
            guard games >= 5 else { return 0 }
            let gameShare = Double(games) / Double(max(1, input.openings.map(\.games).reduce(0, +)))
            let allCostly = input.openings.map(\.costlyExits).reduce(0, +)
            let leakShare = allCostly > 0 ? Double(matched.map(\.costlyExits).reduce(0, +)) / Double(allCostly) : gameShare
            return 0.5 * gameShare + 0.5 * leakShare
        case "motif":
            let count = keys.compactMap { input.motifs[$0] }.reduce(0, +)
            return count >= 3 ? 1.5 * Double(count) / Double(max(1, input.motifs.values.reduce(0, +))) : 0
        default:
            guard let phase = keys.first.flatMap(BlunderPhase.init(rawValue:)), let count = input.phases[phase], count >= 5 else { return 0 }
            var share = Double(count) / Double(max(1, input.phases.values.reduce(0, +)))
            if let type = course.topic.endgameType.flatMap(EndgameType.init(rawValue:)) {
                let total = input.endgameTypes.values.reduce(0, +)
                share *= total > 0 ? Double(input.endgameTypes[type] ?? 0) / Double(total) : prior[type] ?? 0
            }
            return 0.5 * share
        }
    }
}
