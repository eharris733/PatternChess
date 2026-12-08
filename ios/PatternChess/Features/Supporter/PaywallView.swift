import StoreKit
import SwiftUI

enum PaywallReason: Equatable {
    case general
    case dailyLimit(QuotaKind)
    case item(String)
    case villain(String)

    var title: String {
        switch self {
        case .general: "Become a supporter"
        case .dailyLimit(.positions): "Today's blunders: done"
        case .dailyLimit(.openings): "Today's opening reviews: done"
        case .dailyLimit(.endgames): "Today's endgames: done"
        case .item(let name): "\(name) is a supporter perk"
        case .villain(let name): "Play \(name) now"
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

    private static let perks: [(PCIcon, String, String)] = [
        (.train, "Unlimited training", "No daily limit on blunders, opening reviews or endgames."),
        (.today, "Bigger daily plans", "The Obsessed plan, or your own goal past 20 positions."),
        (.play, "Every villain", "Play any of them now, in any order."),
        (.theme, "Every look", "All board themes and piece sets."),
        (.supporter, "Supporter heart", "Next to your name on the leaderboards."),
    ]

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Supporter", leading: .close) { dismiss() }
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
                if !app.isSupporter, !store.products.isEmpty { buyBar }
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
            if let product = store.products.first(where: { $0.id == selected }) {
                Text("\(product.displayPrice) \(product.id == SupporterStore.annualId ? "a year" : "a month"), renewing until you cancel in your App Store settings.")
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
                if case .dailyLimit = reason, let resets = app.counts?.resetsAt {
                    CountdownText(until: resets, prefix: "More in ").font(PCFont.mono(14, .semibold))
                }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(PC.ink)
    }

    @ViewBuilder private var plans: some View {
        if store.products.isEmpty {
            if store.loadingProducts {
                SkeletonCards(count: 2, height: 28)
            } else {
                PCErrorCard(title: "Couldn't load the prices", error: URLError(.notConnectedToInternet)) {
                    Task { await store.loadProducts() }
                }
            }
        } else {
            VStack(spacing: 10) { ForEach(store.products, id: \.id) { planCard($0) } }
        }
    }

    private func planCard(_ product: Product) -> some View {
        let isAnnual = product.id == SupporterStore.annualId
        let active = selected == product.id
        return Button {
            selected = product.id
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
                        if isAnnual, let saving = annualSaving { Pill(text: "Save \(saving)%", fill: PC.action, fg: PC.onAction) }
                    }
                    if isAnnual, let perMonth = perMonth(product) {
                        Text("\(perMonth)/month, billed annually").font(PCFont.small)
                    } else {
                        Text("Billed monthly").font(PCFont.small)
                    }
                }
                Spacer(minLength: 4)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(product.displayPrice).font(PCFont.mono(18, .semibold))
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
        VStack(alignment: .leading, spacing: 10) {
            Text("You're a supporter. Thank you.").font(PCFont.headingMD)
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
            ForEach(Self.perks, id: \.1) { icon, title, detail in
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
