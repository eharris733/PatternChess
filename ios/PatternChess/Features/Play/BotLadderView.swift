import SwiftUI

/// Checkham City as a comic-book map (the web's /play/checkham-city), one of
/// Play's two pathways (`PlayHubView`). You are Bishopman; each stop is a Maia
/// villain. Beat one to open the next; the first two are open to everyone and
/// supporters can face any.
struct BotLadderView: View {
    /// Opened from the Play hub: a back bar in place of the tab's title.
    var pushed = false
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @State private var progress: BotProgress?
    @State private var loadError: Error?

    private let roster = BotRoster.shared

    var body: some View {
        VStack(spacing: 0) {
            if pushed { PCTopBar(title: roster.city, leading: .back) { dismiss() } }
            ladderScroll
        }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { Pathways.remember(.checkhamCity) }
    }

    private var ladderScroll: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if !pushed { TopBar(title: "Play") }
                    hero
                    if app.isSignedOut { guestNote }
                    if let progress {
                        ladder(progress)
                    } else if let loadError {
                        PCErrorCard(title: "Couldn't load your villains", error: loadError) { Task { await load() } }
                    } else {
                        SkeletonCards(count: 5, height: 76)
                    }
                    Text("The villains play like real people at their rating. They run on Maia (CSSLab, GPL-3.0), a neural net trained on millions of human games.")
                        .font(PCFont.small)
                        .foregroundStyle(PC.ink)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
            }
            .refreshable { await load() }
            // Open on the villain you're up against, once they're past the first screen.
            .onChange(of: nextIndex) { _, i in
                guard let i, i >= 3 else { return }
                withAnimation(.easeInOut(duration: 0.5)) { proxy.scrollTo(roster.bots[i].id, anchor: .center) }
            }
        }
        .task { await load() }
        .onChange(of: router.botGame == nil) { _, closed in if closed { Task { await load() } } }
    }

    private var nextIndex: Int? {
        progress.flatMap { roster.next(beaten: Set($0.beaten)) }.flatMap { roster.index($0.id) }
    }

    private func load() async {
        // Guests: nothing saved, so the first two villains are open (FREE_BOTS).
        if app.isSignedOut {
            progress = BotProgress(progress: [], beaten: [])
            return
        }
        do {
            progress = try await API.botProgress()
            loadError = nil
        } catch {
            if progress == nil { loadError = error }
        }
    }

    /// Guests play the first two villains; wins are saved once you sign up.
    private var guestNote: some View {
        HStack(spacing: 12) {
            Text("Playing as a guest. Sign up free to save your wins and unlock the rest of the city.")
                .font(PCFont.small)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button("Sign up") {
                router.askToSignIn("Sign up free to save your wins and unlock the rest of \(roster.city).", create: true)
            }
            .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
            .accessibilityIdentifier("play-guest-sign-up")
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("play-guest-note")
    }

    private var hero: some View {
        // bot_progress holds both pathways: count this city's villains only.
        let beaten = roster.bots.filter { progress?.beaten.contains($0.id) ?? false }.count
        return HStack(spacing: 14) {
            Image(beaten > 0 ? "portrait-bishopman-smug" : "portrait-bishopman-neutral")
                .resizable()
                .frame(width: 100, height: 100)
                .overlay(Rectangle().strokeBorder(PC.inkFixed, lineWidth: PC.border))
            VStack(alignment: .leading, spacing: 4) {
                Text(roster.city).font(PCFont.label)
                Text("You are \(roster.hero.name)").font(PCFont.headingLG)
                Text("Clean up the city, one villain at a time.").font(PCFont.small)
                Text("\(beaten) of \(roster.bots.count) villains beaten")
                    .font(PCFont.mono(14, .semibold))
                    .accessibilityIdentifier("play-progress")
            }
            .foregroundStyle(PC.inkFixed)
            Spacer(minLength: 0)
        }
        .padding(14)
        .background {
            // Gold and halftone: the comic cover. Fixed colours, so fixed ink.
            PC.goldLight
            Halftone(color: PC.inkFixed.opacity(0.22))
        }
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }

    private func ladder(_ progress: BotProgress) -> some View {
        let beaten = Set(progress.beaten)
        let next = roster.next(beaten: beaten)
        let records = Dictionary(uniqueKeysWithValues: progress.progress.map { ($0.botId, $0) })
        return VStack(spacing: 14) {
            ForEach(Array(roster.bots.enumerated()), id: \.element.id) { i, bot in
                let unlocked = roster.isUnlocked(bot.id, beaten: beaten, supporter: app.isSupporter)
                VillainCard(
                    bot: bot,
                    index: i,
                    unlocked: unlocked,
                    beaten: beaten.contains(bot.id),
                    isNext: next?.id == bot.id,
                    record: records[bot.id],
                    previous: i > 0 ? roster.bots[i - 1].name : nil
                ) {
                    if unlocked {
                        router.botGame = AppRouter.BotGameRequest(botId: bot.id)
                    } else if app.isSignedOut {
                        router.askToSignIn("Sign up free to save your wins and unlock the rest of \(roster.city).", create: true)
                    } else {
                        router.paywall = .villain(bot.name)
                    }
                }
                .id(bot.id)
                .padding(.leading, i % 2 == 0 ? 0 : 20)
                .padding(.trailing, i % 2 == 0 ? 20 : 0)
            }
        }
        .background(alignment: .center) {
            Rectangle()
                .fill(PC.ink.opacity(0.2))
                .frame(width: 4)
        }
    }
}

