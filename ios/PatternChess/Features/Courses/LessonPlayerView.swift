import SwiftUI

/// The lesson on the board: progress, the board, the coach under it (status,
/// the creator's quote with its moment in the clip, engine notes, the
/// refutation of a wrong move), the chapter, and the clip to watch along.
/// The main button lives in the screen's bottom bar (`LessonActionBar`).
/// Ports the layout of src/components/courses/LessonPlayer.tsx.
struct LessonPlayerView: View {
    @Bindable var model: LessonPlayerModel
    /// The clip's title above the player.
    var videoTitle: String
    /// Scrolls the page to the clip (a quote's timestamp was tapped).
    var onShowVideo: () -> Void = {}
    @State private var misses = 0

    private var drill: LessonDrill { model.drill }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            progressRow
            board
            coach
            chapterCard
            if let video = model.video {
                CourseVideoCard(title: "Watch along", videoId: video.id, start: video.start, end: video.end,
                                controller: model.videoController)
                    .id("lesson-video")
            }
        }
        .onAppear { model.begin() }
        .onChange(of: model.syncKey, initial: true) { model.sync() }
        .onChange(of: drill.phase) { _, phase in
            switch phase {
            case .refute:
                misses += 1
                Haptics.error()
                Sounds.play(.incorrect)
            case .done:
                Haptics.success()
                Sounds.play(.correct)
            default: break
            }
        }
    }

    private var progressRow: some View {
        let p = model.progress
        return HStack(spacing: 10) {
            PCProgressBar(value: p.total > 0 ? Double(p.done) / Double(p.total) : 0, height: 12)
            Text(model.momentLabel)
                .font(PCFont.mono(13, .semibold))
                .foregroundStyle(PC.ink)
                .fixedSize()
                .accessibilityIdentifier("course-progress")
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
            marks: model.shapes.filter { $0.dest == nil }.map { BoardMark(square: $0.orig, color: Self.brush($0.brush).opacity(0.45)) },
            onMove: { drill.play($0.uci) }
        )
        .aspectRatio(1, contentMode: .fit)
        .shake(misses)
        .accessibilityIdentifier("course-board")
    }

    static func brush(_ name: String) -> Color {
        switch name {
        case "red": PC.incorrect.opacity(0.8)
        case "blue": PC.inaccuracy.opacity(0.8)
        case "yellow": PC.mistake.opacity(0.8)
        default: PC.correct.opacity(0.8)
        }
    }

    // MARK: Coach

    private var coachTone: CoachCard<AnyView>.Tone {
        switch drill.phase {
        case .refute: .wrong
        case .done: .correct
        default: .neutral
        }
    }

    private var coach: some View {
        CoachCard(tone: coachTone) {
            AnyView(coachBody)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("course-coach")
    }

    private var coachBody: some View {
            VStack(alignment: .leading, spacing: 10) {
                if let status = model.status {
                    Text(status.text)
                        .font(PCFont.bodyStrong)
                        .foregroundStyle(status.tone == .correct ? PC.correctText : status.tone == .wrong ? PC.incorrectText : PC.ink)
                        .accessibilityIdentifier("course-status")
                }
                if model.leadPly != nil {
                    Text(model.leadInText)
                        .font(PCFont.mono(14, .medium))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("course-leadin")
                } else {
                    if let branch = model.branchLabel {
                        Text(branch).font(PCFont.mono(14, .semibold)).accessibilityIdentifier("course-branch")
                    }
                    if drill.message != nil { note }
                    if let aside = drill.aside {
                        Text(aside).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("course-aside")
                    }
                    if drill.phase == .refute, let r = drill.refutation { refutation(r) }
                    if let line = model.previewText { previewLine(line) }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The note: the creator's own words (with their name and the moment in
    /// the clip) when it has a timestamp, else an engine note.
    @ViewBuilder private var note: some View {
        let text = noteText
            .font(PCFont.body)
            .fixedSize(horizontal: false, vertical: true)
            .environment(\.openURL, OpenURLAction { url in
                guard url.scheme == "pcline", let i = Int(url.host ?? ""), i < model.messageSegments.count,
                      let line = model.messageSegments[i].line else { return .systemAction }
                model.showLine(line)
                return .handled
            })
            .accessibilityIdentifier("course-message")
        if let ts = drill.messageTs {
            VStack(alignment: .leading, spacing: 6) {
                text
                HStack(spacing: 6) {
                    Text("— \(model.study.speaker)").font(PCFont.label)
                        .accessibilityIdentifier("course-speaker")
                    if model.video != nil {
                        Button {
                            model.seekVideo(ts)
                            onShowVideo()
                        } label: {
                            GlyphLabel(YouTube.clock(ts), .play, size: 11)
                                .font(PCFont.mono(13, .semibold))
                                .padding(.horizontal, 8)
                                .frame(minHeight: 32)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
                        }
                        .buttonStyle(PCRowButtonStyle())
                        .accessibilityLabel("Watch this moment, \(YouTube.clock(ts))")
                        .accessibilityIdentifier("course-watch")
                    } else {
                        Text(YouTube.clock(ts)).font(PCFont.mono(13, .semibold))
                    }
                }
            }
            .padding(.leading, 12)
            .overlay(alignment: .leading) { Rectangle().fill(PC.action).frame(width: 4) }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("course-quote")
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Pill(text: "Engine")
                text
            }
        }
    }

    /// The note with its move lines as links (`pcline://<segment>`).
    private var noteText: Text {
        let segments = model.messageSegments
        var out = AttributedString(drill.messageTs != nil ? "“" : "")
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
        if drill.messageTs != nil { out += AttributedString("”") }
        return Text(out)
    }

    @ViewBuilder private func refutation(_ r: LessonDrill.Refutation) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Rectangle().fill(PC.ink.opacity(0.2)).frame(height: 1)
            if r.pending {
                Text("Engine is checking the move…").font(PCFont.small)
            } else {
                if let line = model.refutationText {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Pill(text: r.fromEngine ? "Engine" : "Refutation")
                        Text(line).font(PCFont.mono(14, .semibold)).fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("course-refutation-line")
                    }
                }
                if let text = r.engineText {
                    Text(text).font(PCFont.bodyStrong).accessibilityIdentifier("course-refutation-text")
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("course-refutation")
    }

    private func previewLine(_ line: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Rectangle().fill(PC.ink.opacity(0.2)).frame(height: 1)
            Text(line).font(PCFont.mono(14, .semibold)).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("course-line-preview")
        }
    }

    // MARK: Chapter

    private var chapterCard: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(model.chapterLabel).font(PCFont.label).accessibilityIdentifier("course-chapter-label")
                Text(model.chapter.name).font(PCFont.headingMD).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 4)
            Button("Restart") { model.restart() }
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityIdentifier("course-restart")
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 14)
    }
}

/// The lesson's main button (and Replay beside it), for the screen's bottom bar.
struct LessonActionBar: View {
    @Bindable var model: LessonPlayerModel

    var body: some View {
        if let primary = model.primary {
            PCBottomBar {
                HStack(spacing: 10) {
                    if model.canReplay {
                        Button("Replay") { model.replay() }
                            .buttonStyle(.pc(.secondary))
                            .accessibilityIdentifier("course-replay-line")
                    }
                    Button(primary.title) { model.perform(primary.action) }
                        .buttonStyle(.pcPrimary)
                        .accessibilityIdentifier(Self.id(primary.action))
                }
            }
        }
    }

    static func id(_ action: LessonPlayerModel.Action) -> String {
        switch action {
        case .skip: "course-skip"
        case .retry: "course-retry"
        case .closePreview: "course-back-to-lesson"
        case .next: "course-continue"
        case .afterDone: "course-next"
        }
    }
}
