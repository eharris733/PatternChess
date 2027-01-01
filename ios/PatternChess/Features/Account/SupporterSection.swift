import SwiftUI

/// Supporter (the web's SupporterSetting): what your support is doing now
/// (renewal, ending, a missed payment, invite rewards), or the way in. A web
/// (Stripe) subscription is managed on the web; an App Store one in the App Store.
struct SupporterSection: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @Environment(SupporterStore.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        AccountSection(title: "Baron") {
            let status = app.supporter
            let grantEnd = status?.runningGrantEnd()
            HStack(alignment: .top, spacing: 10) {
                if app.isSupporter { Icon(.supporter, size: 30) }
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(lines(status, grantEnd: grantEnd), id: \.self) { line in
                        Text(line).font(PCFont.body).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("supporter-status")
            if !app.isSupporter {
                Button {
                    router.paywall = .general
                } label: {
                    HStack(spacing: 8) {
                        Icon(.supporter, size: 26)
                        Text(status?.early == true ? "Become a Baron again" : "Become a Baron")
                    }
                }
                .buttonStyle(.pcPrimary)
                .accessibilityIdentifier("become-supporter")
            }
            if status?.appleActive() == true {
                PCLinkRow(title: "Manage in the App Store", glyph: .globe) {
                    if let url = URL(string: "https://apps.apple.com/account/subscriptions") { openURL(url) }
                }
            }
            PCLinkRow(title: "Restore purchases", glyph: .retry, busy: store.restoring) { Task { await store.restore() } }
            if let msg = store.message { Text(msg).font(PCFont.small) }
        }
        .foregroundStyle(PC.ink)
        .onDisappear { store.clearMessage() }
    }

    private func day(_ d: Date) -> String { d.formatted(date: .long, time: .omitted) }

    private func lines(_ s: SupporterStatus?, grantEnd: Date?) -> [String] {
        guard let s else { return ["Barons train without a daily limit and unlock every look, flair, course and article."] }
        var out: [String] = []
        if s.subscribed {
            let end = s.currentPeriodEndDate
            if s.status == "past_due" {
                out.append("Your last payment didn't go through. Stripe will try again.")
            } else if s.cancelAtPeriodEnd == true, let end {
                out.append("Your barony ends on \(day(end)). You keep the Founding Baron flair after that.")
            } else if let end {
                out.append("You're a Baron. Thank you! Next payment \(day(end)).")
            } else {
                out.append("You're a Baron. Thank you!")
            }
            if let grantEnd { out.append("Your invite rewards add perks until \(day(grantEnd)).") }
        } else if s.appleActive() {
            out.append("You're a Baron. Thank you!")
            if let grantEnd { out.append("Your invite rewards add perks until \(day(grantEnd)).") }
        } else if let grantEnd {
            out.append("You are a Baron until \(day(grantEnd)), thanks to the friends you invited.")
        } else if s.early {
            out.append("Thank you for being a Baron. Your Founding Baron flair stays yours.")
        } else {
            out.append("Barons train without a daily limit and unlock every look, flair, course and article.")
        }
        return out
    }
}
