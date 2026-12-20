import Foundation

/// The player's result from `games.result`, which stores the player-side code
/// (chess.com style: win, resigned, timeout, checkmated, agreed, repetition, …)
/// or a PGN score for uploads.
enum GameOutcome {
    static let losses: Set<String> = ["checkmated", "resigned", "timeout", "abandoned", "lose", "loss"]
    static let draws: Set<String> = ["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient", "draw", "1/2-1/2"]

    static func of(_ g: GameRow) -> String? { of(result: g.result, userColor: g.userColor) }

    static func of(result: String?, userColor: String?) -> String? {
        guard let r = result?.lowercased() else { return nil }
        if r == "win" { return "win" }
        if losses.contains(r) { return "loss" }
        if draws.contains(r) { return "draw" }
        if r == "1-0" || r == "0-1", let color = userColor {
            return (r == "1-0") == (color == "white") ? "win" : "loss"
        }
        return nil
    }

    /// "Lost by resignation": the stored code in words.
    static func text(_ g: GameRow) -> String? {
        guard let code = g.result?.lowercased(), let outcome = of(g) else { return nil }
        switch code {
        case "checkmated": return "Lost by checkmate"
        case "resigned": return "Lost by resignation"
        case "timeout": return "Lost on time"
        case "abandoned": return "Lost, game abandoned"
        case "agreed": return "Draw by agreement"
        case "repetition": return "Draw by repetition"
        case "stalemate": return "Draw by stalemate"
        case "insufficient": return "Draw, not enough pieces"
        case "50move": return "Draw by the 50-move rule"
        case "timevsinsufficient": return "Draw on time"
        default: return outcome == "win" ? "Won" : outcome == "loss" ? "Lost" : "Draw"
        }
    }
}

/// Lichess's estimated-duration buckets (base + 40 × increment), used to keep
/// the rating chart to one time control. Daily games (`1/259200`) are
/// "correspondence".
enum TimeControlBucket: String {
    case bullet, blitz, rapid, classical, correspondence

    var label: String { rawValue.capitalized }

    var icon: PCIcon {
        switch self {
        case .bullet: .bullet
        case .blitz: .blitz
        case .rapid, .classical: .rapid
        case .correspondence: .today
        }
    }

    /// "Blitz 3+0" for "180", "Daily" for a correspondence game.
    static func describe(_ tc: String?) -> String? {
        guard let bucket = of(tc), let tc else { return nil }
        if bucket == .correspondence { return "Daily" }
        let parts = tc.split(separator: "+")
        guard let base = Double(parts[0]) else { return bucket.label }
        let minutes = base / 60
        let m = minutes == minutes.rounded() ? String(Int(minutes)) : String(format: "%g", (minutes * 100).rounded() / 100)
        return "\(bucket.label) \(m)+\(parts.count > 1 ? String(parts[1]) : "0")"
    }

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
