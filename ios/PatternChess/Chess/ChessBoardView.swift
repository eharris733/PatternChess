import ChessKit
import SwiftUI
import UIKit

/// A move in UCI terms ("e2e4", "e7e8q") — the format the server stores
/// (`correct_moves`, `solution_line`) and the engine speaks.
struct UCIMove: Hashable, CustomStringConvertible {
    let from: String
    let to: String
    var promotion: Character?

    init(from: String, to: String, promotion: Character? = nil) {
        self.from = from
        self.to = to
        self.promotion = promotion
    }

    init?(_ uci: String) {
        let chars = Array(uci.lowercased())
        guard chars.count >= 4 else { return nil }
        from = String(chars[0...1])
        to = String(chars[2...3])
        promotion = chars.count >= 5 ? chars[4] : nil
    }

    var uci: String { from + to + (promotion.map { String($0) } ?? "") }
    var description: String { uci }
}

enum BoardSide: String { case white, black
    var opposite: BoardSide { self == .white ? .black : .white }
    init(_ c: Piece.Color) { self = c == .white ? .white : .black }
    var label: String { self == .white ? "White" : "Black" }
}

struct BoardArrow: Hashable {
    var from: String
    var to: String
    var color: Color = PC.correct.opacity(0.8)
}

/// Board square highlight (wrong move, hint origin, …).
struct BoardMark: Hashable {
    var square: String
    var color: Color
}

/// An icon on the corner of a square: the verdict on the piece that moved.
struct BoardBadge: Hashable {
    var square: String
    var icon: PCIcon
}

/// The SwiftUI chess board used on every screen: tap-tap or drag to move,
/// last-move / check / selection highlights, legal-move dots, arrows,
/// promotion picker, coordinates and haptics.
struct ChessBoardView: View {
    let fen: String
    var orientation: BoardSide = .white
    var lastMove: UCIMove? = nil
    /// Which side the user may move (nil = view only).
    var movable: BoardSide? = nil
    var arrows: [BoardArrow] = []
    var marks: [BoardMark] = []
    var showCoordinates = true
    /// Move / capture / check sounds when `fen` changes with a `lastMove` (static boards pass false).
    var sounds = true
    var badge: BoardBadge? = nil
    /// Return true to keep the move on the board (the caller then updates `fen`).
    var onMove: ((UCIMove) -> Void)? = nil
    /// The caller's queued premove (highlighted until it goes back to nil).
    var premove: UCIMove? = nil
    /// Premoves on (opt-in): while it isn't `movable`'s turn the player can
    /// still move their pieces, which queues a premove (nil cancels it). The
    /// board never plays it; the caller does once it's the player's turn.
    var onPremove: ((UCIMove?) -> Void)? = nil

    @State private var selected: String?
    @State private var dragFrom: String?
    @State private var dragPoint: CGPoint?
    @State private var pendingPromotion: (from: String, to: String)?
    @State private var tracker = PieceTracker()

    private var position: Position? { Position(fen: fen) }

