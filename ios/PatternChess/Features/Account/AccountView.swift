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
    @Environment(SyncCoordinator.self) private var sync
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
    @State private var deleting = false
    @State private var editing: ChessPlatform?

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "Account", leading: .close) { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    header
                    if app.updateFailed {
                        Text("That change didn't save. Check your connection and try again.")
                            .font(PCFont.bodyStrong)
                            .foregroundStyle(PC.incorrectText)
                            .pcCard(padding: 12)
                            .accessibilityIdentifier("settings-error")
                    }
                    section("Chess accounts") {
                        ForEach(ChessPlatform.allCases) { p in
                            ChessAccountRow(platform: p, username: username(p)) { editing = p }
                        }
                    }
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
                        PCLinkRow(title: "Send feedback", glyph: .mail) {
                            if let url = URL(string: "mailto:elliot@patternchess.com?subject=PatternChess%20iOS") { openURL(url) }
                        }
                        PCLinkRow(title: "Open PatternChess on the web", glyph: .globe) { openURL(APIConfig.siteURL) }
                    }
                    section("Legal") {
                        PCLinkRow(title: "Privacy policy", glyph: .shield) { openURL(APIConfig.siteURL.appendingPathComponent("privacy")) }
                        PCLinkRow(title: "Terms of service", glyph: .doc) { openURL(APIConfig.siteURL.appendingPathComponent("terms")) }
                        PCLinkRow(title: "Open-source licences", glyph: .code) { showLicences = true }
                    }
                    VStack(spacing: 10) {
                        Button("Sign out") { confirmSignOut = true }
                            .buttonStyle(.pcSecondary)
                            .accessibilityIdentifier("sign-out")
                        Button { confirmDelete = true } label: {
                            HStack(spacing: 8) {
                                if deleting { PCLoader(size: 18) }
                                Text(deleting ? "Deleting your account…" : "Delete account")
                            }
                            .font(PCFont.label)
                            .foregroundStyle(PC.incorrectText)
                            .frame(minHeight: PC.tap)
                        }
                        .buttonStyle(PCRowButtonStyle())
                        .disabled(deleting)
                        .accessibilityIdentifier("delete-account")
                        if let deleteError { Text(deleteError).font(PCFont.small).foregroundStyle(PC.incorrectText) }
                        Text(versionLine).font(PCFont.mono(12)).foregroundStyle(PC.ink)
                    }
                    .frame(maxWidth: .infinity)
                }
                .padding(16)
            }
            .accessibilityIdentifier("account-scroll")
        }
        .pcScreen()
        .sheet(isPresented: $showLicences) { LicencesView() }
        .sheet(item: $editing) { p in
            VStack(spacing: 0) {
                PCTopBar(title: p.label, leading: .close) { editing = nil }
                UsernameStep(
                    title: username(p) == nil ? "Add your \(p.label) account" : "Change your \(p.label) account",
                    subtitle: username(p) == nil ? "We only read your public games." : "Games you already have stay here.",
                    cta: "Save", only: p,
                    initial: username(p).map { .init(platform: p, name: $0) },
                    onSubmit: { platform, player in
                        if let message = await ChessAccounts.save(platform, player, app: app) { return message }
                        editing = nil
                        // Fetch the new account's games now; it shows on Today.
                        sync.start(app: app, analyzeLimit: 20)
                        return nil
                    }
                )
            }
            .pcScreen()
        }
        .pcConfirm(isPresented: $confirmSignOut, title: "Sign out of PatternChess?", confirm: "Sign out", cancel: "Stay") {
            dismiss()
            Task { await auth.signOut() }
        }
        .pcConfirm(
            isPresented: $confirmDelete, title: "Delete your account?",
            message: "This deletes your games, positions, progress and settings for good. A web Supporter subscription is canceled. This can't be undone.",
            confirm: "Delete everything", cancel: "Keep my account"
        ) { Task { await deleteAccount() } }
        .fullScreenCover(isPresented: $showDeleted) {
            PCEmptyState(
                title: "Account deleted",
                message: appleStillActive
                    ? "Your App Store subscription keeps renewing until you cancel it in Settings → Apple ID → Subscriptions."
                    : "Thanks for training with PatternChess.",
                icon: .correct, actionTitle: "Done", action: { auth.finishDeletion() }
            )
            .pcScreen()
        }
        .onDisappear { store.clearMessage() }
    }

    private func username(_ p: ChessPlatform) -> String? {
        let name = p == .chesscom ? app.profile?.chesscomUsername : app.profile?.lichessUsername
        return name?.isEmpty == false ? name : nil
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
                        Icon(.supporter, size: 22)
                    }
                }
                if let email = auth.user?.email { Text(email).font(PCFont.small) }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(PC.ink)
        .pcCard()
    }

    @ViewBuilder private var supporter: some View {
        if app.isSupporter {
            HStack(spacing: 10) {
                Icon(.supporter, size: 34)
                Text("You're a supporter. Thank you.").font(PCFont.bodyStrong)
            }
            .foregroundStyle(PC.ink)
        } else {
            Button {
                router.paywall = .general
            } label: {
                HStack(spacing: 8) {
                    Icon(.supporter, size: 26)
                    Text("Become a supporter")
                }
            }
            .buttonStyle(.pcPrimary)
            .accessibilityIdentifier("become-supporter")
        }
        PCLinkRow(title: "Restore purchases", glyph: .retry, busy: store.restoring) { Task { await store.restore() } }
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
                    ThemeSwatch(theme: t, selected: Appearance.theme == t, locked: !open, earnAt: t.unlockRung) {
                        if open { Task { await setTheme(t) } } else { lockedTapped("The \(t.label) theme") }
                    }
                }
            }
            Text("Pieces").font(PCFont.label).foregroundStyle(PC.ink)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(PCPieceSet.allCases) { set in
                        let open = Appearance.unlocked(set, positions: positions, supporter: app.isSupporter, current: currentPieces)
                        PieceSetSwatch(set: set, selected: Appearance.pieceSet == set, locked: !open, earnAt: set.unlockRung) {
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
            if !app.isSupporter {
                Text("The number beside a lock is how many positions earn it. You've trained \(positions).")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)
                    .fixedSize(horizontal: false, vertical: true)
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
        router.paywall = .item(item)
    }

    private func section<Content: View>(_ title: String, card: Bool = true, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionLabel(text: title)
            if card {
                VStack(alignment: .leading, spacing: 14) { content() }
                    .pcCard()
            } else {
                content()
            }
        }
    }

    private func deleteAccount() async {
        deleteError = nil
        deleting = true
        defer { deleting = false }
        do {
            let result = try await auth.deleteAccount()
            appleStillActive = result.appleSubscriptionActive
            showDeleted = true
        } catch {
            deleteError = "We couldn't delete your account. \(PCErrorState.message(error))"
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
    var body: some View { Toggle(title, isOn: $isOn).toggleStyle(.pc) }
}

/// One linked (or missing) chess account.
private struct ChessAccountRow: View {
    var platform: ChessPlatform
    var username: String?
    var action: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(platform.logo)
                .renderingMode(platform.templateLogo ? .template : .original)
                .resizable()
                .scaledToFit()
                .frame(width: 26, height: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(platform.label).font(PCFont.label)
                Text(username ?? "Not connected").font(PCFont.body).lineLimit(1).minimumScaleFactor(0.8)
            }
            Spacer(minLength: 4)
            Button(username == nil ? "Add" : "Change", action: action)
                .buttonStyle(.pc(.secondary, fullWidth: false, compact: true))
                .accessibilityIdentifier("chess-account-\(platform.rawValue)")
        }
        .foregroundStyle(PC.ink)
    }
}

