import ChessKit
import Foundation

// Port of src/chess/openingClassifier.ts: a game's opening comes from the
// board, never from PGN headers. Replay the moves and keep the DEEPEST
// position found in the bundled book (src/generated/openingBook.json:
// EPD → "<eco>|<name>"), so transpositions land on the same opening.
//
// EPD parity is load-bearing (tests/fixtures/epd-parity.json). The book keys
// are chess.js 1.x EPDs, and ChessKit's FEN differs from chess.js in two ways
// that `OpeningClassifier.normalizedFEN` fixes:
//  - ChessKit writes the en-passant square after EVERY double push; chess.js
//    only when a side-to-move pawn can legally capture en passant.
//  - ChessKit keeps a castling right when the rook is captured on its home
//    square; chess.js drops it.

/// `ClassifiedOpening`.
struct ClassifiedOpening: Hashable, Sendable {
    /// ECO code of the deepest matched book line, e.g. "B90".
    var eco: String
    /// Full opening name, e.g. "Sicilian Defense: Najdorf Variation".
    var name: String
    /// Grouping key (`games.opening_family`): the name up to the first colon.
    var family: String
}

/// The decoded book (`OpeningBook`).
final class OpeningBook: Sendable {
    let version: Int
    /// Deepest line in the book; walking past it can never match.
    let maxPlies: Int
    let entries: [String: String]

    init(version: Int, maxPlies: Int, entries: [String: String]) {
        self.version = version
        self.maxPlies = maxPlies
        self.entries = entries
    }

    private struct Wire: Decodable {
        let version: Int?
        let maxPlies: Int
        let entries: [String: String]
    }

    convenience init(data: Data) throws {
        let wire = try JSONDecoder().decode(Wire.self, from: data)
        self.init(version: wire.version ?? 1, maxPlies: wire.maxPlies, entries: wire.entries)
    }

    convenience init(contentsOf url: URL) throws {
        try self.init(data: Data(contentsOf: url))
    }

    // MARK: Lazy bundled copy

    enum LoadError: LocalizedError {
        case missingResource
        var errorDescription: String? { "openingBook.json is missing from the app bundle" }
    }

    private static let lock = NSLock()
    nonisolated(unsafe) private static var cached: OpeningBook?

    /// `loadOpeningBook`: the bundled `openingBook.json` (~429 KB), decoded once
    /// on first use and cached for the process. Thread-safe; call it off the
    /// main actor (the first decode takes a moment).
    static func bundled() throws -> OpeningBook {
        lock.lock()
        defer { lock.unlock() }
        if let cached { return cached }
        guard let url = Bundle.main.url(forResource: "openingBook", withExtension: "json") else {
            throw LoadError.missingResource
        }
        let book = try OpeningBook(contentsOf: url)
        cached = book
        return book
    }
}

enum OpeningClassifier {
    /// `MIN_CLASSIFY_PLIES`: shorter games are aborts/scratch games and stay unclassified.
    static let minClassifyPlies = 4

