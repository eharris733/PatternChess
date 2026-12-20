import Foundation

/// Which openings the player left out of the daily plan (`profiles.opening_focus`),
/// and the plan's order of opening drills. Ports src/lib/openingFocus.ts: keys
/// are `<family>|w` / `<family>|b`; `working` is kept but no longer read.
struct OpeningFocus: Codable, Hashable, Sendable {
    var working: [String] = []
    var out: [String] = []

    static let maxKeys = 40
    private static let maxKeyLength = 120

    init(working: [String] = [], out: [String] = []) {
        self.working = working
        self.out = out
    }

    /// `sanitizeOpeningFocus`: valid keys only, no duplicates, capped, and an
    /// opening left out is never also in `working`.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self = Self.sanitize(working: (try? c.decode([JSONValue].self, forKey: .working)) ?? [],
                             out: (try? c.decode([JSONValue].self, forKey: .out)) ?? [])
    }

    static func sanitize(working: [JSONValue], out: [JSONValue]) -> OpeningFocus {
        let left = keyList(out)
        return OpeningFocus(working: keyList(working).filter { !left.contains($0) }, out: left)
    }

    private static func keyList(_ values: [JSONValue]) -> [String] {
        var seen: [String] = []
        for v in values {
            guard case .string(let s) = v, validKey(s), !seen.contains(s) else { continue }
            seen.append(s)
        }
        return Array(seen.prefix(maxKeys))
    }

    private static func validKey(_ s: String) -> Bool {
        guard s.count <= maxKeyLength, let bar = s.lastIndex(of: "|"), bar != s.startIndex else { return false }
        let side = s[s.index(after: bar)...]
        return (side == "w" || side == "b") && !s[..<bar].trimmingCharacters(in: .whitespaces).isEmpty
    }

    func isLeftOut(_ key: String) -> Bool { out.contains(key) }

    /// `withFocusState(focus, key, 'out' | 'in')`.
    static func setting(_ focus: OpeningFocus?, key: String, leftOut: Bool) -> OpeningFocus {
        var next = focus ?? OpeningFocus()
        next.working.removeAll { $0 == key }
        next.out.removeAll { $0 == key }
        if leftOut { next.out.append(key) }
        next.out = Array(next.out.suffix(maxKeys))
        return next
    }

    /// The `profile.update` value.
    var rpcValue: RPCValue {
        .object(["working": .array(working.map { .string($0) }), "out": .array(out.map { .string($0) })])
    }
}

extension OpeningFocus {
    /// Back from `rpcValue` (a patch applied locally).
    init?(rpc: RPCValue?) {
        guard case .object(let o)? = rpc else { return nil }
        func list(_ key: String) -> [String] {
            guard case .array(let items)?? = o[key] else { return [] }
            return items.compactMap { if case .string(let s)? = $0 { return s } else { return nil } }
        }
        self.init(working: list("working"), out: list("out"))
    }
}

/// `openingKey` and friends.
enum OpeningKey {
    static func make(_ family: String, _ side: BoardSide) -> String { "\(family)|\(side == .white ? "w" : "b")" }
    static func family(_ key: String) -> String { String(key.dropLast(2)) }
    static func side(_ key: String) -> BoardSide { key.hasSuffix("|w") ? .white : .black }

    /// `drillOpeningKey`: the family stored with the drill and the side the player had.
    static func of(_ drill: BlunderRow) -> String? {
        guard let family = drill.drillData?.openingFamily, !family.isEmpty else { return nil }
        return make(family, ChessLogic.sideToMove(drill.fen))
    }

    /// `planOpeningDrills`: left-out openings never show up, the most-played
    /// ones come first, the rest keep their order.
    static func planDrills(_ drills: [BlunderRow], focus: OpeningFocus?, games: [String: Int] = [:]) -> [BlunderRow] {
        let left = Set(focus?.out ?? [])
        let kept = drills.filter { d in of(d).map { !left.contains($0) } ?? true }
        let played = { (d: BlunderRow) in of(d).flatMap { games[$0] } ?? 0 }
        return kept.enumerated()
            .sorted { (played($1.element), $0.offset) < (played($0.element), $1.offset) }
            .map(\.element)
    }
}
