import ChessKit
import SwiftUI

/// Step through one game move by move (Chessigma's review layout): board,
/// a note card for the current move, a move strip where your mistakes are
/// marked, and prev/next. At a mistake the board shows what you played (red)
/// and the stronger move (green).
struct GameReviewView: View {
    let game: GameRow
    /// Open at this ply (1-based: after that move), e.g. a Brilliant move from the Games tab.
    var startPly: Int? = nil
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var plies: [ChessLogic.Applied] = []
    @State private var startFen = Position.standard.fen
    @State private var cursor = 0 // 0 = start position, n = after ply n
    @State private var mistakes: [Int: BlunderRow] = [:] // ply index (1-based, the mistake move) → row
    @State private var loading = true
    @State private var loadError: Error?
    @State private var quiz = false

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "vs \(game.opponent ?? "Opponent")", leading: .back) { dismiss() }
            if loading {
                PCLoadingFill()
            } else if let loadError {
                PCErrorState(title: "Couldn't load this game", error: loadError) { Task { await load() } }
            } else {
                GeometryReader { geo in
                    ScrollView {
                        VStack(spacing: 10) {
                            header
                            ChessBoardView(
                                fen: displayedFen,
                                orientation: game.userColor == "black" ? .black : .white,
                                lastMove: arrowsAtMistake.isEmpty ? (cursor > 0 ? plies[cursor - 1].move : nil) : nil,
                                arrows: arrowsAtMistake
                            )
                            // The note and the buttons fit under it without scrolling.
                            .frame(width: min(geo.size.width - 24, max(220, geo.size.height - 250)))
                            noteCard
                            HStack(spacing: 10) {
                                if !mistakes.isEmpty {
                                    Button("Drill \(mistakes.count)") {
                                        router.startDrill(.positions(mistakes.keys.sorted().compactMap { mistakes[$0]?.id }), app: app)
                                    }
                                    .buttonStyle(.pcSecondary)
                                    .accessibilityLabel("Drill \(mistakes.count) mistake\(mistakes.count == 1 ? "" : "s")")
                                    .accessibilityIdentifier("drill-game")
                                }
                                Button("Quiz me") { quiz = true }
                                    .buttonStyle(.pcPrimary)
                                    .accessibilityLabel("Quiz me on this game")
                                    .accessibilityIdentifier("game-quiz")
                            }
                        }
                        .padding(12)
                    }
                    .scrollBounceBehavior(.basedOnSize)
                }
                VStack(spacing: 8) {
                    moveStrip
                    controls
                }
                .padding(.top, 8)
                .background(PC.bg)
                .overlay(alignment: .top) { Rectangle().fill(PC.ink).frame(height: PC.border) }
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .fullScreenCover(isPresented: $quiz) {
            GameQuizView(gameId: game.id)
                .environment(app)
                .environment(router)
        }
        .task { await load() }
        .onAppear { router.gameOpen = true }
        .onDisappear { router.gameOpen = false }
    }

    // MARK: Data

    private func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        let pgn: String, rows: [BlunderRow]
        do {
            async let full = API.game(id: game.id)
            async let found = API.blundersForGames([game.id])
            pgn = try await full.pgn ?? ""
            rows = try await found
        } catch {
            loadError = error
            return
        }
        let (fen, sans) = PGNMoves.parse(pgn)
        startFen = fen
        var out: [ChessLogic.Applied] = []
        var current = fen
        for san in sans {
            guard let uci = ChessLogic.uci(fromSAN: san, in: current), let a = ChessLogic.apply(uci, to: current) else { break }
            out.append(a)
            current = a.fen
        }
        plies = out
        if let startPly { cursor = min(max(0, startPly), out.count) }
        do {
            var map: [Int: BlunderRow] = [:]
            for b in rows where b.drillKind != .opening {
                // The mistake is the move played from `fen`: find that position in the game.
                let epd = ChessLogic.epd(b.fen)
                let positions = [fen] + out.map(\.fen)
                if let idx = positions.firstIndex(where: { ChessLogic.epd($0) == epd }) { map[idx + 1] = b }
            }
            mistakes = map
        }
    }

    // MARK: Display

    /// At a mistake ply, show the position *before* it with both moves drawn.
    private var mistakeHere: BlunderRow? { mistakes[cursor] }

    private var displayedFen: String {
        if mistakeHere != nil { return cursor >= 2 ? plies[cursor - 2].fen : startFen }
        return cursor == 0 ? startFen : plies[cursor - 1].fen
    }

    private var arrowsAtMistake: [BoardArrow] {
        guard let b = mistakeHere, let played = UCIMove(DrillLine.normalize(b.playedMove)) else { return [] }
        var arrows = [BoardArrow(from: played.from, to: played.to, color: PC.incorrect.opacity(0.8))]
        if let best = b.correctMoves?.first.flatMap({ UCIMove(DrillLine.normalize($0.move)) }) {
            arrows.append(BoardArrow(from: best.from, to: best.to, color: PC.correct.opacity(0.85)))
        }
        return arrows
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let o = game.openingFamily ?? game.openingName { Text(o).font(PCFont.headingMD).lineLimit(1) }
            HStack(spacing: 10) {
                if let r = GameOutcome.text(game) { Text(r) }
                if let tc = TimeControlBucket.describe(game.timeControl) { Text(tc) }
            }
            .font(PCFont.mono(13))
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var noteCard: some View {
        CoachCard(tone: mistakeHere != nil ? .wrong : .neutral) {
            VStack(alignment: .leading, spacing: 4) {
                if let b = mistakeHere {
                    Text("\(ChessLogic.san(b.playedMove, in: b.fen)) was a mistake").font(PCFont.headingMD).foregroundStyle(PC.incorrectText)
                    if let best = b.correctMoves?.first {
                        Text("\(ChessLogic.san(best.move, in: b.fen)) was stronger.").font(PCFont.body)
                    }
                    if let motifs = b.motifs, !motifs.isEmpty {
                        FlowRow(spacing: 6) { ForEach(motifs, id: \.self) { Pill(text: Labels.motif[$0] ?? $0) } }
                    }
                } else if cursor == 0 {
                    Text("Start position").font(PCFont.headingMD)
                    Text(!game.isAnalyzed ? "This game hasn't been checked yet." : mistakes.isEmpty ? "No big mistakes in this game." : "\(mistakes.count) mistake\(mistakes.count == 1 ? "" : "s"), in red below.")
                        .font(PCFont.body)
                } else {
                    let a = plies[cursor - 1]
                    Text(moveLabel(cursor)).font(PCFont.headingMD)
                    if a.isMate { Text("Checkmate.").font(PCFont.body) } else if a.isCheck { Text("Check.").font(PCFont.body) }
                }
            }
            // Room for a mistake's two lines, so the buttons below don't jump.
            .frame(maxWidth: .infinity, minHeight: 76, alignment: .topLeading)
        }
    }

    private func moveLabel(_ ply: Int) -> String {
        let startNumber = ChessLogic.moveNumber(startFen)
        let whiteFirst = ChessLogic.sideToMove(startFen) == .white
        let index = ply - 1 + (whiteFirst ? 0 : 1)
        let number = startNumber + index / 2
        return index % 2 == 0 ? "\(number). \(plies[ply - 1].san)" : "\(number)... \(plies[ply - 1].san)"
    }

    private var moveStrip: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(Array(plies.enumerated()), id: \.offset) { i, a in
                        let ply = i + 1
                        let active = ply == cursor
                        Button { cursor = ply } label: {
                            Text(moveLabel(ply).replacingOccurrences(of: "... ", with: "…"))
                                .font(PCFont.mono(14, active ? .semibold : .regular))
                                .foregroundStyle(mistakes[ply] != nil ? (active ? .white : PC.incorrectText) : PC.ink)
                                .padding(.horizontal, 8)
                                .frame(minHeight: 40)
                                .background(active ? (mistakes[ply] != nil ? PC.incorrect : PC.surface) : .clear)
                                .overlay(Rectangle().strokeBorder(active ? PC.ink : .clear, lineWidth: 1.5))
                        }
                        .buttonStyle(PCRowButtonStyle())
                        .id(ply)
                    }
                }
                .padding(.horizontal, 12)
            }
            .onChange(of: cursor) { _, c in withAnimation { proxy.scrollTo(c, anchor: .center) } }
        }
        .frame(height: 42)
    }

    private var controls: some View {
        HStack(spacing: 10) {
            Button { cursor = 0 } label: { Glyph(.first, size: 18) }
                .buttonStyle(.pc(.secondary)).accessibilityLabel("Start").disabled(cursor == 0)
            Button { cursor = max(0, cursor - 1) } label: { Glyph(.back, size: 18) }
                .buttonStyle(.pc(.secondary)).accessibilityLabel("Previous move").disabled(cursor == 0)
            Button { cursor = min(plies.count, cursor + 1) } label: { Glyph(.forward, size: 18) }
                .buttonStyle(.pc(.secondary)).accessibilityLabel("Next move").disabled(cursor >= plies.count)
            Button {
                cursor = mistakes.keys.sorted().first(where: { $0 > cursor }) ?? cursor
            } label: { Glyph(.mistake, size: 20) }
                .buttonStyle(.pc(.secondary)).accessibilityLabel("Next mistake")
                .disabled(mistakes.keys.allSatisfy { $0 <= cursor })
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
    }
}

