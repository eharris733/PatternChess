import SwiftUI

/// The Endgames list by theme (src/components/endgame/EndgameThemes.tsx): the
/// endings the player's own games got away in first, then the others to know.
struct EndgameThemeList: View {
    let model: EndgamesModel
    let onOpen: (EndgameTheme) -> Void

    var body: some View {
        let yours = model.entries.filter { !$0.own.isEmpty }
        let rest = model.entries.filter(\.own.isEmpty)
        if !yours.isEmpty {
            SectionLabel(text: "From your games").accessibilityIdentifier("endgames-own")
            ForEach(yours) { card($0) }
        }
        if !rest.isEmpty {
            SectionLabel(text: yours.isEmpty ? "Endings to know" : "More endings to know")
                .accessibilityIdentifier("endgames-practice")
            ForEach(rest) { card($0) }
        }
    }

    private func card(_ e: EndgameThemeEntry) -> some View {
        EndgameThemeCard(entry: e, fact: model.facts[e.theme.type], learned: model.learned.contains(e.theme.rawValue)) {
            onOpen(e.theme)
        }
    }
}

/// One theme: its board, name, goal, and what your games say about it.
struct EndgameThemeCard: View {
    let entry: EndgameThemeEntry
    let fact: EndgameFact?
    let learned: Bool
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: 12) {
                if let pic = entry.picture { EndgameMiniBoard(scenario: pic, size: 88) }
                VStack(alignment: .leading, spacing: 6) {
                    Text(entry.theme.label).font(PCFont.bodyStrong).fixedSize(horizontal: false, vertical: true)
                    if entry.theme.isNamed, let pic = entry.picture { EndgameGoalPill(target: pic.target) }
                    if !entry.own.isEmpty {
                        Text("\(entry.own.count) from your games").font(PCFont.label)
                        if !entry.theme.isNamed, let fact {
                            Text(fact.text).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                                .accessibilityIdentifier("endgame-fact")
                        }
                    }
                    if learned {
                        HStack(spacing: 5) {
                            Glyph(.check, size: 13).foregroundStyle(PC.correctText)
                            Text("Learned").font(PCFont.label)
                        }
                    }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Glyph(.forward, size: 14)
            }
            .foregroundStyle(PC.ink)
        }
        .buttonStyle(.pcCard(padding: 12))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("endgame-theme-\(entry.theme.rawValue)")
    }
}

/// A still board for a card.
struct EndgameMiniBoard: View {
    let scenario: EndgameScenarioRow
    let size: CGFloat

