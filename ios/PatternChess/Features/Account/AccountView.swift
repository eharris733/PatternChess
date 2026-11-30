import SwiftUI

/// Appearance follows the system unless the player picks one (per device).
enum AppearanceSetting: String, CaseIterable {
    case system = "System", light = "Light", dark = "Dark"
    var scheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

/// The account sheet from the avatar: who you are, Supporter, daily plan,
/// look (theme + pieces, the web's /profile#look), training and app settings,
/// support and legal, sign out. All in the site look: cards, ink borders,
/// mono labels; no stock settings list.
struct AccountView: View {
    @Environment(AppModel.self) private var app
    @Environment(AuthStore.self) private var auth
    @Environment(AppRouter.self) private var router
    @Environment(SupporterStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @AppStorage("pc:appearance") private var appearance: AppearanceSetting = .system
    @AppStorage("pc:haptics") private var haptics = true
    @State private var look = LookModel.shared
    @State private var confirmSignOut = false
    @State private var confirmDelete = false
    @State private var showDeleted = false
    @State private var appleStillActive = false
    @State private var deleteError: String?
    @State private var showLicences = false

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Account", leading: .close) { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    header
                    section("Supporter") { supporter }
                    section("Daily plan", card: false) { CommitmentPicker() }
                    section("Look") { lookPicker }
                    section("Training") {
                        PCToggleRow(title: "Autoplay the lines after a miss", isOn: binding(\.autoplayRefutation, .autoplayRefutation, default: true))
                        PCToggleRow(title: "Show the answer after a miss", isOn: binding(\.showAnswerOnMiss, .showAnswerOnMiss, default: false))
                        PCToggleRow(title: "Hide extra info when solving", isOn: Binding(get: { !(app.profile?.revealBeforeSolve ?? false) }, set: { v in Task { await app.update([.revealBeforeSolve: .bool(!v)]) } }))
                        PCToggleRow(title: "Play sounds", isOn: binding(\.soundsEnabled, .soundsEnabled, default: true))
                        PCToggleRow(title: "Rated games only", isOn: binding(\.preferredRatedOnly, .preferredRatedOnly, default: true))
                    }
                    section("App") {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Appearance").font(PCFont.label).foregroundStyle(PC.ink)
                            PCSegmented(options: AppearanceSetting.allCases, selection: $appearance) { $0.rawValue }
                            if look.forcedScheme != nil {
                                Text("Your theme sets light or dark.").font(PCFont.small).foregroundStyle(PC.ink)
                            }
                        }
                        PCToggleRow(title: "Haptics", isOn: $haptics)
                    }
                    section("Support") {
                        PCLinkRow(title: "Send feedback", systemImage: "envelope") {
                            if let url = URL(string: "mailto:elliot@patternchess.com?subject=PatternChess%20iOS") { openURL(url) }
                        }
                        PCLinkRow(title: "Open PatternChess on the web", systemImage: "safari") { openURL(APIConfig.siteURL) }
                    }
                    section("Legal") {
                        PCLinkRow(title: "Privacy policy", systemImage: "hand.raised") { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
                        PCLinkRow(title: "Terms of service", systemImage: "doc.text") { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
                        PCLinkRow(title: "Open-source licences", systemImage: "chevron.left.forwardslash.chevron.right") { showLicences = true }
                    }
                    VStack(spacing: 10) {
                        Button("Sign out") { confirmSignOut = true }
                            .buttonStyle(.pcSecondary)
                            .accessibilityIdentifier("sign-out")
                        Button("Delete account") { confirmDelete = true }
                            .font(PCFont.mono(13, .semibold))
                            .foregroundStyle(PC.incorrect)
                            .padding(.vertical, 6)
                            .accessibilityIdentifier("delete-account")
                        if let deleteError { Text(deleteError).font(PCFont.small).foregroundStyle(PC.incorrect) }
                        Text(versionLine).font(PCFont.mono(11)).foregroundStyle(PC.ink)
                    }
                    .frame(maxWidth: .infinity)
                }
                .padding(16)
            }
            .accessibilityIdentifier("account-scroll")
        }
        .pcScreen()
        .sheet(isPresented: $showLicences) { LicencesView() }
        .confirmationDialog("Sign out of PatternChess?", isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) {
                dismiss()
                Task { await auth.signOut() }
            }
        }
        .alert("Delete your account?", isPresented: $confirmDelete) {
            Button("Delete everything", role: .destructive) { Task { await deleteAccount() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This deletes your games, positions, progress and settings for good. A web Supporter subscription is canceled. This can't be undone.")
        }
        .alert("Account deleted", isPresented: $showDeleted) {
            Button("OK") { auth.finishDeletion() }
        } message: {
            Text(appleStillActive
                 ? "Your App Store subscription keeps renewing until you cancel it in Settings → Apple ID → Subscriptions."
                 : "Thanks for training with PatternChess.")
        }
    }

    private var versionLine: String {
        let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        let b = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
        return "PatternChess \(v) (\(b))"
    }

    // MARK: Sections

    private var header: some View {
        HStack(spacing: 14) {
            AccountGlyph(name: app.profile?.displayName, size: 56)
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 6) {
                    Text(app.profile?.displayName ?? "Player").font(PCFont.headingLG)
                    if app.isSupporter {
                        Image(systemName: "heart.fill").font(.system(size: 14)).foregroundStyle(PC.incorrect)
                    }
                }
                if let email = auth.user?.email { Text(email).font(PCFont.small) }
                HStack(spacing: 6) {
                    if let l = app.profile?.lichessUsername, !l.isEmpty { AccountChip(logo: "logo-lichess", template: true, name: l) }
                    if let c = app.profile?.chesscomUsername, !c.isEmpty { AccountChip(logo: "logo-chesscom", template: false, name: c) }
                }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }

    @ViewBuilder private var supporter: some View {
        if app.isSupporter {
            HStack(spacing: 10) {
                Image(systemName: "heart.fill").foregroundStyle(PC.incorrect)
                Text("You're a supporter. Thank you.").font(PCFont.body)
            }
            .foregroundStyle(PC.ink)
        } else {
            Button {
                router.showAccount = false
                router.paywall = .general
            } label: {
                Label("Become a supporter", systemImage: "heart")
            }
            .buttonStyle(.pcPrimary)
        }
        PCLinkRow(title: "Restore purchases", systemImage: "arrow.clockwise") { Task { await store.restore() } }
        if let msg = store.message { Text(msg).font(PCFont.small).foregroundStyle(PC.ink) }
    }

    /// Themes and piece sets (the web's ThemePicker / piece picker). Rewards
    /// unlock on the path (positions trained); supporters have all of them.
    private var lookPicker: some View {
        let positions = app.totals?.positions ?? 0
        let current = app.profile?.theme
        let currentPieces = app.profile?.pieceSet
        return VStack(alignment: .leading, spacing: 14) {
            Text("Theme").font(PCFont.label).foregroundStyle(PC.ink)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 2), spacing: 10) {
                ForEach(PCTheme.allCases) { t in
                    let open = Appearance.unlocked(t, positions: positions, supporter: app.isSupporter, current: current)
                    ThemeSwatch(theme: t, selected: Appearance.theme == t, locked: !open) {
                        if open { Task { await setTheme(t) } } else { lockedTapped("The \(t.label) theme") }
                    }
                }
            }
            Text("Pieces").font(PCFont.label).foregroundStyle(PC.ink)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(PCPieceSet.allCases) { set in
                        let open = Appearance.unlocked(set, positions: positions, supporter: app.isSupporter, current: currentPieces)
                        PieceSetSwatch(set: set, selected: Appearance.pieceSet == set, locked: !open) {
                            if open {
                                Task { await app.update([.pieceSet: set == .cburnett ? nil : .string(set.rawValue)]) }
                            } else {
                                lockedTapped("The \(set.label) pieces")
                            }
                        }
                    }
                }
                .padding(.bottom, 4)
            }
        }
    }

    private func setTheme(_ t: PCTheme) async {
        // `board_theme` keeps its 5-value CHECK, so only the originals go there too.
        var patch: [ProfileField: RPCValue?] = [.theme: .string(t.rawValue)]
        if t.isFree { patch[.boardTheme] = .string(t.rawValue) }
        await app.update(patch)
        Haptics.select()
    }

    /// Every lock leads to checkout (CLAUDE.md "Supporter tier").
    private func lockedTapped(_ item: String) {
        router.showAccount = false
        router.paywall = .item(item)
    }

    private func section<Content: View>(_ title: String, card: Bool = true, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(PCFont.label).foregroundStyle(PC.ink)
            if card {
                VStack(alignment: .leading, spacing: 14) { content() }
                    .pcCard(shadow: false)
            } else {
                content()
            }
        }
    }

    private func deleteAccount() async {
        deleteError = nil
        do {
            let result = try await auth.deleteAccount()
            appleStillActive = result.appleSubscriptionActive
            showDeleted = true
        } catch {
            deleteError = (error as? APIError)?.message ?? "We couldn't delete your account. Try again."
        }
    }

    /// A toggle bound to one boolean profile column (optimistic: the local
    /// copy updates when the write returns).
    private func binding(_ key: KeyPath<ProfileRow, Bool?>, _ field: ProfileField, default def: Bool) -> Binding<Bool> {
        Binding(
            get: { app.profile?[keyPath: key] ?? def },
            set: { value in Task { await app.update([field: .bool(value)]) } }
        )
    }
}