    var body: some View {
        GeometryReader { geo in
            let size = min(geo.size.width, geo.size.height)
            let sq = size / 8
            let pos = position
            let pieces = tracker.pieces(for: pos)
            ZStack(alignment: .topLeading) {
                squares(sq: sq, pos: pos)
                if showCoordinates { coordinates(sq: sq) }
                legalDots(sq: sq, pos: pos)
                ForEach(pieces) { p in
                    let isDragged = dragFrom == p.square && dragPoint != nil
                    Image(p.imageName)
                        .resizable()
                        .interpolation(.high)
                        .frame(width: sq, height: sq)
                        .scaleEffect(isDragged ? 1.25 : 1)
                        .position(isDragged ? dragPoint! : center(of: p.square, sq: sq))
                        .zIndex(isDragged ? 10 : 1)
                        .allowsHitTesting(false)
                }
                arrowLayer(sq: sq)
                if let badge { badgeView(badge, sq: sq) }
                if let promo = pendingPromotion, let pos {
                    promotionPicker(sq: sq, to: promo.to, color: pos.sideToMove)
                }
            }
            .frame(width: size, height: size)
            .contentShape(Rectangle())
            .gesture(dragGesture(sq: sq, pos: pos))
            .animation(.easeOut(duration: 0.18), value: tracker.version)
        }
        .aspectRatio(1, contentMode: .fit)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
        .onChange(of: fen) { old, new in
            selected = nil
            pendingPromotion = nil
            // Like the web's BoardPanel: a fen change that comes with a last
            // move is a move; resets (no last move) stay silent.
            guard sounds, lastMove != nil, let next = Position(fen: new) else { return }
            let capture = Self.pieceCount(new) < Self.pieceCount(old)
            let check = kingInCheckSquare(next) != nil
            Sounds.playMove(capture: capture, check: check)
            if check { Haptics.check() } else if capture { Haptics.capture() } else { Haptics.move() }
        }
        .onAppear { Haptics.prepare() }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Chess board")
        .accessibilityValue(fen)
    }

    private static func pieceCount(_ fen: String) -> Int {
        (fen.split(separator: " ").first ?? "").filter { $0.isLetter }.count
    }

    // MARK: Geometry

    private func cell(of square: String) -> (col: Int, row: Int)? {
        let chars = Array(square)
        guard chars.count == 2, let fileIdx = "abcdefgh".firstIndex(of: chars[0]), let rank = Int(String(chars[1])) else { return nil }
        let file = "abcdefgh".distance(from: "abcdefgh".startIndex, to: fileIdx)
        return orientation == .white ? (file, 8 - rank) : (7 - file, rank - 1)
    }

    private func square(at point: CGPoint, sq: CGFloat) -> String? {
        let col = Int(point.x / sq), row = Int(point.y / sq)
        guard (0..<8).contains(col), (0..<8).contains(row) else { return nil }
        let file = orientation == .white ? col : 7 - col
        let rank = orientation == .white ? 8 - row : row + 1
        return "\(Array("abcdefgh")[file])\(rank)"
    }

    private func center(of square: String, sq: CGFloat) -> CGPoint {
        guard let c = cell(of: square) else { return .zero }
        return CGPoint(x: (CGFloat(c.col) + 0.5) * sq, y: (CGFloat(c.row) + 0.5) * sq)
    }

    // MARK: Layers

    private func squares(sq: CGFloat, pos: Position?) -> some View {
        let checkSquare = pos.flatMap { kingInCheckSquare($0) }
        _ = LookModel.shared.key // a new board redraws in place
        let skin = Appearance.boardSkin.map { Image($0.imageName) }
        return Canvas { ctx, _ in
            if let skin { ctx.draw(skin, in: CGRect(x: 0, y: 0, width: sq * 8, height: sq * 8)) }
            for row in 0..<(skin == nil ? 8 : 0) {
                for col in 0..<8 {
                    let rect = CGRect(x: CGFloat(col) * sq, y: CGFloat(row) * sq, width: sq, height: sq)
                    ctx.fill(Path(rect), with: .color((row + col) % 2 == 0 ? PC.boardLight : PC.boardDark))
                }
            }
            func paint(_ square: String?, _ color: Color) {
                guard let square, let c = cell(of: square) else { return }
                ctx.fill(Path(CGRect(x: CGFloat(c.col) * sq, y: CGFloat(c.row) * sq, width: sq, height: sq)), with: .color(color))
            }
            if let lastMove { paint(lastMove.from, PC.boardLastMove); paint(lastMove.to, PC.boardLastMove) }
            if let premove { paint(premove.from, Self.premoveColor); paint(premove.to, Self.premoveColor) }
            for m in marks { paint(m.square, m.color) }
            paint(selected ?? dragFrom, PC.boardSelected)
            if let checkSquare, let c = cell(of: checkSquare) {
                let rect = CGRect(x: CGFloat(c.col) * sq, y: CGFloat(c.row) * sq, width: sq, height: sq)
                ctx.fill(Path(ellipseIn: rect), with: .radialGradient(
                    Gradient(colors: [PC.boardCheck, .clear]),
                    center: CGPoint(x: rect.midX, y: rect.midY), startRadius: 0, endRadius: sq * 0.6))
            }
        }
    }