private struct VillainCard: View {
    let bot: Bot
    let index: Int
    let unlocked: Bool
    let beaten: Bool
    let isNext: Bool
    let record: BotRecord?
    let previous: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image("portrait-\(bot.id)-\(beaten ? "shocked" : isNext ? "smug" : "neutral")")
                    .resizable()
                    .frame(width: 84, height: 84)
                    .saturation(unlocked ? 1 : 0)
                    .opacity(unlocked ? 1 : 0.7)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    .overlay(alignment: .bottomTrailing) {
                        if beaten { Icon(.correct, size: 32).offset(x: 8, y: 6) }
                        else if !unlocked { Icon(.lock, size: 34).offset(x: 8, y: 6) }
                    }
                VStack(alignment: .leading, spacing: 4) {
                    if isNext || final {
                        Pill(text: isNext ? (final ? "Final boss" : "Up next") : "Final boss",
                             fill: isNext ? PC.action : PC.incorrect, fg: isNext ? PC.onAction : .white)
                    }
                    Text(bot.name).font(PCFont.headingMD).lineLimit(1).minimumScaleFactor(0.8)
                    Text(bot.tagline).font(PCFont.small).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                    if !unlocked, let previous {
                        Text("Beat \(previous) to unlock").font(PCFont.label).multilineTextAlignment(.leading)
                    } else {
                        HStack(spacing: 10) {
                            Text(verbatim: "\(bot.elo) Elo")
                            if let r = record, r.wins + r.losses + r.draws > 0 {
                                Text(verbatim: "\(r.wins)W \(r.losses)L \(r.draws)D")
                            }
                        }
                        .font(PCFont.mono(13, .semibold))
                    }
                }
                .foregroundStyle(PC.ink)
                Spacer(minLength: 0)
            }
            .padding(12)
            // Each villain's own colour down the side.
            .overlay(alignment: .leading) {
                Color(hex: unlocked ? bot.color : "#8a8579").frame(width: 6)
            }
        }
        .buttonStyle(.pcCard(padding: 0))
        .accessibilityIdentifier("bot-\(bot.id)")
        .accessibilityValue(beaten ? "beaten" : unlocked ? "open" : "locked")
    }

    private var final: Bool { index == BotRoster.shared.bots.count - 1 }
}