/// One theme, like the web's ThemePicker tile: on the theme's surface, a
/// 4x4 mini board in its squares beside strips of its page, accent and ink,
/// and the name in its own ink. Default is paper, or ink while
/// it is the one following a dark phone.
private struct ThemeSwatch: View {
    let theme: PCTheme
    let selected: Bool
    let locked: Bool
    /// Positions trained that unlock it.
    var earnAt: Int? = nil
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = theme == .default && scheme == .dark && Appearance.forcedScheme == nil ? PCTheme.inverse.palette : theme.palette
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
                    if locked { Glyph(.lock, size: 12) }
                    Text(locked ? earnAt.map { "\(theme.label) · \($0)" } ?? theme.label : theme.label)
                        .font(PCFont.mono(13, .semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .foregroundStyle(ink)
            }
            .padding(7)
            .background(Color(p.surface.ui))
            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 3 : PC.hairline))
            .overlay(alignment: .topTrailing) {
                if selected {
                    Glyph(.check, size: 14)
                        .foregroundStyle(PC.onAction)
                        .frame(width: 24, height: 24)
                        .background(PC.action)
                        .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.hairline))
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
    /// Positions trained that unlock it.
    var earnAt: Int? = nil
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 4) {
                HStack(spacing: 0) {
                    Image(set.imageName("wN")).resizable().scaledToFit()
                    Image(set.imageName("bK")).resizable().scaledToFit()
                }
                .padding(4)
                .frame(width: 96, height: 52)
                .background(PC.boardLight)
                .overlay(alignment: .topTrailing) {
                    if locked {
                        Glyph(.lock, size: 13).foregroundStyle(PC.inkFixed).padding(4)
                    }
                }
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 4 : PC.hairline))
                Text(locked ? earnAt.map { "\(set.label) · \($0)" } ?? set.label : set.label)
                    .font(PCFont.mono(12, .semibold)).foregroundStyle(PC.ink)
            }
        }
        .buttonStyle(PCRowButtonStyle())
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
                        router.paywall = .item("The \(level.label) plan")
                        return
                    }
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
                            .fill(selected ? PC.action : PC.surface)
                            .frame(width: 28, height: 28)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                            .overlay { if selected { Glyph(.check, size: 16).foregroundStyle(PC.onAction) } }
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
                    .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: selected ? 3 : PC.hairline))
                }
                .buttonStyle(PCRowButtonStyle())
                .accessibilityIdentifier("commitment-\(level.rawValue)")
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
    }
}

