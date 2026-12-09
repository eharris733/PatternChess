import SwiftUI
import UIKit

/// Community (the web's /profile Community group): the leaderboard switch,
/// where OTB events are listed for, and your invite link.
struct CommunitySection: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        AccountSection(title: "Community") {
            PCToggleRow(title: "Show me on leaderboards", isOn: Binding(
                get: { !(app.profile?.leaderboardOptOut ?? false) },
                set: { v in Task { await app.update([.leaderboardOptOut: .bool(!v)]) } }
            ))
            .accessibilityIdentifier("leaderboard-visible")
            Divider().overlay(PC.ink.opacity(0.3))
            EventsRegionSetting()
        }
        InviteCard()
    }
}

/// `EventsStateSetting`: the country (and US state) events are listed for.
/// With nothing saved it shows the approximate-location guess and never
/// writes it (src/hooks/useEventsRegion.ts).
private struct EventsRegionSetting: View {
    @Environment(AppModel.self) private var app
    @State private var located: EventsLocation?
    @State private var error: String?

    private var saved: EventsRegion? {
        EventRegions.savedRegion(country: app.profile?.eventsCountry, state: app.profile?.eventsState)
    }

    private var region: EventsRegion? {
        saved ?? EventRegions.guess(locatedCountry: located?.country, locatedRegion: located?.region, timezone: LocalDate.detectTimezone())
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Events near you").font(PCFont.label)
            Text("Over-the-board tournaments near you show on your dashboard and in your Sunday email.")
                .font(PCFont.small)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                countryMenu
                if region?.country == EventRegions.us { stateMenu }
            }
            if saved != nil {
                Button("Clear") { save(nil) }
                    .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                    .accessibilityIdentifier("events-clear")
            } else if let region {
                Text("Not saved (showing \(EventRegions.name(region)))").font(PCFont.small)
            }
            if let error { Text(error).font(PCFont.small).foregroundStyle(PC.incorrectText) }
        }
        .foregroundStyle(PC.ink)
        .task {
            if saved == nil, located == nil { located = try? await API.locateForEvents() }
        }
    }

    private var countryMenu: some View {
        Menu {
            ForEach(EventRegions.countries, id: \.code) { c in
                Button(c.name) {
                    let keepState = c.code == EventRegions.us && region?.country == EventRegions.us ? region?.state : nil
                    save(EventsRegion(country: c.code, state: keepState))
                }
            }
        } label: {
            menuLabel(region.map { EventRegions.countryName($0.country) } ?? "Pick a country")
        }
        .accessibilityLabel("Your country")
        .accessibilityIdentifier("events-country")
    }

    private var stateMenu: some View {
        Menu {
            ForEach(EventRegions.states, id: \.code) { st in
                Button(st.name) { save(EventsRegion(country: EventRegions.us, state: st.code)) }
            }
        } label: {
            menuLabel(region?.state.map(EventRegions.stateName) ?? "Pick a state")
        }
        .accessibilityLabel("Your state")
        .accessibilityIdentifier("events-state")
    }

    private func menuLabel(_ text: String) -> some View {
        HStack(spacing: 6) {
            Text(text).lineLimit(1).minimumScaleFactor(0.8)
            Spacer(minLength: 4)
            Glyph(.down, size: 11)
        }
        .font(PCFont.mono(13, .bold))
        .foregroundStyle(PC.ink)
        .padding(.horizontal, 10)
        .frame(maxWidth: .infinity, minHeight: 38)
        .background(PC.surface)
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
    }

    private func save(_ r: EventsRegion?) {
        error = nil
        Task {
            await app.update([
                .eventsCountry: r.map { .string($0.country) },
                .eventsState: r.flatMap { $0.country == EventRegions.us ? $0.state : nil }.map { .string($0) },
            ])
            if app.updateFailed { error = "Could not save your location. Try again." }
        }
    }
}

/// `InviteCard`: your referral link with your rank as the hook, and the
/// referral reward (3 months of Supporter perks per friend who trains their
/// first 20 positions).
private struct InviteCard: View {
    @Environment(AppModel.self) private var app
    @State private var summary: ReferralSummary?
    @State private var rank: Int?
    @State private var copied = false

    private var url: String {
        guard let code = app.profile?.referralCode, !code.isEmpty else { return "https://patternchess.com/" }
        return "https://patternchess.com/?ref=\(code)"
    }

    private var text: String {
        rank.map { "I'm #\($0) on the PatternChess leaderboard. Think you can beat me?" }
            ?? "I train my own blunders on PatternChess. Come compete with me on the leaderboard."
    }

    var body: some View {
        let needed = summary?.positionsNeeded ?? 20
        let joined = app.profile?.referralsCount ?? 0
        let earned = summary?.rewardsEarned ?? 0
        VStack(alignment: .leading, spacing: 10) {
            Text("Invite a friend to compete").font(PCFont.headingMD)
            (Text("Send your link. When a friend joins and trains their first \(needed) positions, you get 3 months of Supporter perks and they get a month.")
             + Text(joined > 0 ? " \(joined) \(joined == 1 ? "friend has" : "friends have") joined so far." : "").font(PCFont.bodyStrong))
                .font(PCFont.body)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("invite-reward")
            if earned > 0 {
                Text(summary?.perksUntil.flatMap(ISODate.parse).map {
                    "Your invites have earned you Supporter perks until \($0.formatted(date: .long, time: .omitted))."
                } ?? "Your invites earned \(earned) \(earned == 1 ? "reward" : "rewards") so far.")
                    .font(PCFont.bodyStrong)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 10) {
                Button { share() } label: {
                    HStack(spacing: 8) {
                        Glyph(.share, size: 16)
                        Text("Invite")
                    }
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("invite-share")
                Button(copied ? "Link copied" : "Copy invite link") { copy() }
                    .buttonStyle(.pcSecondary)
                    .accessibilityIdentifier("invite-copy")
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("invite-card")
        .task(id: app.profile?.id) {
            async let s = try? API.referralSummary()
            async let board = try? API.leaderboard(metric: .solved, window: .all, limit: 1)
            summary = await s
            rank = await board?.me?.rank
        }
    }

    private func share() {
        SharePresenter.present(items: [text, URL(string: url) as Any].compactMap { $0 }) { completed in
            if completed { recordShare() }
        }
    }

    private func copy() {
        UIPasteboard.general.string = "\(text) \(url)"
        copied = true
        Haptics.select()
        recordShare()
        Task {
            try? await Task.sleep(for: .seconds(3))
            copied = false
        }
    }

    /// `recordShare`: +1 toward the share achievements.
    private func recordShare() {
        Task {
            try? await API.incrementShares()
            await app.reloadProfile()
        }
    }
}

/// The system share sheet, from whatever is on screen; `completion` says
/// whether the player actually shared.
enum SharePresenter {
    @MainActor
    static func present(items: [Any], completion: @escaping (Bool) -> Void) {
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        vc.completionWithItemsHandler = { _, completed, _, _ in completion(completed) }
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState == .foregroundActive }),
              var top = scene.windows.first(where: \.isKeyWindow)?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        vc.popoverPresentationController?.sourceView = top.view
        vc.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
        top.present(vc, animated: true)
    }
}