    /// Premove squares: a cool tint that reads on every theme (chessground's premove blue).
    static let premoveColor = Color(red: 0.08, green: 0.33, blue: 0.62).opacity(0.45)

    /// Dark on every board: the opposite square's colour is only 1.6:1.
    private var coordinateInk: Color { PC.inkFixed.opacity(0.72) }

    private func coordinates(sq: CGFloat) -> some View {
        let files = Array("abcdefgh")
        return ZStack(alignment: .topLeading) {
            ForEach(0..<8, id: \.self) { i in
                let rank = orientation == .white ? 8 - i : i + 1
                Text("\(rank)")
                    .font(PCFont.mono(max(9, sq * 0.19), .semibold))
                    .foregroundStyle(coordinateInk)
                    .position(x: sq * 0.11, y: CGFloat(i) * sq + sq * 0.14)
                let file = files[orientation == .white ? i : 7 - i]
                Text(String(file))
                    .font(PCFont.mono(max(9, sq * 0.19), .semibold))
                    .foregroundStyle(coordinateInk)
                    .position(x: CGFloat(i) * sq + sq * 0.88, y: 8 * sq - sq * 0.13)
            }
        }
        .allowsHitTesting(false)
    }

    private func legalDots(sq: CGFloat, pos: Position?) -> some View {
        let from = selected ?? dragFrom
        let dests = (from != nil && pos != nil) ? legalTargets(from: from!, in: pos!) : []
        return Canvas { ctx, _ in
            for d in dests {
                guard let c = cell(of: d) else { continue }
                let rect = CGRect(x: CGFloat(c.col) * sq, y: CGFloat(c.row) * sq, width: sq, height: sq)
                if pos?.piece(at: Square(d)) != nil {
                    ctx.stroke(Path(ellipseIn: rect.insetBy(dx: sq * 0.06, dy: sq * 0.06)), with: .color(PC.boardMoveDest), lineWidth: sq * 0.08)
                } else {
                    ctx.fill(Path(ellipseIn: rect.insetBy(dx: sq * 0.36, dy: sq * 0.36)), with: .color(PC.boardMoveDest))
                }
            }
        }
        .allowsHitTesting(false)
    }

    /// On the square's top-right corner, kept inside the board's edges.
    private func badgeView(_ b: BoardBadge, sq: CGFloat) -> some View {
        let c = center(of: b.square, sq: sq), size = sq * 0.5
        return Icon(b.icon, size: size)
            .position(x: min(c.x + sq * 0.42, sq * 8 - size / 2), y: max(c.y - sq * 0.42, size / 2))
            .transition(.scale.combined(with: .opacity))
            .zIndex(20)
            .id(b)
    }

    private func arrowLayer(sq: CGFloat) -> some View {
        Canvas { ctx, _ in
            for a in arrows {
                let p1 = center(of: a.from, sq: sq), p2 = center(of: a.to, sq: sq)
                let dx = p2.x - p1.x, dy = p2.y - p1.y
                let len = max(1, sqrt(dx * dx + dy * dy))
                let ux = dx / len, uy = dy / len
                let head = sq * 0.42, width = sq * 0.17
                let tip = CGPoint(x: p2.x - ux * sq * 0.12, y: p2.y - uy * sq * 0.12)
                let base = CGPoint(x: tip.x - ux * head, y: tip.y - uy * head)
                var shaft = Path()
                shaft.move(to: CGPoint(x: p1.x + ux * sq * 0.2, y: p1.y + uy * sq * 0.2))
                shaft.addLine(to: base)
                ctx.stroke(shaft, with: .color(a.color), style: StrokeStyle(lineWidth: width, lineCap: .round))
                var tri = Path()
                tri.move(to: tip)
                tri.addLine(to: CGPoint(x: base.x - uy * head * 0.6, y: base.y + ux * head * 0.6))
                tri.addLine(to: CGPoint(x: base.x + uy * head * 0.6, y: base.y - ux * head * 0.6))
                tri.closeSubpath()
                ctx.fill(tri, with: .color(a.color))
            }
        }
        .allowsHitTesting(false)
    }