/// A setting row with the site's square switch.
struct PCToggleRow: View {
    var title: String
    @Binding var isOn: Bool

    var body: some View {
        Button {
            isOn.toggle()
            Haptics.select()
        } label: {
            HStack {
                Text(title).font(PCFont.body).foregroundStyle(PC.ink).multilineTextAlignment(.leading)
                Spacer()
                ZStack(alignment: isOn ? .trailing : .leading) {
                    Rectangle().fill(isOn ? PC.accent : PC.surface3)
                    Rectangle()
                        .fill(PC.surface)
                        .frame(width: 18, height: 18)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                        .padding(3)
                }
                .frame(width: 46, height: 26)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                .animation(.spring(duration: 0.2), value: isOn)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityValue(isOn ? "On" : "Off")
        .accessibilityAddTraits(.isButton)
    }
}

/// A tappable row that leads somewhere (a link, a sheet).
struct PCLinkRow: View {
    var title: String
    var systemImage: String
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: systemImage).frame(width: 20)
                Text(title).font(PCFont.body)
                Spacer()
                Image(systemName: "chevron.right").font(.system(size: 12, weight: .semibold))
            }
            .foregroundStyle(PC.ink)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Mono segmented control in the site look.
struct PCSegmented<T: Hashable>: View {
    let options: [T]
    @Binding var selection: T
    let label: (T) -> String

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.self) { o in
                Button {
                    selection = o
                    Haptics.select()
                } label: {
                    Text(label(o))
                        .font(PCFont.mono(13, .semibold))
                        .foregroundStyle(selection == o ? PC.paper : PC.ink)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 9)
                        .background(selection == o ? PC.ink : PC.surface)
                }
                .buttonStyle(.plain)
            }
        }
        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
    }
}

