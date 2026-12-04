import SwiftUI

/// The Play tab: Checkham City as a comic-book map (the web's /play). You are
/// Bishopman; each stop is a Maia villain. Beat one to open the next; the
/// first two are open to everyone and supporters can face any.
struct BotLadderView: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var progress: BotProgress?
    @State private var loadError: String?

    private let roster = BotRoster.shared

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                TopBar(title: "Play")
                hero
                if app.isSignedOut { guestNote }
                if let progress {
                    ladder(progress)
                } else if let loadError {
                    PCEmptyState(title: "Couldn't load the city", message: loadError, systemImage: "wifi.exclamationmark", actionTitle: "Try again") {
                        Task { await load() }
                    }
                } else {
                    PCLoader(label: "Entering \(roster.city)").frame(maxWidth: .infinity, minHeight: 200)
                }
                Text("The villains play like real people at their rating: they run on Maia (CSSLab, GPL-3.0), a neural net trained on millions of human games.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .refreshable { await load() }
        .pcScreen()
        .toolbar(.hidden, for: .navigationBar)
        .task { await load() }
        .onChange(of: router.botGame == nil) { _, closed in if closed { Task { await load() } } }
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
            if progress == nil { loadError = (error as? APIError)?.message ?? error.localizedDescription }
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
                router.askToSignIn("Sign up free to save your wins and unlock the rest of \(roster.city).")
            }
            .buttonStyle(.pc(.ink, fullWidth: false))
            .accessibilityIdentifier("play-guest-sign-up")
        }
        .foregroundStyle(PC.ink)
        .padding(12)
        .background(PC.surface3)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("play-guest-note")
    }

    private var hero: some View {
        let beaten = progress?.beaten.count ?? 0
        return HStack(spacing: 14) {
            Image(beaten > 0 ? "portrait-bishopman-smug" : "portrait-bishopman-neutral")
                .resizable()
                .frame(width: 92, height: 92)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .background(Rectangle().fill(PC.ink).offset(x: PC.shadowOffset, y: PC.shadowOffset))
            VStack(alignment: .leading, spacing: 4) {
                Text(roster.city.uppercased()).font(PCFont.mono(11, .semibold)).foregroundStyle(PC.accent)
                Text("You are \(roster.hero.name)").font(PCFont.headingLG)
                Text("Clean up the city, one villain at a time.").font(PCFont.small)
                Text("\(beaten) of \(roster.bots.count) villains beaten")
                    .font(PCFont.mono(12, .semibold))
                    .accessibilityIdentifier("play-progress")
            }
            .foregroundStyle(PC.ink)
        }
        .pcCard(fill: PC.surface)
        .background(Halftone(color: PC.ink.opacity(0.35)).padding(.trailing, PC.shadowOffset).padding(.bottom, PC.shadowOffset))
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
                        router.askToSignIn("Sign up free to save your wins and unlock the rest of \(roster.city).")
                    } else {
                        router.paywall = .item("\(bot.name), early")
                    }
                }
                .padding(.leading, i % 2 == 0 ? 0 : 28)
                .padding(.trailing, i % 2 == 0 ? 28 : 0)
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
                ZStack(alignment: .topTrailing) {
                    Image("portrait-\(bot.id)-\(beaten ? "shocked" : isNext ? "smug" : "neutral")")
                        .resizable()
                        .frame(width: 70, height: 70)
                        .saturation(unlocked ? 1 : 0)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                    if beaten {
                        Image(systemName: "checkmark")
                            .font(.system(size: 11, weight: .heavy))
                            .foregroundStyle(Color.white)
                            .frame(width: 22, height: 22)
                            .background(PC.correct)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1.5))
                            .offset(x: 6, y: -6)
                    }
                    if !unlocked {
                        Image(systemName: "lock.fill")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(PC.ink)
                            .frame(width: 30, height: 30)
                            .background(PC.surface)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1.5))
                            .frame(width: 70, height: 70)
                    }
                }
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(bot.name).font(PCFont.headingMD)
                        if index == BotRoster.shared.bots.count - 1 {
                            Text("FINAL BOSS").font(PCFont.mono(9, .semibold)).foregroundStyle(PC.incorrect)
                        }
                    }
                    Text(bot.tagline).font(PCFont.small).lineLimit(2).multilineTextAlignment(.leading)
                    HStack(spacing: 8) {
                        Text(verbatim: "Plays like \(bot.elo)").font(PCFont.mono(11))
                        if let r = record, r.wins + r.losses + r.draws > 0 {
                            Text(verbatim: "\(r.wins)W \(r.losses)L \(r.draws)D").font(PCFont.mono(11))
                        }
                    }
                    if !unlocked, let previous {
                        Text("Beat \(previous) to unlock").font(PCFont.mono(11, .semibold))
                    }
                }
                .foregroundStyle(PC.ink)
                Spacer(minLength: 0)
            }
            .padding(10)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(isNext ? PC.accentLight : PC.ink, lineWidth: isNext ? 3 : PC.border))
            .background(Rectangle().fill(PC.ink).offset(x: unlocked ? PC.shadowOffset : 0, y: unlocked ? PC.shadowOffset : 0))
            .opacity(unlocked ? 1 : 0.75)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("bot-\(bot.id)")
        .accessibilityValue(beaten ? "beaten" : unlocked ? "open" : "locked")
    }
}
