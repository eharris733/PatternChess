import StoreKit
import SwiftUI

enum PaywallReason: Equatable {
    case general
    case dailyLimit(QuotaKind)
    case item(String)
    /// Change my plan, past what a free plan holds.
    case biggerPlan
    case villain(String)

    var title: String {
        switch self {
        case .general: "Become a Baron"
        case .dailyLimit(.positions): "Today's free blunders are used"
        case .dailyLimit(.openings): "Today's free opening reviews are used"
        case .dailyLimit(.endgames): "Today's free endgames are used"
        case .item(let name): "\(name) is a Baron perk"
        case .biggerPlan: "A bigger plan"
        case .villain(let name): "Play \(name) now"
        }
    }

    /// A line under the title (`changePlan.freeMax`).
    var detail: String? {
        guard self == .biggerPlan else { return nil }
        return "Free plans go up to \(DailyGoal.freeMaxPositions) blunders, \(DailyGoal.freeMaxOpenings) openings and \(DailyGoal.freeMaxEndgames) endgames a day."
    }
}

/// The Baron (supporter) sheet (Chessigma's paywall layout, our copy and look): what
/// you get, yearly vs monthly with real App Store prices, Continue, Restore.
struct PaywallView: View {
    var reason: PaywallReason = .general
    @Environment(AppModel.self) private var app
    @Environment(AuthStore.self) private var auth
    @Environment(SupporterStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var selected = SupporterStore.annualId

    private static let perks: [(PCIcon, String, String)] = [
        (.train, "Unlimited training", "No daily limit on blunders, opening reviews or endgames."),
        (.today, "Bigger daily plans", "More than \(DailyGoal.freeMaxPositions) blunders, \(DailyGoal.freeMaxOpenings) openings or \(DailyGoal.freeMaxEndgames) endgames a day."),
        (.play, "Every villain", "Play any of them now, in any order."),
        (.lesson, "Every course lesson", "Every day of every course, past the free ones."),
        (.theme, "Every look", "All board themes and piece sets."),
        (.supporter, "The Baron coin", "Next to your name on the leaderboards."),
    ]

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Baron", leading: .close) { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    header
                    if app.isSupporter { thanks } else { perksList; plans }
                    if app.isSupporter { perksList }
                    footer
                }
                .padding(16)
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if !app.isSupporter, !store.offers.isEmpty { buyBar }
            }
        }
        .pcScreen()
        .task { await store.loadProducts() }
        .onDisappear { store.clearMessage() }
    }

    private var buyBar: some View {
        PCBottomBar {
            if let message = store.message {
                Text(message)
                    .font(PCFont.label)
                    .foregroundStyle(PC.ink)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Button {
                guard let product = store.products.first(where: { $0.id == selected }), let uid = auth.user?.id else { return }
                Task { await store.purchase(product, userId: uid) }
            } label: {
                if store.purchasing { PCLoader(size: 22) } else { Text("Continue") }
            }
            .buttonStyle(.pcPrimary)
            .disabled(store.purchasing)
            .accessibilityIdentifier("paywall-continue")
            if let offer = store.offers.first(where: { $0.id == selected }) {
                Text("\(offer.displayPrice) \(offer.id == SupporterStore.annualId ? "a year" : "a month"), renewing until you cancel in your App Store settings.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 14) {
            Icon(.supporter, size: 76)
            VStack(alignment: .leading, spacing: 6) {
                Text(reason.title)
                    .font(PCFont.headingXL)
                    .fixedSize(horizontal: false, vertical: true)
                if let detail = reason.detail {
                    Text(detail).font(PCFont.body).fixedSize(horizontal: false, vertical: true)
                }
                if case .dailyLimit = reason, let resets = app.counts?.resetsAt {
                    CountdownText(until: resets, prefix: "More in ").font(PCFont.mono(14, .semibold))
                }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(PC.ink)
    }

    @ViewBuilder private var plans: some View {
        if store.offers.isEmpty {
            if store.loadingProducts {
                SkeletonCards(count: 2, height: 28)
            } else {
                PCErrorCard(title: "Couldn't load the prices", error: URLError(.notConnectedToInternet)) {
                    Task { await store.loadProducts() }
                }
            }
        } else {
            VStack(spacing: 10) { ForEach(store.offers) { planCard($0) } }
        }
    }

    private func planCard(_ offer: SupporterStore.Offer) -> some View {
        let isAnnual = offer.id == SupporterStore.annualId
        let active = selected == offer.id
        return Button {
            selected = offer.id
        } label: {
            HStack(alignment: .center, spacing: 12) {
                ZStack {
                    Rectangle().fill(active ? PC.action : PC.surface)
                    if active { Glyph(.check, size: 16).foregroundStyle(PC.onAction) }
                }
                .frame(width: 28, height: 28)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text(isAnnual ? "Yearly" : "Monthly").font(PCFont.headingMD)
                        if isAnnual, let saving = SupporterStore.annualSaving(store.offers) { Pill(text: "Save \(saving)%", fill: PC.action, fg: PC.onAction) }
                    }
                    Text(isAnnual ? "\(offer.perMonth)/month, billed annually" : "Billed monthly").font(PCFont.small)
                }
                Spacer(minLength: 4)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(offer.displayPrice).font(PCFont.mono(18, .semibold))
                    Text(isAnnual ? "/year" : "/month").font(PCFont.mono(13))
                }
            }
            .foregroundStyle(PC.ink)
            .padding(14)
            .background(active ? PC.action.opacity(0.18) : PC.surface)
            .background(PC.surface)
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: active ? 3 : PC.hairline))
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityIdentifier("plan-\(isAnnual ? "annual" : "monthly")")
    }

    private var thanks: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("You're a Baron. Thank you.").font(PCFont.headingMD)
            Button("Manage subscription") {
                if let url = URL(string: "https://apps.apple.com/account/subscriptions") { openURL(url) }
            }
            .buttonStyle(.pcSecondary)
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }

    private var perksList: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach((app.gold.on ? [(.supporter, "Double gold", "Every coin you earn counts twice, and crown squares open on your map.")] : []) + Self.perks, id: \.1) { icon, title, detail in
                HStack(spacing: 12) {
                    Icon(icon, size: 40)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(title).font(PCFont.bodyStrong)
                        Text(detail).font(PCFont.small).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                }
            }
        }
        .foregroundStyle(PC.ink)
        .pcCard(padding: 14)
    }

    private var footer: some View {
        HStack(spacing: 18) {
            Button(store.restoring ? "Restoring…" : "Restore purchases") { Task { await store.restore() } }
                .disabled(store.restoring)
            Button("Terms") { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
            Button("Privacy") { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
        }
        .buttonStyle(PCRowButtonStyle())
        .font(PCFont.label)
        .underline()
        .foregroundStyle(PC.ink)
        .frame(maxWidth: .infinity, minHeight: PC.tap)
    }
}