struct LicencesView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var showGPL = false
    private let entries: [(String, String)] = [
        ("Stockfish", "Stockfish 17 by the Stockfish developers, GNU General Public License v3, with its NNUE networks. Source: github.com/official-stockfish/Stockfish."),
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
                    VStack(alignment: .leading, spacing: 10) {
                        Text("PatternChess").font(PCFont.headingMD)
                        Text("Copyright 2026 EH Solutions LLC. This app is free software: you can share and change it under the GNU General Public License, version 3. It comes with no warranty.").font(PCFont.small)
                        Button("Read the licence") { showGPL = true }
                            .buttonStyle(.pcSecondary)
                            .accessibilityIdentifier("licence-text")
                        Button("Get the source code") {
                            if let url = URL(string: "https://github.com/eharris733/PatternChess") { openURL(url) }
                        }
                        .buttonStyle(.pcSecondary)
                    }
                    .foregroundStyle(PC.ink)
                    .pcCard()
                    ForEach(entries, id: \.0) { e in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(e.0).font(PCFont.headingMD)
                            Text(e.1).font(PCFont.small)
                        }
                        .foregroundStyle(PC.ink)
                        .pcCard()
                    }
                }
                .padding(16)
            }
        }
        .pcScreen()
        .sheet(isPresented: $showGPL) { LicenceTextView() }
    }
}

/// The full GPL (public/LICENSE.txt), its fixed-width lines joined to fit the screen.
struct LicenceTextView: View {
    @Environment(\.dismiss) private var dismiss
    private let paragraphs = Self.load()

    static func load() -> [String] {
        guard let url = Bundle.main.url(forResource: "LICENSE", withExtension: "txt"),
              let text = try? String(contentsOf: url, encoding: .utf8) else { return [] }
        return text.components(separatedBy: "\n\n")
            .map { $0.split(whereSeparator: \.isWhitespace).joined(separator: " ") }
            .filter { !$0.isEmpty }
    }

    var body: some View {
        VStack(spacing: 0) {
            PCTopBar(title: "GNU GPL, version 3", leading: .close) { dismiss() }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(paragraphs.enumerated()), id: \.offset) { _, text in
                        Text(text).font(PCFont.small).textSelection(.enabled)
                    }
                }
                .foregroundStyle(PC.ink)
                .padding(16)
            }
        }
        .pcScreen()
    }
}
