import Foundation

/// The review's analysis board: the game as a main line plus the variations
/// played from any position. Ports src/review/moveTree.ts (MoveTreeTests
/// copies its cases). The caller works out SAN and FEN (ChessLogic).
/// A node is a position; `children[0]` is the continuation shown as the line,
/// later children are side lines that branch there.
struct MoveTree: Equatable {
    struct Node: Equatable {
        let id: String
        let parent: String?
        let fen: String
        /// The move that led here (nil at the root).
        let uci: String?
        let san: String?
        let ply: Int
        /// On the game's own moves.
        let main: Bool
        var children: [String]
    }

    struct Move: Equatable {
        let uci: String
        let san: String
        let fen: String
    }

    static let rootId = "root"

    private(set) var nodes: [String: Node]
    private(set) var seq = 1

    /// The game's position after `ply` moves (0 = the start).
    static func mainNodeId(_ ply: Int) -> String { ply == 0 ? rootId : "m\(ply)" }

    init(startFen: String, moves: [Move]) {
        var nodes: [String: Node] = [Self.rootId: Node(id: Self.rootId, parent: nil, fen: startFen, uci: nil, san: nil, ply: 0, main: true, children: [])]
        var parent = Self.rootId
        for (i, m) in moves.enumerated() {
            let id = Self.mainNodeId(i + 1)
            nodes[id] = Node(id: id, parent: parent, fen: m.fen, uci: m.uci, san: m.san, ply: i + 1, main: true, children: [])
            nodes[parent]?.children.append(id)
            parent = id
        }
        self.nodes = nodes
    }

    subscript(_ id: String) -> Node? { nodes[id] }

    /// `addMove`: reuses an existing child with the same move, else starts a side line.
    @discardableResult
    mutating func addMove(from parentId: String, _ move: Move) -> String {
        guard let parent = nodes[parentId] else { return parentId }
        if let existing = parent.children.first(where: { nodes[$0]?.uci == move.uci }) { return existing }
        let id = "v\(seq)"
        seq += 1
        nodes[id] = Node(id: id, parent: parentId, fen: move.fen, uci: move.uci, san: move.san, ply: parent.ply + 1, main: false, children: [])
        nodes[parentId]?.children.append(id)
        return id
    }

    /// `deleteVariation`: removes a side line from `id` on; returns where to go.
    mutating func deleteVariation(_ id: String) -> String {
        guard let node = nodes[id], !node.main, let parent = node.parent else { return id }
        func drop(_ n: String) {
            for c in nodes[n]?.children ?? [] { drop(c) }
            nodes[n] = nil
        }
        drop(id)
        nodes[parent]?.children.removeAll { $0 == id }
        return parent
    }

    func path(to id: String) -> [String] {
        var out: [String] = []
        var cur = nodes[id]
        while let n = cur {
            out.insert(n.id, at: 0)
            cur = n.parent.flatMap { nodes[$0] }
        }
        return out
    }

    func prev(_ id: String) -> String? { nodes[id]?.parent }
    func next(_ id: String) -> String? { nodes[id]?.children.first }

    func lineEnd(_ id: String) -> String {
        var cur = id
        while let n = next(cur) { cur = n }
        return cur
    }

    /// `moveText`: "12. Nf3", "12… Nc6" (numbered) or "Nc6".
    static func moveText(parentFen: String, san: String, numbered: Bool) -> String {
        let parts = parentFen.split(separator: " ")
        let n = parts.count >= 6 ? Int(parts[5]) ?? 1 : 1
        if parts.count < 2 || parts[1] != "b" { return "\(n). \(san)" }
        return numbered ? "\(n)… \(san)" : san
    }

    struct NotationItem: Equatable, Identifiable {
        let id: String
        let text: String
        let main: Bool
    }

    struct NotationLine: Equatable {
        let depth: Int
        var items: [NotationItem]
    }

    /// `notationLines`: the game, broken after any move with side lines, each
    /// side line right there (one deeper), the game carrying on after it.
    func notationLines() -> [NotationLine] {
        var out: [NotationLine] = []
        func item(_ id: String, _ numbered: Bool) -> NotationItem {
            let n = nodes[id]!
            return NotationItem(id: id, text: Self.moveText(parentFen: nodes[n.parent!]!.fen, san: n.san ?? "", numbered: numbered), main: n.main)
        }
        func follow(_ fromId: String, depth: Int, line start: NotationLine, numberedFirst: Bool) {
            var line = start
            var numbered = numberedFirst
            var cur = nodes[fromId]!
            while let cont = cur.children.first {
                line.items.append(item(cont, numbered))
                numbered = false
                let alts = cur.children.dropFirst()
                if !alts.isEmpty {
                    out.append(line)
                    for a in alts {
                        follow(a, depth: depth + 1, line: NotationLine(depth: depth + 1, items: [item(a, true)]), numberedFirst: false)
                    }
                    line = NotationLine(depth: depth, items: [])
                    numbered = true
                }
                cur = nodes[cont]!
            }
            if !line.items.isEmpty { out.append(line) }
        }
        follow(Self.rootId, depth: 0, line: NotationLine(depth: 0, items: []), numberedFirst: true)
        return out
    }
}
