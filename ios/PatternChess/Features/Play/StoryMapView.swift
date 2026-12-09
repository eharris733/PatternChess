import SwiftUI

/// The Lord of the Board (the web's StoryMapRoute): James the Outsider duels
/// ten challengers across two chapters, each playing relative to the
/// player's own rating and giving story-only rewards. Strictly in order for
/// everyone; Chapter 2 is for supporters; Apollyon's rewards can also come
/// from his deal. A guest may duel the first challenger.
struct StoryMapView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model: StoryModel?
    @State private var showPrologue: Bool?
    @State private var ratingOpen = false
    @State private var savingRating = false
    @State private var ratingError: String?
    /// Tapped a challenger before giving a rating: ask, then open the duel.
    @State private var askRatingFor: StoryBot?
    @State private var dealBusy = false
    @State private var dealError: String?

    private let story = Story.shared

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: story.title, leading: .back) { dismiss() }
            if let model {
                content(model)
            } else {
                Spacer()
            }
        }
        .background { StorySceneBackdrop(scene: scene, scrim: 0.25) }
        .toolbar(.hidden, for: .navigationBar)
        .task {
            if model == nil { model = StoryModel(signedOut: app.isSignedOut) }
            await model?.load()
        }
        .onAppear { Pathways.remember(.lordOfTheBoard) }
        .onChange(of: router.botGame == nil) { _, closed in if closed { Task { await model?.load() } } }
        .sheet(item: $askRatingFor) { bot in ratingSheet(for: bot) }
    }

    private var scene: String {
        guard let model, model.ready else { return story.prologue.scene }
        guard let next = model.next else { return "home" }
        return model.beaten.isEmpty ? story.prologue.scene : next.scene
    }

    private var guest: Bool { app.isSignedOut }
    private var isSupporter: Bool { !guest && app.isSupporter }

    // MARK: Page

    private func content(_ m: StoryModel) -> some View {
        let pending = !m.ready || (!guest && !app.supporterLoaded)
        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                hero(m, pending: pending)
                prologue(m, pending: pending)
                if let error = m.loadError, !m.ready {
                    PCErrorCard(title: "Couldn't load the story", error: error) { Task { await m.load() } }
                } else if pending {
                    SkeletonCards(count: 3, height: 110)
                } else {
                    ForEach(story.chapters) { chapter in
                        chapterBlock(chapter, m)
                        if chapter.id == story.interlude.afterChapter { interlude }
                    }
                    deal(m)
                    if m.next == nil { epilogue }
                }
                Text("Every challenger adapts to your rating: Maia, a neural net trained on human games (CSSLab, GPL-3.0), with Stockfish checking its moves at the top end.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .pcCard(padding: 12)
            }
            .padding(16)
            .padding(.bottom, 12)
        }
        .refreshable { await m.load() }
    }

    // MARK: Hero

    private func hero(_ m: StoryModel, pending: Bool) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 14) {
                StoryPortraitImage(id: story.hero.id, expression: m.next == nil && m.ready ? "smug" : "neutral", size: 96)
                VStack(alignment: .leading, spacing: 4) {
                    Text(story.title).font(PCFont.headingXL).fixedSize(horizontal: false, vertical: true)
                    Text(story.byline).font(PCFont.small)
                    Text(pending ? "…" : "\(story.beatenCount(m.beaten)) of \(story.bots.count) challengers beaten")
                        .font(PCFont.mono(14, .semibold))
                        .accessibilityIdentifier("story-progress")
                }
                .foregroundStyle(PC.ink)
            }
            Text("You are \(story.hero.name). \(story.hero.tagline)")
                .font(PCFont.body)
                .foregroundStyle(PC.ink)
                .fixedSize(horizontal: false, vertical: true)
            if !pending { ratingSection(m) }
            if guest {
                Button("Sign up to follow the story") {
                    router.askToSignIn("Sign up free to follow the story.", create: true)
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("story-guest-signup")
            }
        }
        .pcCard()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-hero")
    }

    @ViewBuilder
    private func ratingSection(_ m: StoryModel) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Rectangle().fill(PC.ink.opacity(0.15)).frame(height: PC.border)
            if m.rating == nil || ratingOpen {
                Text("How strong are you?").font(PCFont.label).foregroundStyle(PC.ink)
                Text("Every challenger plays relative to you, from far below your level to far above it.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
                SelfRatingPicker(value: m.selfRating, busy: savingRating) { r in pickRating(r, m) }
                if let ratingError { Text(ratingError).font(PCFont.small).foregroundStyle(PC.incorrectText) }
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(ratingLine(m) ?? "")
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    if m.ratingFromGames == nil {
                        Button("Change") { ratingOpen = true }
                            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                            .accessibilityIdentifier("story-rating-change")
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-rating")
    }

    private func ratingLine(_ m: StoryModel) -> String? {
        if let g = m.ratingFromGames {
            let chesscom = g.platform == "chess.com" || g.platform == "chesscom"
            return "They play relative to your \(g.rating) (from your recent \(chesscom ? "Chess.com" : "Lichess") games\(chesscom ? ", on the Lichess scale" : ""))."
        }
        return m.rating.map { "They play relative to your \($0)." }
    }

    private func pickRating(_ r: Int, _ m: StoryModel, then open: StoryBot? = nil) {
        savingRating = true
        ratingError = nil
        Task {
            defer { savingRating = false }
            do {
                try await m.setSelfRating(r)
                Analytics.capture("story_rating_set", ["rating": r])
                ratingOpen = false
                askRatingFor = nil
                if let open {
                    try? await Task.sleep(for: .milliseconds(350))
                    router.botGame = AppRouter.BotGameRequest(botId: open.id)
                }
            } catch {
                ratingError = "Couldn't save that. Try again."
            }
        }
    }

    private func ratingSheet(for bot: StoryBot) -> some View {
        VStack(spacing: 0) {
            PCTopBar(title: "How strong are you?", leading: .close) { askRatingFor = nil }
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Every challenger plays relative to you, from far below your level to far above it.")
                        .font(PCFont.body)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if let m = model {
                        SelfRatingPicker(value: m.selfRating, busy: savingRating) { r in pickRating(r, m, then: bot) }
                    }
                    if let ratingError { Text(ratingError).font(PCFont.small).foregroundStyle(PC.incorrectText) }
                }
                .padding(16)
            }
        }
        .pcScreen()
        .presentationDetents([.medium, .large])
    }

    // MARK: Prologue

    private func prologue(_ m: StoryModel, pending: Bool) -> some View {
        let open = showPrologue ?? (!pending && m.beaten.isEmpty)
        return VStack(alignment: .leading, spacing: 12) {
            Button {
                withAnimation(reduceMotion ? nil : .spring(duration: 0.3)) { showPrologue = !open }
            } label: {
                HStack {
                    Text(story.prologue.title).font(PCFont.headingMD)
                    Spacer()
                    Text(open ? "Hide" : "Read").font(PCFont.mono(13, .semibold))
                }
                .foregroundStyle(PC.ink)
                .frame(minHeight: PC.tap)
                .contentShape(Rectangle())
            }
            .buttonStyle(PCRowButtonStyle())
            .accessibilityIdentifier("story-prologue-toggle")
            if open {
                StoryText(text: story.prologue.text)
                    .transition(.opacity)
                    .accessibilityIdentifier("story-prologue-text")
            }
        }
        .pcCard(padding: 14)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-prologue")
    }

    // MARK: Chapters

    private func chapterBlock(_ chapter: StoryChapter, _ m: StoryModel) -> some View {
        let locked = chapter.needsSupporter && !isSupporter
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Chapter \(chapter.number)").font(PCFont.pill).textCase(.uppercase).foregroundStyle(PC.ink)
                    Text(chapter.title).font(PCFont.headingLG).foregroundStyle(PC.ink)
                    Text(chapter.place).font(PCFont.small).foregroundStyle(PC.ink)
                }
                Spacer(minLength: 0)
                if chapter.needsSupporter {
                    if locked { LockBadge(text: "Supporter chapter") } else { Pill(text: "Supporter chapter", fill: PC.action, fg: PC.onAction) }
                }
            }
            .pcCard(padding: 14)
            ForEach(chapter.botIds, id: \.self) { id in
                if let bot = story.bot(id) { challengerRow(bot, m) }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-chapter-\(chapter.id)")
    }

    private enum RowLock { case previous, supporter, guest }

    private func rowLock(_ bot: StoryBot, _ m: StoryModel) -> RowLock? {
        if guest { return m.guestOpen(bot.id) ? nil : .guest }
        switch m.lock(bot.id, supporter: isSupporter) {
        case .previous: return .previous
        case .supporter: return .supporter
        case nil: return nil
        }
    }

    private func challengerRow(_ bot: StoryBot, _ m: StoryModel) -> some View {
        let lock = rowLock(bot, m)
        let isBeaten = m.beaten.contains(bot.id)
        let isNext = m.next?.id == bot.id
        let record = m.records[bot.id]
        let i = story.index(bot.id) ?? 0
        let previous = i > 0 ? story.bots[i - 1] : nil
        let plays = m.rating.map { StoryStrength.targetElo(rating: $0, offset: bot.offset) }
        let rewards = StoryReward.forBot(bot.id)
        return Button { open(bot, lock: lock, m) } label: {
            HStack(alignment: .top, spacing: 12) {
                StoryPortraitImage(id: bot.id, expression: isBeaten ? "shocked" : isNext ? "smug" : "neutral", size: 80, grayscale: lock != nil)
                    .opacity(lock == nil ? 1 : 0.75)
                    .overlay(alignment: .bottomTrailing) {
                        if isBeaten { Icon(.correct, size: 30).offset(x: 6, y: 6) }
                        else if lock != nil { Icon(.lock, size: 32).offset(x: 6, y: 6) }
                    }
                VStack(alignment: .leading, spacing: 4) {
                    if isNext && lock == nil {
                        Pill(text: bot.id == story.deal.botId ? "Final duel" : "Up next", fill: PC.action, fg: PC.onAction)
                    } else if bot.id == story.deal.botId {
                        Pill(text: "Final duel", fill: PC.incorrect, fg: .white)
                    }
                    Text(bot.name).font(PCFont.headingMD).lineLimit(1).minimumScaleFactor(0.8)
                    Text(bot.epithet).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    HStack(spacing: 10) {
                        Text(StoryCopy.playsLike(plays, offset: bot.offset))
                            .accessibilityIdentifier("story-bot-\(bot.id)-elo")
                        if let r = record, r.wins + r.losses + r.draws > 0 {
                            Text(verbatim: "\(r.wins)W \(r.losses)L \(r.draws)D")
                        }
                    }
                    .font(PCFont.mono(13, .semibold))
                    switch lock {
                    case .previous: if let previous { Text("Beat \(StoryCopy.midSentence(previous.name)) to continue").font(PCFont.label) }
                    case .supporter: Text("Chapter 2 is for supporters").font(PCFont.label)
                    case .guest: Text("Sign up to continue the story").font(PCFont.label)
                    case nil: EmptyView()
                    }
                    if !rewards.isEmpty {
                        FlowRewards(rewards: rewards).padding(.top, 2).opacity(isBeaten ? 1 : 0.85)
                    }
                }
                .foregroundStyle(PC.ink)
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .padding(12)
            .padding(.leading, 6)
            // The challenger's own colour down the side, like the city's villains.
            .overlay(alignment: .leading) { Color(hex: lock == nil ? bot.color : "#8a8579").frame(width: 6) }
        }
        .buttonStyle(.pcCard(padding: 0))
        .accessibilityIdentifier("story-bot-\(bot.id)")
        .accessibilityValue(isBeaten ? "beaten" : lock == nil ? "open" : "locked")
    }

    private func open(_ bot: StoryBot, lock: RowLock?, _ m: StoryModel) {
        switch lock {
        case nil:
            if m.rating == nil {
                askRatingFor = bot
            } else {
                router.botGame = AppRouter.BotGameRequest(botId: bot.id)
            }
        case .guest:
            router.askToSignIn("Sign up free to follow the story.", create: true)
        case .supporter:
            router.paywall = .item(StoryCopy.chapter2Item)
        case .previous:
            Haptics.error()
        }
    }

    private var interlude: some View {
        HStack(spacing: 10) {
            Text(story.interlude.title).font(PCFont.headingMD).foregroundStyle(PC.ink)
            Spacer(minLength: 0)
            Pill(text: story.interlude.status.uppercased())
        }
        .pcCard(padding: 14)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("story-interlude")
    }

    // MARK: Deal and epilogue

    @ViewBuilder
    private func deal(_ m: StoryModel) -> some View {
        let offered = story.dealOffered(beaten: m.beaten, supporter: isSupporter)
        let accepted = m.dealAcceptedAt != nil
        let done = story.dealComplete(acceptedAt: m.dealAcceptedAt, solved: m.solved)
        if !guest, m.beaten.contains(story.deal.offeredAfter), offered || accepted, !m.beaten.contains(story.deal.botId) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    StoryPortraitImage(id: story.deal.botId, expression: "smug", size: 60)
                    Text("The deal").font(PCFont.headingLG).foregroundStyle(PC.ink)
                }
                StoryText(text: done ? story.epilogue.dealDone : story.epilogue.deal)
                if accepted {
                    VStack(alignment: .leading, spacing: 6) {
                        PCProgressBar(value: Double(m.solved) / Double(story.deal.positions))
                        Text(verbatim: "Positions solved \(min(m.solved, story.deal.positions).formatted()) / \(story.deal.positions.formatted())")
                            .font(PCFont.mono(14, .semibold))
                        if !done {
                            Text("You can still face him on the board. Beat him and the deal is off.").font(PCFont.small)
                        }
                    }
                    .foregroundStyle(PC.ink)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("story-deal-progress")
                } else {
                    Text("Solve \(story.deal.positions.formatted()) positions in training and Apollyon’s rewards are yours, without beating him. Positions you’ve already solved count.")
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Button("Accept the deal") { acceptDeal(m) }
                        .buttonStyle(.pc(.secondary, fullWidth: false))
                        .disabled(dealBusy)
                        .accessibilityIdentifier("story-deal-accept")
                }
                if let dealError { Text(dealError).font(PCFont.small).foregroundStyle(PC.incorrectText) }
            }
            .pcCard()
            .overlay(Rectangle().strokeBorder(PC.incorrect, lineWidth: PC.border))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("story-deal")
        }
    }

    private func acceptDeal(_ m: StoryModel) {
        dealBusy = true
        dealError = nil
        Task {
            defer { dealBusy = false }
            do {
                try await m.acceptDeal()
                Analytics.capture("story_deal_accepted")
                Haptics.success()
            } catch {
                dealError = "Couldn't make the deal. Try again."
            }
        }
    }

    private var epilogue: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Epilogue").font(PCFont.headingLG).foregroundStyle(PC.ink)
            StoryText(text: story.epilogue.home)
        }
        .pcCard()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("story-epilogue")
    }
}

/// A challenger's rewards, wrapped onto as many lines as they need.
struct FlowRewards: View {
    let rewards: [StoryReward]

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach(rewards) { StoryRewardChip(reward: $0) }
        }
    }
}

/// Left-to-right rows that wrap (reward chips).
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowH: CGFloat = 0, maxX: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if x > 0 && x + size.width > width {
                y += rowH + spacing
                x = 0
                rowH = 0
            }
            x += size.width + spacing
            maxX = max(maxX, x - spacing)
            rowH = max(rowH, size.height)
        }
        return CGSize(width: min(maxX, width), height: y + rowH)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowH: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            if x > bounds.minX && x + size.width > bounds.maxX {
                y += rowH + spacing
                x = bounds.minX
                rowH = 0
            }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: min(size.width, bounds.width), height: size.height))
            x += size.width + spacing
            rowH = max(rowH, size.height)
        }
    }
}