    private func promotionPicker(sq: CGFloat, to: String, color: Piece.Color) -> some View {
        let kinds: [(Character, String)] = [("q", "Q"), ("n", "N"), ("r", "R"), ("b", "B")]
        let c = cell(of: to) ?? (0, 0)
        let downward = c.row == 0
        return ZStack(alignment: .topLeading) {
            Color.black.opacity(0.35).frame(width: sq * 8, height: sq * 8)
                .onTapGesture { pendingPromotion = nil }
            ForEach(Array(kinds.enumerated()), id: \.offset) { i, k in
                let row = downward ? c.row + i : c.row - i
                Button {
                    if let p = pendingPromotion {
                        pendingPromotion = nil
                        commit(UCIMove(from: p.from, to: p.to, promotion: k.0))
                    }
                } label: {
                    Image(Appearance.pieceSet.imageName("\(color == .white ? "w" : "b")\(k.1)"))
                        .resizable()
                        .frame(width: sq, height: sq)
                        .background(PC.surface)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                }
                .accessibilityLabel(["q": "Queen", "n": "Knight", "r": "Rook", "b": "Bishop"][k.0] ?? "")
                .position(x: (CGFloat(c.col) + 0.5) * sq, y: (CGFloat(row) + 0.5) * sq)
            }
        }
    }

    // MARK: Rules

    /// True while it's the opponent's move and the caller takes premoves.
    private func premoveMode(_ pos: Position) -> Bool {
        onPremove != nil && movable != nil && BoardSide(pos.sideToMove) != movable
    }

    /// A piece the user may pick up now: their own, on their turn or in premove mode.
    private func canPick(_ piece: Piece, in pos: Position) -> Bool {
        BoardSide(piece.color) == movable && (piece.color == pos.sideToMove || premoveMode(pos))
    }

    private func legalTargets(from: String, in pos: Position) -> [String] {
        guard let piece = pos.piece(at: Square(from)), canPick(piece, in: pos) else { return [] }
        if piece.color != pos.sideToMove { return premoveTargets(from: from, piece: piece, in: pos) }
        let board = Board(position: pos)
        return board.legalMoves(forPieceAt: Square(from)).map(\.notation)
    }

    /// Where a premove may go: the piece's moves as if it were the user's turn,
    /// plus a pawn's diagonals (a capture the reply may make possible), like
    /// chessground. Whether it's legal is decided when it's played.
    private func premoveTargets(from: String, piece: Piece, in pos: Position) -> [String] {
        var parts = pos.fen.split(separator: " ").map(String.init)
        guard parts.count >= 4 else { return [] }
        parts[1] = piece.color == .white ? "w" : "b"
        parts[3] = "-"
        guard let flipped = Position(fen: parts.joined(separator: " ")) else { return [] }
        var targets = Set(Board(position: flipped).legalMoves(forPieceAt: Square(from)).map(\.notation))
        if piece.kind == .pawn {
            let chars = Array(from)
            if let f = "abcdefgh".firstIndex(of: chars[0]), let rank = Int(String(chars[1])) {
                let file = "abcdefgh".distance(from: "abcdefgh".startIndex, to: f)
                let nextRank = rank + (piece.color == .white ? 1 : -1)
                if (1...8).contains(nextRank) {
                    for df in [-1, 1] where (0..<8).contains(file + df) {
                        targets.insert("\(Array("abcdefgh")[file + df])\(nextRank)")
                    }
                }
            }
        }
        return Array(targets)
    }