    var body: some View {
        ChessBoardView(fen: scenario.startFen, orientation: scenario.side, showCoordinates: false, sounds: false)
            .frame(width: size, height: size)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// One ending (`EndgameThemeDetail`): learn it, practice it, then the player's
/// own games where the same kind got away. One main button, always the next
/// thing to do.
struct EndgameThemeScreen: View {
    let theme: EndgameTheme
    let model: EndgamesModel
    let locked: Bool
    /// The course on this kind of endgame, when there is one.
    let course: Course?
    let onBack: () -> Void
    let onOpen: (EndgameTheme) -> Void
    let onLesson: () -> Void
    let onCourse: (Course) -> Void
    let onPlay: (EndgameScenarioRow) -> Void

    /// `PAGE` / `MORE_PAGE`: cards before "Show more".
    private static let page = 12
    private static let morePage = 4
    @State private var shown = Self.page
    @State private var moreOpen = false

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Endgames", icon: .endgames, leading: .back, onLeading: onBack)
            ScrollView {
                if let entry = model.entry(theme) {
                    content(entry).padding(.horizontal, 16).padding(.vertical, 14)
                }
            }
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("endgame-theme-detail")
    }

    private func content(_ entry: EndgameThemeEntry) -> some View {
        let named = entry.namedPosition
        let more = entry.practice.filter { $0.id != named?.id }
        let related = theme.isNamed ? [] : model.entries.filter { $0.theme.isNamed && $0.theme.type == theme.type }
        return LazyVStack(alignment: .leading, spacing: 14) {
            hero(entry, named: named)
            if !entry.own.isEmpty {
                SectionLabel(text: "\(theme.type.label) from your games").accessibilityIdentifier("theme-own")
                ForEach(entry.own.prefix(shown)) { s in
                    EndgameCard(scenario: s, title: model.opponents[s.gameId].map { "vs \($0)" } ?? "Unknown game", locked: locked) { onPlay(s) }
                }
                if entry.own.count > shown {
                    showMore(entry.own.count - shown) { shown += Self.page }
                }
            }
            if !related.isEmpty {
                SectionLabel(text: "Endings to know").accessibilityIdentifier("theme-related")
                ForEach(related) { e in
                    EndgameThemeCard(entry: e, fact: model.facts[e.theme.type], learned: model.learned.contains(e.theme.rawValue)) { onOpen(e.theme) }
                }
            }
            if !more.isEmpty {
                SectionLabel(text: "More to practice").accessibilityIdentifier("theme-more")
                ForEach(moreOpen ? more : Array(more.prefix(Self.morePage))) { s in
                    EndgameCard(scenario: s, title: EndgamesModel.name(s), locked: locked) { onPlay(s) }
                }
                if !moreOpen, more.count > Self.morePage {
                    showMore(more.count - Self.morePage) { moreOpen = true }
                }
            }
        }
    }

    private func hero(_ entry: EndgameThemeEntry, named: EndgameScenarioRow?) -> some View {
        let learned = model.learned.contains(theme.rawValue)
        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 14) {
                if let pic = entry.picture { EndgameMiniBoard(scenario: pic, size: 140) }
                VStack(alignment: .leading, spacing: 10) {
                    Text(theme.label).font(PCFont.headingLG).fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("theme-title")
                    if let named { EndgameGoalPill(target: named.target, prefixed: true) }
                }
            }
            if let fact = model.facts[theme.type] {
                Text(fact.text).font(PCFont.body).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("endgame-fact")
            }
            if let named {
                if learned {
                    lessonButton(learned: true).buttonStyle(.pc(.secondary))
                    practiceButton(named).buttonStyle(.pcPrimary)
                } else {
                    lessonButton(learned: false).buttonStyle(.pcPrimary)
                    practiceButton(named).buttonStyle(.pc(.secondary))
                }
            } else if let first = entry.own.first ?? entry.practice.first {
                practiceButton(first).buttonStyle(.pcPrimary)
            }
            if let course {
                Button { onCourse(course) } label: {
                    Text("Course: \(course.title)").font(PCFont.label).underline()
                        .multilineTextAlignment(.leading)
                        .frame(minHeight: 32)
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityIdentifier("theme-course")
            }
        }
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .pcCard(padding: 14)
    }

    private func lessonButton(learned: Bool) -> some View {
        Button(action: onLesson) {
            HStack(spacing: 7) {
                if learned { Glyph(.check, size: 14) }
                Text("Learn it")
            }
        }
        .accessibilityIdentifier("theme-lesson")
    }

    private func practiceButton(_ s: EndgameScenarioRow) -> some View {
        Button { onPlay(s) } label: {
            HStack(spacing: 7) {
                if locked { Glyph(.lock, size: 14) }
                Text("Practice it")
            }
        }
        .accessibilityIdentifier("theme-practice")
    }

    private func showMore(_ left: Int, _ action: @escaping () -> Void) -> some View {
        Button("Show more (\(left) left)", action: action)
            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
            .frame(maxWidth: .infinity)
    }
}

/// One endgame; the whole card starts it.
struct EndgameCard: View {
    let scenario: EndgameScenarioRow
    let title: String
    let locked: Bool
    let onPlay: () -> Void

    var body: some View {
        Button(action: onPlay) {
            HStack(spacing: 12) {
                EndgameMiniBoard(scenario: scenario, size: 92)
                VStack(alignment: .leading, spacing: 8) {
                    EndgameGoalPill(target: scenario.target)
                    Text(title).font(PCFont.bodyStrong).lineLimit(2).multilineTextAlignment(.leading)
                    MasteryDots(filled: scenario.cycle)
                }
                Spacer(minLength: 0)
                if locked { Glyph(.lock, size: 16) }
            }
            .foregroundStyle(PC.ink)
        }
        .buttonStyle(.pcCard(padding: 12))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("endgame-card")
    }
}
