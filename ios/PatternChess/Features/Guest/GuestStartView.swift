import SwiftUI

/// Signed out, first screen (the web landing's "Train my blunders"): type a
/// chess.com or Lichess username, and you're drilling your own blunders as a
/// guest account within seconds. An account is asked for only after
/// `DailyLimit.guestFreePositions` positions (GuestSignupWall).
struct GuestStartView: View {
    @Environment(AuthStore.self) private var auth
    @Environment(AppRouter.self) private var router
    @State private var platform: ChessPlatform = .chesscom
    @State private var username = ""
    @State private var lookup: PlayerLookup?
    @State private var looking = false
    @State private var notFound = false
    /// The name exists on the other site ("Found on Lichess").
    @State private var otherSite: ChessPlatform?
    @State private var lookupTask: Task<Void, Never>?
    @State private var starting = false
    @State private var error: String?
    @State private var showSignIn = false
    @FocusState private var fieldFocused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                BrandLockup(size: 22).padding(.top, 20)

                VStack(alignment: .leading, spacing: 10) {
                    Text("Stop procrastinating your improvement")
                        .font(PCFont.headingXL)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Type your username. In a minute you're training the biggest blunders from your own games.")
                        .font(PCFont.body)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .foregroundStyle(PC.ink)

                HStack(spacing: 10) {
                    ForEach(ChessPlatform.allCases) { p in
                        Button {
                            platform = p
                            scheduleLookup()
                        } label: {
                            HStack(spacing: 6) {
                                Image(p.logo).renderingMode(p.templateLogo ? .template : .original).resizable().frame(width: 16, height: 16)
                                Text(p.label)
                            }
                        }
                        .buttonStyle(.pc(platform == p ? .ink : .secondary))
                        .accessibilityIdentifier("guest-platform-\(p.rawValue)")
                    }
                }

                HStack {
                    TextField("Your \(platform.label) username", text: $username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .textContentType(.username)
                        .submitLabel(.go)
                        .focused($fieldFocused)
                        .font(PCFont.mono(16))
                        .onChange(of: username) { _, _ in scheduleLookup() }
                        .onSubmit { Task { await start() } }
                        .accessibilityIdentifier("guest-username")
                    if !username.isEmpty {
                        Button { username = "" } label: { Image(systemName: "xmark.circle.fill") }
                            .foregroundStyle(PC.ink.opacity(0.5))
                            .accessibilityLabel("Clear")
                    }
                }
                .padding(12)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))

                lookupLine

                if let error {
                    Text(error)
                        .font(PCFont.small)
                        .foregroundStyle(PC.incorrect)
                        .accessibilityIdentifier("guest-error")
                }

                Button {
                    Task { await start() }
                } label: {
                    if starting { PCLoader(size: 18) } else { Text("Train my blunders") }
                }
                .buttonStyle(.pcPrimary)
                .disabled(!canStart)
                .accessibilityIdentifier("guest-start")

                Text("Free. No account needed to start.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)

                VStack(spacing: 12) {
                    Button("I have an account") { showSignIn = true }
                        .buttonStyle(.pcSecondary)
                        .accessibilityIdentifier("guest-have-account")
                    Button("Just play a bot") { router.browseBots = true }
                        .font(PCFont.mono(13, .medium))
                        .foregroundStyle(PC.accent)
                        .accessibilityIdentifier("guest-play-bot")
                }
                .padding(.top, 8)
            }
            .padding(20)
        }
        .scrollDismissesKeyboard(.interactively)
        .pcScreen()
        .sheet(isPresented: $showSignIn) {
            SignInSheet(reason: nil).environment(auth)
        }
    }

    private var canStart: Bool {
        !starting && (lookup.map { ($0.games ?? 1) > 0 } ?? false)
    }

    @ViewBuilder private var lookupLine: some View {
        if looking {
            HStack(spacing: 8) { PCLoader(size: 14); Text("Looking up \(username)…").font(PCFont.small) }
                .foregroundStyle(PC.ink)
        } else if let lookup {
            HStack(spacing: 8) {
                Image(systemName: "checkmark.circle.fill").foregroundStyle(PC.correct)
                Text(foundLine(lookup)).font(PCFont.small)
            }
            .foregroundStyle(PC.ink)
            .accessibilityIdentifier("guest-found")
        } else if notFound {
            VStack(alignment: .leading, spacing: 8) {
                Text("No \(platform.label) player called \(username).")
                    .font(PCFont.small)
                    .foregroundStyle(PC.incorrect)
                if let other = otherSite {
                    Button("Found on \(other.label). Use that") {
                        platform = other
                        scheduleLookup()
                    }
                    .buttonStyle(.pcSecondary)
                    .accessibilityIdentifier("guest-switch-site")
                }
            }
        }
    }

    private func foundLine(_ l: PlayerLookup) -> String {
        guard let games = l.games else { return l.username }
        if games == 0 { return "\(l.username) has no games on \(platform.label) yet." }
        return "\(l.username) · \(games) games"
    }

    private func scheduleLookup() {
        lookupTask?.cancel()
        lookup = nil
        notFound = false
        otherSite = nil
        error = nil
        let name = username, p = platform
        guard name.count >= 2 else { looking = false; return }
        looking = true
        lookupTask = Task {
            try? await Task.sleep(nanoseconds: 450_000_000)
            if Task.isCancelled { return }
            let found = await PlayerLookup.fetch(name, on: p)
            if Task.isCancelled { return }
            if found == nil {
                let other: ChessPlatform = p == .chesscom ? .lichess : .chesscom
                if await PlayerLookup.fetch(name, on: other) != nil, !Task.isCancelled { otherSite = other }
            }
            if Task.isCancelled { return }
            lookup = found
            notFound = found == nil
            looking = false
        }
    }

    private func start() async {
        guard canStart, let lookup else { return }
        fieldFocused = false
        starting = true
        error = nil
        // Set before the session flips the root: GuestTrainingRoot reads it.
        router.guestStart = .init(platform: platform, username: lookup.username, perfs: lookup.perfs, startedAt: Date())
        do {
            try await auth.startGuest()
            Analytics.capture("guest_started", ["platform": platform.rawValue])
        } catch AuthStore.GuestStartError.rateLimited {
            router.guestStart = nil
            error = "Too many tries from this network. Sign in instead, or try again in an hour."
        } catch AuthStore.GuestStartError.failed(let message) {
            router.guestStart = nil
            error = message
        } catch {
            router.guestStart = nil
            self.error = "Couldn't start. Try again."
        }
        starting = false
    }
}