    private func kingInCheckSquare(_ pos: Position) -> String? {
        switch ChessLogic.status(pos.fen) {
        case .check, .checkmate:
            return pos.pieces.first { $0.kind == .king && $0.color == pos.sideToMove }?.square.notation
        default:
            return nil
        }
    }

    // MARK: Input

    private func dragGesture(sq: CGFloat, pos: Position?) -> some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { value in
                guard movable != nil, let pos, pendingPromotion == nil else { return }
                if dragFrom == nil {
                    guard let s = square(at: value.startLocation, sq: sq) else { return }
                    if let piece = pos.piece(at: Square(s)), canPick(piece, in: pos) {
                        dragFrom = s
                        Haptics.select()
                    } else {
                        return
                    }
                }
                if hypot(value.translation.width, value.translation.height) > 4 {
                    dragPoint = value.location
                }
            }
            .onEnded { value in
                guard let pos, pendingPromotion == nil else { return }
                let target = square(at: value.location, sq: sq)
                if let from = dragFrom, dragPoint != nil {
                    // Drag-and-drop.
                    dragFrom = nil
                    dragPoint = nil
                    if let target, target != from { attempt(from: from, to: target, pos: pos) } else { selected = from }
                    return
                }
                dragFrom = nil
                dragPoint = nil
                // Tap.
                guard let target else { return }
                if let from = selected, from != target, legalTargets(from: from, in: pos).contains(target) {
                    attempt(from: from, to: target, pos: pos)
                } else if let piece = pos.piece(at: Square(target)), canPick(piece, in: pos) {
                    selected = selected == target ? nil : target
                } else {
                    selected = nil
                    // A tap elsewhere cancels a queued premove.
                    if premove != nil { onPremove?(nil) }
                }
            }
    }

    private func attempt(from: String, to: String, pos: Position) {
        guard legalTargets(from: from, in: pos).contains(to) else {
            selected = nil
            return
        }
        if premoveMode(pos) {
            // Premoves promote to a queen, like chessground.
            let promotes = pos.piece(at: Square(from))?.kind == .pawn && (to.hasSuffix("8") || to.hasSuffix("1"))
            selected = nil
            onPremove?(UCIMove(from: from, to: to, promotion: promotes ? "q" : nil))
            return
        }
        if let piece = pos.piece(at: Square(from)), piece.kind == .pawn, to.hasSuffix("8") || to.hasSuffix("1") {
            selected = nil
            pendingPromotion = (from, to)
            return
        }
        commit(UCIMove(from: from, to: to))
    }

    private func commit(_ move: UCIMove) {
        selected = nil
        onMove?(move)
    }
}

/// Keeps a stable identity per piece across positions so a move slides the
/// piece instead of cross-fading it.
@MainActor
final class PieceTracker {
    struct Placed: Identifiable, Equatable {
        let id: Int
        let code: String // "wN"
        let square: String
        var imageName: String { Appearance.pieceSet.imageName(code) }
    }

    private var current: [Placed] = []
    private var lastFen: String?
    private var nextId = 0
    private(set) var version = 0