/// Movetext → SAN list (headers, comments, variations, NAGs and results
/// stripped). Honours a `[FEN]` header for games from a set-up position.
enum PGNMoves {
    static func parse(_ pgn: String) -> (fen: String, sans: [String]) {
        var fen = Position.standard.fen
        var movetext: [String] = []
        for line in pgn.split(separator: "\n", omittingEmptySubsequences: false) {
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("[") {
                if t.hasPrefix("[FEN \""), let end = t.dropFirst(6).firstIndex(of: "\"") {
                    fen = String(t.dropFirst(6)[..<end])
                }
            } else {
                movetext.append(String(line))
            }
        }
        var text = movetext.joined(separator: " ")
        text = strip(text, open: "{", close: "}")
        text = strip(text, open: "(", close: ")")
        text = text.replacingOccurrences(of: ";[^\n]*", with: "", options: .regularExpression)
        let tokens = text.split(whereSeparator: { $0 == " " || $0 == "\n" || $0 == "\t" || $0 == "\r" })
        var sans: [String] = []
        for raw in tokens {
            var tok = String(raw)
            if tok.hasPrefix("$") || ["1-0", "0-1", "1/2-1/2", "*"].contains(tok) { continue }
            if let r = tok.range(of: #"^\d+\.+"#, options: .regularExpression) { tok.removeSubrange(r) }
            tok = tok.trimmingCharacters(in: CharacterSet(charactersIn: "!?"))
            if tok.isEmpty { continue }
            sans.append(tok)
        }
        return (fen, sans)
    }

    private static func strip(_ s: String, open: Character, close: Character) -> String {
        var out = ""
        var depth = 0
        for ch in s {
            if ch == open { depth += 1; continue }
            if ch == close { depth = max(0, depth - 1); continue }
            if depth == 0 { out.append(ch) }
        }
        return out
    }
}