    /// `openingFamilyOf`: "Sicilian Defense: Najdorf" → "Sicilian Defense".
    static func family(of name: String) -> String {
        let head = name.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).first
            .map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        return head.isEmpty ? name.trimmingCharacters(in: .whitespaces) : head
    }

    static func parseEntry(_ value: String) -> ClassifiedOpening? {
        guard let sep = value.firstIndex(of: "|") else { return nil }
        let eco = String(value[..<sep])
        let name = String(value[value.index(after: sep)...])
        guard !eco.isEmpty, !name.isEmpty else { return nil }
        return ClassifiedOpening(eco: eco, name: name, family: family(of: name))
    }

    /// `classifyMoves`: replay SAN from the standard start; the deepest book
    /// hit wins, and the walk continues past a miss so a line that leaves the
    /// book and transposes back still resolves to the deeper opening. An
    /// illegal/unparseable move ends the walk, keeping what matched so far.
    static func classify(sans: [String], book: OpeningBook) -> ClassifiedOpening? {
        guard sans.count >= minClassifyPlies else { return nil }
        var fen = Position.standard.fen
        var best: String?
        for san in sans.prefix(min(sans.count, book.maxPlies)) {
            guard let next = play(san, from: fen) else { break }
            fen = next
            if let hit = book.entries[ChessLogic.epd(fen)] { best = hit }
        }
        return best.flatMap(parseEntry)
    }

    /// `classifyPgnWithBook`. Games from a set-up position (a `[FEN]` other
    /// than the start: Chess960, "from position") are not openings → nil.
    static func classify(pgn: String, book: OpeningBook) -> ClassifiedOpening? {
        let parsed = PGNMoves.parse(pgn)
        guard ChessLogic.epd(parsed.fen) == ChessLogic.epd(Position.standard.fen) else { return nil }
        return classify(sans: parsed.sans, book: book)
    }

    /// `classifyPosition`: the book's name for exactly this position, or nil.
    /// `fen` must already be chess.js-shaped (see `normalizedFEN`).
    static func classifyPosition(fen: String, book: OpeningBook) -> ClassifiedOpening? {
        book.entries[ChessLogic.epd(fen)].flatMap(parseEntry)
    }

    /// The book key (chess.js EPD) for the position after playing `sans` from `startFEN`.
    static func epd(afterSANs sans: [String], from startFEN: String = Position.standard.fen) -> String? {
        var fen = startFEN
        for san in sans {
            guard let next = play(san, from: fen) else { return nil }
            fen = next
        }
        return ChessLogic.epd(fen)
    }

    /// One SAN move on a (normalised) FEN; returns the normalised FEN after it.
    static func play(_ san: String, from fen: String) -> String? {
        guard let uci = ChessLogic.uci(fromSAN: san, in: fen),
              let applied = ChessLogic.apply(uci, to: fen) else { return nil }
        return normalizedFEN(applied.fen, after: uci)
    }

    // MARK: - chess.js FEN parity

    /// Rewrites ChessKit's FEN (after `move`) the way chess.js writes it:
    /// drops castling rights whose king/rook square the move touched (a rook
    /// captured at home included) and keeps the en-passant square only when a
    /// side-to-move pawn can legally capture there.
    static func normalizedFEN(_ fen: String, after move: UCIMove?) -> String {
        var parts = fen.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        guard parts.count >= 4 else { return fen }

        if let move, parts[2] != "-" {
            var rights = parts[2]
            for square in [move.from, move.to] {
                let lost: String
                switch square {
                case "e1": lost = "KQ"
                case "e8": lost = "kq"
                case "h1": lost = "K"
                case "a1": lost = "Q"
                case "h8": lost = "k"
                case "a8": lost = "q"
                default: lost = ""
                }
                rights.removeAll { lost.contains($0) }
            }
            parts[2] = rights.isEmpty ? "-" : rights
        }

        if parts[3] != "-" && !enPassantCapturable(fen: parts.joined(separator: " "), square: parts[3]) {
            parts[3] = "-"
        }
        return parts.joined(separator: " ")
    }

    /// True when a pawn of the side to move can legally capture on `square`
    /// (pins and discovered checks included, like chess.js).
    static func enPassantCapturable(fen: String, square: String) -> Bool {
        let chars = Array(square)
        guard chars.count == 2, let file = chars[0].asciiValue, let rank = chars[1].wholeNumberValue,
              let position = Position(fen: fen) else { return false }
        let white = ChessLogic.sideToMove(fen) == .white
        // White captures onto rank 6 from rank 5; Black onto rank 3 from rank 4.
        guard rank == (white ? 6 : 3) else { return false }
        let fromRank = white ? 5 : 4
        let board = Board(position: position)
        for df in [-1, 1] {
            let f = Int(file) + df
            guard f >= 97, f <= 104 else { continue }
            let from = "\(Character(UnicodeScalar(UInt8(f))))\(fromRank)"
            guard let piece = position.piece(at: Square(from)), piece.kind == .pawn,
                  piece.color == (white ? .white : .black) else { continue }
            if board.canMove(pieceAt: Square(from), to: Square(square)) { return true }
        }
        return false
    }
}
