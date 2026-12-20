import SwiftUI

/// The lesson on the board: the chapter (a list behind it) and "Watch the
/// video" with its still, the board, one segment per move to find, and what
/// the creator said since your last move. Whose move it is and the one button
/// live in the screen's bottom bar (`LessonActionBar`).
///
/// Give it the screen's height (not a ScrollView): the board takes what it can
/// and only a long note or the move list scrolls, so the lesson itself never
/// does. Ports the phone layout of src/components/courses/LessonPlayer.tsx.
struct LessonPlayerView: View {
    @Bindable var model: LessonPlayerModel
    /// The clip's title, for VoiceOver.
    var videoTitle: String = ""
    /// A quote's timestamp was tapped (the clip opens in the board's place).
    var onShowVideo: () -> Void = {}
    @State private var chaptersShown = false
    @Environment(\.openURL) private var openURL

    private var drill: LessonDrill { model.drill }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            stage.layoutPriority(1)
            panel
        }
        .foregroundStyle(PC.ink)
        .onAppear { model.begin() }
        .onChange(of: model.syncKey, initial: true) { model.sync() }
        .onChange(of: drill.totalMisses) { old, new in
            guard new > old else { return }
            Haptics.error()
            Sounds.play(.incorrect)
        }
        .onChange(of: drill.phase) { _, phase in
            guard phase == .done else { return }
            Haptics.success()
            Sounds.play(.correct)
        }
        .sheet(isPresented: $chaptersShown) { chapterList }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lesson-player")
    }

    // MARK: Header

    private var header: some View {
        HStack(spacing: 8) {
            Button { chaptersShown = true } label: {
                HStack(spacing: 8) {
                    if model.chapters.count > 1 {
                        Text("\(model.index + 1)/\(model.chapters.count)")
                            .font(PCFont.mono(14, .semibold))
                            .accessibilityIdentifier("course-chapter-label")
                    }
                    Text(model.chapter.name)
                        .font(PCFont.inter(14, .semibold, relativeTo: .subheadline))
                        .lineLimit(2)
                        .minimumScaleFactor(0.85)
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Glyph(.down, size: 12)
                }
                .padding(.horizontal, 10)
                .frame(height: 48)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .contentShape(Rectangle())
            }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityHint("Chapters")
            .accessibilityIdentifier("lesson-chapters-toggle")
            if let video = model.video { videoButton(video) }
        }
    }

    private func videoButton(_ video: LessonPlayerModel.Video) -> some View {
        Button {
            if model.videoOpen { model.closeVideo() } else { model.openVideo() }
        } label: {
            HStack(spacing: 0) {
                VideoStill(videoId: video.id).frame(height: 44)
                Text(model.videoOpen ? "Close\nvideo" : "Watch the\nvideo")
                    .font(PCFont.inter(14, .semibold, relativeTo: .subheadline))
                    .multilineTextAlignment(.leading)
                    .padding(.horizontal, 8)
            }
            .fixedSize()
            .frame(height: 48)
            .background(PC.action.opacity(0.2))
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .contentShape(Rectangle())
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel(model.videoOpen ? LessonCopy.closeVideo : LessonCopy.watchVideo)
        .accessibilityIdentifier("lesson-video-toggle")
    }

    /// The board, or the clip (which shows its own board) in its place.
    @ViewBuilder private var stage: some View {
        if model.videoOpen, let video = model.video {
            LessonVideoPanel(video: video, controller: model.videoController, marks: model.marks,
                             moment: model.moment ?? model.videoAt)
        } else {
            board
        }
    }

    private var board: some View {
        let side = model.chapter.learnerSide
        return ChessBoardView(
            fen: model.boardFen,
            orientation: side,
            lastMove: model.boardLastMove,
            movable: model.boardMovable ? side : nil,
            arrows: model.shapes.compactMap { s in s.dest.map { BoardArrow(from: s.orig, to: $0, color: Self.brush(s.brush)) } },
            marks: model.shapes.filter { $0.dest == nil }.map { BoardMark(square: $0.orig, color: Self.brush($0.brush).opacity(0.6)) },
            onMove: { drill.play($0.uci) }
        )
        .aspectRatio(1, contentMode: .fit)
        .accessibilityIdentifier("course-board")
        // Gold around the board: your move.
        .padding(4)
        .overlay(Rectangle().strokeBorder(model.boardMovable ? PC.goldDark : .clear, lineWidth: 4))
        .frame(maxWidth: .infinity)
        .padding(.horizontal, -4)
    }

    static func brush(_ name: String) -> Color {
        switch name {
        case "red": PC.incorrect.opacity(0.8)
        case "blue": PC.inaccuracy.opacity(0.8)
        case "yellow": PC.action.opacity(0.95)
        default: PC.correct.opacity(0.8)
        }
    }

    // MARK: Panel

    private var panel: some View {
        let s = model.segments
        return VStack(alignment: .leading, spacing: 8) {
            SessionSegments(results: s.results, total: max(1, s.total), current: s.current)
                .accessibilityIdentifier("course-progress")
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    // First, so opening them shows something without scrolling.
                    if model.movesOpen {
                        LessonMovesView(model: model)
                        Rectangle().fill(PC.ink.opacity(0.15)).frame(height: PC.border)
                    }
                    if let line = model.lineLabel {
                        Text(line).font(PCFont.inter(14, .semibold, relativeTo: .subheadline))
                            .accessibilityIdentifier("course-line-label")
                    }
                    if let text = model.refutationSentence {
                        Text(text).font(PCFont.body).accessibilityIdentifier("course-refutation-text")
                    }
                    ForEach(Array(model.said.enumerated()), id: \.offset) { _, note in
                        LessonNoteView(model: model, note: note, onShowVideo: onShowVideo)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 2)
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(minHeight: 84)
            // Something new to read starts at its first line.
            .id("\(model.index)|\(drill.notes.map(\.text).joined())|\(drill.message ?? "")")
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("course-coach")
        }
    }

    // MARK: Chapters

    private var chapterList: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Chapters", icon: .lesson, leading: .close) { chaptersShown = false }
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(spacing: 0) {
                        ForEach(Array(model.chapters.enumerated()), id: \.offset) { i, c in
                            chapterRow(i, c)
                            if i + 1 < model.chapters.count { Rectangle().fill(PC.ink.opacity(0.12)).frame(height: 1.5) }
                        }
                    }
                    .background(PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    Button(LessonCopy.restartChapter) {
                        chaptersShown = false
                        model.restart()
                    }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("lesson-restart")
                    Button(model.movesOpen ? LessonCopy.hideMoves : LessonCopy.showMoves) {
                        chaptersShown = false
                        model.toggleMoves()
                    }
                    .buttonStyle(.pc(.secondary))
                    .accessibilityIdentifier("lesson-moves-toggle")
                    if let sub = model.subscribe {
                        Button(LessonCopy.subscribe(sub.name)) {
                            model.onSubscribe()
                            openURL(sub.url)
                        }
                        .buttonStyle(.pc(.secondary))
                        .accessibilityIdentifier("lesson-subscribe")
                    }
                }
                .padding(16)
            }
        }
        .foregroundStyle(PC.ink)
        .pcScreen()
        .presentationDetents([.medium, .large])
    }

    private func chapterRow(_ i: Int, _ c: LearnChapter) -> some View {
        let open = i <= max(model.reached, model.index)
        return Button {
            chaptersShown = false
            model.goToChapter(i)
        } label: {
            HStack(spacing: 10) {
                Group {
                    if model.finished.contains(i) {
                        Glyph(.check, size: 14).foregroundStyle(PC.correctText)
                    } else if open {
                        Text("\(i + 1)").font(PCFont.mono(13, .bold))
                    } else {
                        Glyph(.lock, size: 13)
                    }
                }
                .frame(width: 22)
                Text(c.name)
                    .font(i == model.index ? PCFont.bodyStrong : PCFont.body)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(minHeight: PC.tap)
            .background(i == model.index ? PC.action.opacity(0.2) : .clear)
            .contentShape(Rectangle())
        }
        .buttonStyle(PCRowButtonStyle())
        .disabled(!open)
        .accessibilityIdentifier("lesson-chapter-\(i + 1)")
    }
}

