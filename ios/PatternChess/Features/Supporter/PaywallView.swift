import StoreKit
import SwiftUI

enum PaywallReason: Equatable {
    case general
    case dailyLimit(QuotaKind)
    case item(String)

    var title: String {
        switch self {
        case .general: "Become a supporter"
        case .dailyLimit(.positions): "Today's positions: done"
        case .dailyLimit(.openings): "Today's opening reviews: done"
        case .dailyLimit(.endgames): "Today's endgames: done"
        case .item(let name): "\(name) is a supporter perk"
        }
    }
}

/// The Supporter sheet (Chessigma's paywall layout, our copy and look): what
/// you get, yearly vs monthly with real App Store prices, Continue, Restore.
struct PaywallView: View {
    var reason: PaywallReason = .general
    @Environment(AppModel.self) private var app
    @Environment(AuthStore.self) private var auth
    @Environment(SupporterStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var selected = SupporterStore.annualId

    private static let perks: [(String, String)] = [
        ("Unlimited training", "No daily limit on positions, opening reviews or endgames, and the Obsessed plan or a custom goal past 20."),
        ("Every look", "All board themes, piece sets and avatar items, without waiting for path milestones."),
        ("Courses + articles", "Every course lesson and the article at each path milestone."),
        ("Flair", "A badge next to your name on your profile and on the leaderboards."),
        ("Thanks", "You're the reason this exists."),
    ]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    header
                    if app.isSupporter {
                        thanks
                    } else {
                        plans
                        Button {
                            guard let product = store.products.first(where: { $0.id == selected }), let uid = auth.user?.id else { return }
                            Task { await store.purchase(product, userId: uid) }
                        } label: {
                            if store.purchasing { ProgressView().tint(.white) } else { Text("Continue") }
                        }
                        .buttonStyle(.pcPrimary)
                        .disabled(store.products.isEmpty || store.purchasing)
                        .accessibilityIdentifier("paywall-continue")
                        if let product = store.products.first(where: { $0.id == selected }) {
                            Text("\(product.displayPrice) \(product.id == SupporterStore.annualId ? "a year" : "a month"), renewing automatically until you cancel in your App Store settings. Your daily training stays free either way.")
                                .font(PCFont.small)
                                .foregroundStyle(PC.ink)
                        }
                    }
                    if let message = store.message {
                        Text(message).font(PCFont.small).foregroundStyle(PC.incorrect)
                    }
                    perksList
                    footer
                }
                .padding(16)
            }
            .pcScreen()
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: { Image(systemName: "xmark").foregroundStyle(PC.ink) }
                        .accessibilityLabel("Close")
                }
            }
            .task { await store.loadProducts() }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                BrandMark(size: 30)
                Text("PatternChess Supporter").font(PCFont.label)
            }
            Text(reason.title)
                .font(PCFont.headingXL)
                .foregroundStyle(PC.ink)
            if case .dailyLimit = reason, let resets = app.counts?.resetsAt {
                Text("Unlocks in \(DailyLimit.formatCountdown(until: resets)), or train unlimited as a supporter.")
                    .font(PCFont.body)
                    .foregroundStyle(PC.ink)
            }
        }
    }

    private var plans: some View {
        VStack(spacing: 12) {
            if store.loadingProducts && store.products.isEmpty {
                ProgressView().frame(maxWidth: .infinity, minHeight: 120)
            }
            ForEach(store.products, id: \.id) { product in
                planCard(product)
            }
        }
    }

    private func planCard(_ product: Product) -> some View {
        let isAnnual = product.id == SupporterStore.annualId
        let active = selected == product.id
        return Button {
            selected = product.id
            Haptics.select()
        } label: {
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        Text(isAnnual ? "Yearly" : "Monthly").font(PCFont.headingMD)
                        if isAnnual, let saving = annualSaving { Pill(text: "Save \(saving)%", fill: PC.accentLight) }
                    }
                    if isAnnual, let perMonth = perMonth(product) {
                        Text("\(perMonth)/month, billed annually").font(PCFont.small)
                    } else {
                        Text("Billed monthly").font(PCFont.small)
                    }
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text(product.displayPrice).font(PCFont.mono(18, .semibold))
                    Text(isAnnual ? "/year" : "/month").font(PCFont.mono(11))
                }
            }
            .foregroundStyle(PC.ink)
            .padding(14)
            .background(active ? PC.surface : PC.surface3)
            .overlay(Rectangle().strokeBorder(active ? PC.accent : PC.ink, lineWidth: active ? 3 : PC.border))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityIdentifier("plan-\(isAnnual ? "annual" : "monthly")")
    }

    private func perMonth(_ product: Product) -> String? {
        let monthly = product.price / 12
        return monthly.formatted(product.priceFormatStyle)
    }

    private var annualSaving: Int? {
        guard let a = store.annual?.price, let m = store.monthly?.price, m > 0 else { return nil }
        let pct = (1 - (NSDecimalNumber(decimal: a).doubleValue / (NSDecimalNumber(decimal: m).doubleValue * 12))) * 100
        return pct > 0 ? Int(pct.rounded()) : nil
    }

    private var thanks: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("You're a supporter. Thank you.", systemImage: "heart.fill")
                .font(PCFont.headingMD)
                .foregroundStyle(PC.ink)
            Text("Manage your subscription in your App Store settings.")
                .font(PCFont.small)
                .foregroundStyle(PC.ink)
            Button("Manage subscription") {
                if let url = URL(string: "https://apps.apple.com/account/subscriptions") { openURL(url) }
            }
            .buttonStyle(.pcSecondary)
        }
        .pcCard()
    }

    private var perksList: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("What supporters get").font(PCFont.headingMD).foregroundStyle(PC.ink)
            ForEach(Self.perks, id: \.0) { perk in
                VStack(alignment: .leading, spacing: 3) {
                    Text(perk.0).font(PCFont.mono(12, .semibold)).foregroundStyle(PC.accent)
                    Text(perk.1).font(PCFont.small).foregroundStyle(PC.ink)
                }
                .pcCard(padding: 12, shadow: false)
            }
        }
    }

    private var footer: some View {
        HStack(spacing: 18) {
            Button("Restore purchases") { Task { await store.restore() } }
            Button("Terms") { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
            Button("Privacy") { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
        }
        .font(PCFont.mono(12, .medium))
        .foregroundStyle(PC.accent)
        .frame(maxWidth: .infinity)
        .padding(.top, 4)
    }
}