/// One theme, like the web's ThemePicker tile: on the theme's surface, a
/// 4x4 mini board in its squares beside strips of its page, accent and ink,
/// and the name in its own ink. Default shows the palette it has right now
/// (paper in light mode, ink in dark).
private struct ThemeSwatch: View {
    let theme: PCTheme
    let selected: Bool
    let locked: Bool
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = theme == .default && scheme == .dark ? PCTheme.inverse.palette : theme.palette
        let ink = Color(p.ink.ui)
        return Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    VStack(spacing: 0) {
                        ForEach(0..<4, id: \.self) { row in
                            HStack(spacing: 0) {
                                ForEach(0..<4, id: \.self) { col in
                                    Rectangle().fill(Color(((row + col) % 2 == 0 ? p.boardLight : p.boardDark).ui))
                                }
                            }
                        }
                    }
                    .aspectRatio(1, contentMode: .fit)
                    .overlay(Rectangle().strokeBorder(ink, lineWidth: 1))
                    VStack(alignment: .leading, spacing: 4) {
                        Rectangle().fill(Color(p.bg.ui)).frame(height: 7)
                            .overlay(Rectangle().strokeBorder(ink.opacity(0.25), lineWidth: 1))
                        Rectangle().fill(Color(p.accentLight.ui)).frame(height: 7).frame(maxWidth: .infinity, alignment: .leading)
                            .scaleEffect(x: 0.75, anchor: .leading)
                        Rectangle().fill(ink).frame(height: 7)
                            .scaleEffect(x: 0.5, anchor: .leading)
                    }
                    .frame(maxWidth: .infinity)
                }
                .frame(height: 48)
                .opacity(locked ? 0.5 : 1)
                HStack(spacing: 3) {
                    if locked { Image(systemName: "lock.fill").font(.system(size: 8, weight: .bold)) }
                    Text(theme.label)
                        .font(PCFont.mono(10, .semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .foregroundStyle(ink)
            }
            .padding(7)
            .background(Color(p.surface.ui))
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 3 : 1))
            .overlay(alignment: .topTrailing) {
                if selected {
                    Image(systemName: "checkmark")
                        .font(.system(size: 8, weight: .heavy))
                        .foregroundStyle(PC.paper)
                        .frame(width: 15, height: 15)
                        .background(PC.ink)
                }
            }
        }
        .buttonStyle(PCRowButtonStyle())
        .accessibilityLabel("\(theme.label) theme\(locked ? ", locked" : "")\(selected ? ", selected" : "")")
        .accessibilityIdentifier("theme-\(theme.rawValue)")
    }
}