/// One note: the creator's own words (with their name and the moment in the
/// clip) when it has a timestamp, our own words in our own lessons, else an
/// engine note. Move lines quoted in it play on the board.
private struct LessonNoteView: View {
    let model: LessonPlayerModel
    let note: LessonDrill.Note
    var onShowVideo: () -> Void

    var body: some View {
        let segments = model.noteSegments(note)
        let quote = note.ts != nil && !model.ownNotes
        let words = text(segments, quote: quote)
            .font(PCFont.body)
            .lineSpacing(1)
            .fixedSize(horizontal: false, vertical: true)
            .environment(\.openURL, OpenURLAction { url in
                guard url.scheme == "pcline", let i = Int(url.host ?? ""), i < segments.count,
                      let line = segments[i].line else { return .systemAction }
                model.showLine(line)
                return .handled
            })
            .accessibilityIdentifier("course-message")
        if quote || model.ownNotes {
            VStack(alignment: .leading, spacing: 2) {
                words
                if quote, let ts = note.ts { credit(ts) }
            }
            .padding(.leading, 12)
            .overlay(alignment: .leading) { Rectangle().fill(PC.goldDark).frame(width: 4) }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("course-quote")
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Pill(text: "Engine")
                words
            }
        }
    }

    private func credit(_ ts: Double) -> some View {
        HStack(spacing: 6) {
            Text(model.study.speaker).font(PCFont.small).accessibilityIdentifier("course-speaker")
            Text("·").font(PCFont.small)
            if model.video != nil {
                Button {
                    model.openVideo(at: ts)
                    onShowVideo()
                } label: {
                    HStack(spacing: 4) {
                        Glyph(.play, size: 10)
                        Text(YouTube.clock(ts)).underline()
                    }
                    .font(PCFont.mono(14, .semibold))
                    .frame(minWidth: PC.tap, minHeight: 36, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityLabel("Watch this moment in the video (\(YouTube.clock(ts)))")
                .accessibilityIdentifier("course-watch")
            } else {
                Text(YouTube.clock(ts)).font(PCFont.mono(14, .semibold))
            }
        }
    }

    /// The words with their move lines as links (`pcline://<segment>`).
    private func text(_ segments: [CommentLines.Segment], quote: Bool) -> Text {
        var out = AttributedString(quote ? "“" : "")
        for (i, seg) in segments.enumerated() {
            var part = AttributedString(seg.text)
            if seg.line != nil {
                part.link = URL(string: "pcline://\(i)")
                part.underlineStyle = .single
                part.font = PCFont.inter(16, .semibold)
                part.foregroundColor = PC.ink
            }
            out += part
        }
        if quote { out += AttributedString("”") }
        return Text(out)
    }
}

/// The moves played so far, each a button that shows its position.
private struct LessonMovesView: View {
    let model: LessonPlayerModel

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !model.leadIn.isEmpty {
                FlowRow(spacing: 4) {
                    ForEach(Array(model.leadIn.prefix(model.leadPly ?? model.leadIn.count).enumerated()), id: \.offset) { i, m in
                        token(LessonCopy.moveLabel(m.san, fenAfter: m.fen), on: model.selectedMove == "lead-\(i)") { model.show(.lead(i)) }
                    }
                }
            }
            MoveRows(items: model.moveItems, model: model)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lesson-moves")
    }

    static func tokenLabel(_ text: String, on: Bool) -> some View {
        Text(text)
            .font(PCFont.mono(13, .semibold))
            .padding(.horizontal, 8)
            .frame(minHeight: 34)
            .background(on ? PC.action.opacity(0.35) : PC.surface)
            .overlay(Rectangle().strokeBorder(on ? PC.goldDark : PC.ink.opacity(0.3), lineWidth: PC.hairline))
    }

    private func token(_ text: String, on: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Self.tokenLabel(text, on: on) }.buttonStyle(PCRowButtonStyle())
    }

    /// Runs of moves, broken where the creator showed other lines (indented under the move).
    private struct MoveRows: View {
        let items: [LessonMoveList.Item]
        let model: LessonPlayerModel

        private enum Row { case moves([LessonMoveList.Item]), lines([[LessonMoveList.Item]]) }

        private var rows: [Row] {
            var out: [Row] = [], run: [LessonMoveList.Item] = []
            for item in items {
                if case .alternatives(let lines) = item {
                    out.append(.moves(run))
                    out.append(.lines(lines))
                    run = []
                } else {
                    run.append(item)
                }
            }
            return run.isEmpty ? out : out + [.moves(run)]
        }

        var body: some View {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    switch row {
                    case .moves(let moves):
                        FlowRow(spacing: 4) {
                            ForEach(Array(moves.enumerated()), id: \.offset) { _, item in cell(item) }
                        }
                    case .lines(let lines):
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                                AnyView(MoveRows(items: line, model: model))
                            }
                        }
                        .padding(.leading, 10)
                        .overlay(alignment: .leading) { Rectangle().fill(PC.ink.opacity(0.15)).frame(width: 2) }
                    }
                }
            }
        }

        @ViewBuilder private func cell(_ item: LessonMoveList.Item) -> some View {
            switch item {
            case .move(let node, let label):
                Button { model.show(.node(node)) } label: {
                    LessonMovesView.tokenLabel(label, on: model.selectedMove == node.id)
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityIdentifier("lesson-move")
            case .hole(let label):
                Text(label)
                    .font(PCFont.mono(13, .semibold))
                    .padding(.horizontal, 8)
                    .frame(minHeight: 34)
                    .overlay(Rectangle().strokeBorder(PC.goldDark, style: StrokeStyle(lineWidth: PC.hairline, dash: [4, 3])))
            case .alternatives:
                EmptyView()
            }
        }
    }
}

