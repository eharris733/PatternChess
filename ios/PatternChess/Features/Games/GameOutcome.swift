import Foundation

/// The player's result from `games.result`, which stores the player-side code
/// (chess.com style: win, resigned, timeout, checkmated, agreed, repetition, …)
/// or a PGN score for uploads.
enum GameOutcome {
    static let losses: Set<String> = ["checkmated", "resigned", "timeout", "abandoned", "lose", "loss"]
    static let draws: Set<String> = ["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient", "draw", "1/2-1/2"]

    static func of(_ g: GameRow) -> String? {
        guard let r = g.result?.lowercased() else { return nil }
        if r == "win" { return "win" }
        if losses.contains(r) { return "loss" }
        if draws.contains(r) { return "draw" }
        if r == "1-0" || r == "0-1", let color = g.userColor {
            return (r == "1-0") == (color == "white") ? "win" : "loss"
        }
        return nil
    }
}

/// Lichess's estimated-duration buckets (base + 40 × increment), used to keep
/// the rating chart to one time control. Daily games (`1/259200`) are
/// "correspondence".
enum TimeControlBucket: String {
    case bullet, blitz, rapid, classical, correspondence

    var label: String { rawValue.capitalized }

    static func of(_ tc: String?) -> TimeControlBucket? {
        guard let tc, !tc.isEmpty, tc != "-" else { return nil }
        if tc.contains("/") { return .correspondence }
        let parts = tc.split(separator: "+")
        guard let base = Double(parts.first ?? "") else { return nil }
        let inc = parts.count > 1 ? Double(parts[1]) ?? 0 : 0
        let est = base + 40 * inc
        if est < 180 { return .bullet }
        if est < 480 { return .blitz }
        if est < 1500 { return .rapid }
        return .classical
    }
}