/// One piece set: its knight and king on a light square.
private struct PieceSetSwatch: View {
    let set: PCPieceSet
    let selected: Bool
    let locked: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 4) {
                HStack(spacing: 0) {
                    Image(set.imageName("wN")).resizable().scaledToFit()
                    Image(set.imageName("bK")).resizable().scaledToFit()
                }
                .padding(4)
                .frame(width: 76, height: 42)
                .background(PC.boardLight)
                .overlay(alignment: .topTrailing) {
                    if locked {
                        Image(systemName: "lock.fill").font(.system(size: 10, weight: .bold)).foregroundStyle(PC.ink).padding(3)
                    }
                }
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 3 : 1))
                .opacity(locked ? 0.55 : 1)
                Text(set.label).font(PCFont.mono(10, .medium)).foregroundStyle(PC.ink)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(set.label) pieces\(locked ? ", locked" : "")\(selected ? ", selected" : "")")
        .accessibilityIdentifier("pieces-\(set.rawValue)")
    }
}

/// Casual 5+1 / Regular 10+1 / Serious 20+2 / Obsessed 30+3 (Obsessed is a
/// supporter plan): COMMITMENT_PRESETS. Each preset is a bordered tile with
/// full-ink text (selected = accent box and a thicker border); a lock leads
/// to checkout, never a dimmed row.
struct CommitmentPicker: View {
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router

    var body: some View {
        let current = app.storedGoals.level
        VStack(spacing: 8) {
            ForEach(DailyGoal.commitmentPresetOrder, id: \.self) { level in
                let goals = DailyGoal.goalsFor(level)
                let locked = DailyGoal.needsSupporter(goals) && !app.isSupporter
                let selected = level == current
                Button {
                    if locked {
                        router.showAccount = false
                        router.paywall = .item("The \(level.label) plan")
                        return
                    }
                    Haptics.select()
                    Task {
                        await app.update([
                            .commitmentLevel: .string(level.rawValue),
                            .dailyPositionsGoal: .int(goals.positionsPerDay),
                            .dailyGamesGoal: .int(goals.gamesPerDay),
                        ])
                        await app.refreshCounts()
                    }
                } label: {
                    HStack(spacing: 12) {
                        Rectangle()
                            .fill(selected ? PC.accent : PC.surface)
                            .frame(width: 18, height: 18)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                            .overlay {
                                if selected {
                                    Image(systemName: "checkmark").font(.system(size: 10, weight: .heavy)).foregroundStyle(PC.paper)
                                }
                            }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(level.label)
                                .font(PCFont.headingMD)
                                .foregroundStyle(PC.ink)
                            Text(DailyGoal.planSummary(goals))
                                .font(PCFont.small)
                                .foregroundStyle(PC.ink)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer(minLength: 0)
                        if locked { LockBadge(text: "Supporter") }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(selected ? PC.surface3 : PC.surface)
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 2.5 : 1))
                    .contentShape(Rectangle())
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityIdentifier("commitment-\(level.rawValue)")
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
    }
}

/// A tappable row that nudges on press and never fades (`.plain` dims its
/// label while pressed or disabled, which read as washed-out text).
struct PCRowButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .offset(x: configuration.isPressed ? 1 : 0, y: configuration.isPressed ? 1 : 0)
    }
}

struct LicencesView: View {
    @Environment(\.dismiss) private var dismiss
    private let entries: [(String, String)] = [
        ("Stockfish", "Stockfish 17 by the Stockfish developers, GNU General Public License v3, with its NNUE networks. Source: github.com/official-stockfish/Stockfish. PatternChess's own source: github.com/eharris733/PatternChess."),
        ("ChessKitEngine", "chesskit-engine by the chesskit-app authors, MIT licence. Runs Stockfish on the device."),
        ("Maia", "The bots' Maia chess nets by the CSSLab (McIlroy-Young, Sen, Kleinberg and Anderson), GNU General Public License v3, converted to Core ML for this app. Source: github.com/CSSLab/maia-chess."),
        ("ChessKit", "chesskit-swift by the chesskit-app authors, MIT licence. Chess rules, FEN and SAN."),
        ("Chess pieces", "Classic: cburnett by Colin M.L. Burnett, via chessground (GPLv2+ / CC BY-SA 3.0 / BSD). Chessnut: Alexis Luengas, Apache 2.0. Vector: RhosGFX, CC0 1.0. Fantasy, Celtic and Spatial: Maurizio Monge, MIT. Sticker: drawn for PatternChess."),
        ("Inter", "Inter by Rasmus Andersson, SIL Open Font License 1.1."),
        ("JetBrains Mono", "JetBrains Mono by JetBrains, SIL Open Font License 1.1."),
        ("Lichess and Chess.com marks", "Simple Icons (CC0), used only to name each platform."),
    ]

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Open-source licences", leading: .close) { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(entries, id: \.0) { e in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(e.0).font(PCFont.headingMD)
                            Text(e.1).font(PCFont.small)
                        }
                        .foregroundStyle(PC.ink)
                        .pcCard(shadow: false)
                    }
                }
                .padding(16)
            }
        }
        .pcScreen()
    }
}