/// Always the screen's last row: whose move it is (or what became of the last
/// try) and the one button. A finished chapter stacks: what's done and the
/// replay, then the full-width button.
struct LessonActionBar: View {
    @Bindable var model: LessonPlayerModel

    var body: some View {
        let standing = model.standing
        PCBottomBar {
            if model.chapterOver && !model.previewing && !model.videoOpen {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    status(standing)
                    Spacer(minLength: 4)
                    if model.missedCount > 0 {
                        Button(LessonCopy.replayMissed(model.missedCount)) { model.drill.replayMissed() }
                            .font(PCFont.inter(14, .semibold, relativeTo: .subheadline))
                            .underline()
                            .buttonStyle(PCRowButtonStyle())
                            .accessibilityIdentifier("lesson-replay-missed")
                    }
                }
                button(fullWidth: true)
            } else if model.videoOpen {
                button(fullWidth: true)
            } else {
                HStack(spacing: 12) {
                    status(standing).frame(maxWidth: .infinity, alignment: .leading)
                    button(fullWidth: false)
                }
                .frame(minHeight: 56)
            }
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lesson-actions")
    }

    private func status(_ s: (text: String, miss: Bool)) -> some View {
        Text(s.text)
            .font(PCFont.inter(17, .semibold, relativeTo: .headline))
            .foregroundStyle(s.miss ? PC.incorrectText : PC.ink)
            .lineLimit(3)
            .minimumScaleFactor(0.75)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("course-status")
    }

    @ViewBuilder private func button(fullWidth: Bool) -> some View {
        if let primary = model.primary {
            let hint = primary.action == .hint
            let quiet = hint || primary.action == .skip
            Button { model.perform(primary.action) } label: {
                if hint { GlyphLabel(primary.title, .bulb, size: 16) } else { Text(primary.title) }
            }
            .buttonStyle(.pc(quiet ? .secondary : .primary, fullWidth: fullWidth))
            .disabled(hint && !model.canHint)
            .fixedSize(horizontal: !fullWidth, vertical: false)
            .accessibilityIdentifier(Self.id(primary.action))
        }
    }

    static func id(_ action: LessonPlayerModel.Action) -> String {
        switch action {
        case .skip: "lesson-skip"
        case .closePreview: "lesson-back-to-lesson"
        case .next: "course-continue"
        case .nextRun, .nextChapter: "course-next"
        case .hint: "lesson-hint"
        case .backToBoard: "lesson-back-to-board"
        }
    }
}