    func pieces(for pos: Position?) -> [Placed] {
        guard let pos else { return [] }
        let placement = String(pos.fen.split(separator: " ").first ?? "")
        if placement == lastFen { return current }
        lastFen = placement
        let incoming: [(code: String, square: String)] = pos.pieces.map { p in
            let letter: String
            switch p.kind {
            case .pawn: letter = "P"
            case .knight: letter = "N"
            case .bishop: letter = "B"
            case .rook: letter = "R"
            case .queen: letter = "Q"
            case .king: letter = "K"
            }
            return ((p.color == .white ? "w" : "b") + letter, p.square.notation)
        }
        var unusedOld = current
        var result: [Placed] = []
        var pending: [(code: String, square: String)] = []
        // 1. Pieces that stayed put keep their id.
        for p in incoming {
            if let i = unusedOld.firstIndex(where: { $0.code == p.code && $0.square == p.square }) {
                result.append(unusedOld.remove(at: i))
            } else {
                pending.append(p)
            }
        }
        // 2. Moved pieces: nearest old piece of the same kind.
        for p in pending {
            let candidates = unusedOld.enumerated().filter { $0.element.code == p.code }
            if let best = candidates.min(by: { distance($0.element.square, p.square) < distance($1.element.square, p.square) }) {
                unusedOld.remove(at: best.offset)
                result.append(Placed(id: best.element.id, code: p.code, square: p.square))
            } else {
                nextId += 1
                result.append(Placed(id: nextId + 10_000, code: p.code, square: p.square))
            }
        }
        current = result
        version += 1
        return result
    }

    private func distance(_ a: String, _ b: String) -> Int {
        let ca = Array(a), cb = Array(b)
        guard ca.count == 2, cb.count == 2,
              let fa = ca[0].asciiValue, let fb = cb[0].asciiValue,
              let ra = Int(String(ca[1])), let rb = Int(String(cb[1])) else { return 99 }
        return abs(Int(fa) - Int(fb)) + abs(ra - rb)
    }
}

/// Haptics, off when the player turns them off in Account (`pc:haptics`).
/// Generators are kept and prepared, so a buzz lands with the event instead
/// of a beat later.
@MainActor
enum Haptics {
    private static var on: Bool { UserDefaults.standard.object(forKey: "pc:haptics") as? Bool ?? true }
    private static let selection = UISelectionFeedbackGenerator()
    private static let notification = UINotificationFeedbackGenerator()
    private static let soft = UIImpactFeedbackGenerator(style: .soft)
    private static let light = UIImpactFeedbackGenerator(style: .light)
    private static let medium = UIImpactFeedbackGenerator(style: .medium)
    private static let rigid = UIImpactFeedbackGenerator(style: .rigid)
    private static let heavy = UIImpactFeedbackGenerator(style: .heavy)

    /// Warm the generators up (a screen with a board calls this on appear).
    static func prepare() {
        guard on else { return }
        [soft, light, rigid].forEach { $0.prepare() }
        notification.prepare()
    }

    static func select() { if on { selection.selectionChanged(); selection.prepare() } }
    static func success() { if on { notification.notificationOccurred(.success); notification.prepare() } }
    static func error() { if on { notification.notificationOccurred(.error); notification.prepare() } }
    static func warning() { if on { notification.notificationOccurred(.warning); notification.prepare() } }
    static func tap() { if on { light.impactOccurred(); light.prepare() } }
    /// Any quiet move on a board: barely there.
    static func move() { if on { soft.impactOccurred(intensity: 0.55); soft.prepare() } }
    /// A capture: firmer than a plain move.
    static func capture() { if on { rigid.impactOccurred(intensity: 0.8); rigid.prepare() } }
    /// A check: a firm knock.
    static func check() { if on { rigid.impactOccurred(intensity: 1); rigid.prepare() } }
    /// Something new unlocked (a reward, a bot): success, then a firm knock.
    static func unlock() {
        guard on else { return }
        notification.notificationOccurred(.success)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { rigid.impactOccurred() }
    }
    /// A great move (the only move that holds): two quick medium taps.
    static func great() {
        guard on else { return }
        medium.impactOccurred(intensity: 0.9)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.09) { medium.impactOccurred(intensity: 0.7) }
    }
    /// A brilliant move: a rising three-tap flourish that ends heavy.
    static func brilliant() {
        guard on else { return }
        light.impactOccurred(intensity: 0.6)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { medium.impactOccurred(intensity: 0.85) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.17) { heavy.impactOccurred(intensity: 1) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.32) { notification.notificationOccurred(.success) }
    }
}
