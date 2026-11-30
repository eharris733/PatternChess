import SwiftUI

/// New players (no games yet): our existing onboarding — connect a chess
/// account, import + analyze, then the first position. No dream-rating
/// promises. Mirrors src/components/OnboardingFlow.tsx.
struct OnboardingFlow: View {
    @Environment(AppModel.self) private var app
    var onFinish: () -> Void = {}

    var body: some View {
        NavigationStack {
            if app.hasLinkedAccount {
                ImportView(onFinish: onFinish)
            } else {
                ConnectView()
            }
        }
    }
}

enum ChessPlatform: String, CaseIterable, Identifiable {
    case chesscom, lichess
    var id: String { rawValue }
    var label: String { self == .chesscom ? "Chess.com" : "Lichess" }
    var logo: String { self == .chesscom ? "logo-chesscom" : "logo-lichess" }
    var templateLogo: Bool { self == .lichess }
}

/// Public profile lookup (Chessigma's "What's your username?" card with the
/// ratings per time control).
struct PlayerLookup: Equatable {
    var username: String
    var avatar: URL?
    var ratings: [(label: String, rating: Int)]
    var games: Int?
    /// Every category's rating with its game count (FeedbackDefaults.rating(fromPerfs:)).
    var perfs: [FeedbackDefaults.RatedPerf] = []

    static func == (a: PlayerLookup, b: PlayerLookup) -> Bool { a.username == b.username && a.games == b.games }

    static func fetch(_ username: String, on platform: ChessPlatform) async -> PlayerLookup? {
        let name = username.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty, name.range(of: #"^[A-Za-z0-9_-]{2,30}$"#, options: .regularExpression) != nil else { return nil }
        switch platform {
        case .chesscom:
            struct Player: Decodable { let username: String?; let avatar: String? }
            struct Stat: Decodable { struct Last: Decodable { let rating: Int? }; struct Rec: Decodable { let win: Int?; let loss: Int?; let draw: Int? }; let last: Last?; let record: Rec? }
            struct Stats: Decodable { let chess_rapid: Stat?; let chess_blitz: Stat?; let chess_bullet: Stat?; let chess_daily: Stat? }
            guard let p: Player = await getJSON("https://api.chess.com/pub/player/\(name.lowercased())") else { return nil }
            let s: Stats? = await getJSON("https://api.chess.com/pub/player/\(name.lowercased())/stats")
            var ratings: [(String, Int)] = []
            var perfs: [FeedbackDefaults.RatedPerf] = []
            var games = 0
            for (label, stat) in [("Rapid", s?.chess_rapid), ("Blitz", s?.chess_blitz), ("Bullet", s?.chess_bullet), ("Daily", s?.chess_daily)] {
                let played = (stat?.record?.win ?? 0) + (stat?.record?.loss ?? 0) + (stat?.record?.draw ?? 0)
                if let r = stat?.last?.rating {
                    ratings.append((label, r))
                    perfs.append(.init(rating: r, games: played))
                }
                games += played
            }
            return PlayerLookup(username: p.username ?? name, avatar: p.avatar.flatMap(URL.init(string:)), ratings: Array(ratings.prefix(3)), games: games, perfs: perfs)
        case .lichess:
            struct Perf: Decodable { let rating: Int?; let games: Int? }
            struct User: Decodable { let username: String?; let perfs: [String: Perf]?; let count: Count?; struct Count: Decodable { let all: Int? } }
            guard let u: User = await getJSON("https://lichess.org/api/user/\(name)") else { return nil }
            let keys = ["rapid", "blitz", "bullet", "classical"]
            let ratings = keys.compactMap { key -> (String, Int)? in
                guard let p = u.perfs?[key], let r = p.rating, (p.games ?? 0) > 0 else { return nil }
                return (key.capitalized, r)
            }
            let perfs = keys.compactMap { key -> FeedbackDefaults.RatedPerf? in
                guard let p = u.perfs?[key], let r = p.rating, let g = p.games, g > 0 else { return nil }
                return .init(rating: r, games: g)
            }
            return PlayerLookup(username: u.username ?? name, avatar: nil, ratings: Array(ratings.prefix(3)), games: u.count?.all, perfs: perfs)
        }
    }

    private static func getJSON<T: Decodable>(_ url: String) async -> T? {
        guard let u = URL(string: url) else { return nil }
        var req = URLRequest(url: u)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue("PatternChess-iOS/0.1 (+https://patternchess.com)", forHTTPHeaderField: "User-Agent")
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              (resp as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }
}

/// Step 1: pick the platform, type the username, see it's you, save.
struct ConnectView: View {
    @Environment(AppModel.self) private var app
    @Environment(AuthStore.self) private var auth
    @State private var platform: ChessPlatform = .chesscom
    @State private var username = ""
    @State private var lookup: PlayerLookup?
    @State private var looking = false
    @State private var notFound = false
    @State private var ratedOnly = true
    @State private var saving = false
    @State private var error: String?
    @State private var lookupTask: Task<Void, Never>?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                BrandLockup(size: 20).padding(.top, 12)
                Text("Connect your chess account")
                    .font(PCFont.headingXL)
                    .foregroundStyle(PC.ink)
                Text("Connect your chess account. We'll find the blunders in your games and build your daily plan from them.")
                    .font(PCFont.body)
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
                        .accessibilityIdentifier("platform-\(p.rawValue)")
                    }
                }

                HStack {
                    TextField("Your \(platform.label) username", text: $username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(PCFont.mono(16))
                        .onChange(of: username) { _, _ in scheduleLookup() }
                        .accessibilityIdentifier("username-field")
                    if !username.isEmpty {
                        Button { username = "" } label: { Image(systemName: "xmark.circle.fill") }
                            .foregroundStyle(PC.ink.opacity(0.5))
                    }
                }
                .padding(12)
                .background(PC.surface)
                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))

                lookupCard

                Toggle(isOn: $ratedOnly) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Rated games only").font(PCFont.headingMD)
                        Text("Casual games are noise for training. You can change this any time.").font(PCFont.small)
                    }
                }
                .tint(PC.accent)
                .foregroundStyle(PC.ink)

                Text("We'll import your recent games now. New games get added automatically every time you come back.")
                    .font(PCFont.small)
                    .foregroundStyle(PC.ink)

                if let error { Text(error).font(PCFont.small).foregroundStyle(PC.incorrect) }

                Button {
                    Task { await save() }
                } label: {
                    if saving { PCLoader(size: 18) } else { Text("Build my plan") }
                }
                .buttonStyle(.pcPrimary)
                .disabled(lookup == nil || saving)
                .accessibilityIdentifier("build-plan")

                Button("Sign out") { Task { await auth.signOut() } }
                    .font(PCFont.mono(12))
                    .foregroundStyle(PC.ink)
                    .frame(maxWidth: .infinity)
            }
            .padding(20)
        }
        .pcScreen()
        .onAppear {
            ratedOnly = app.profile?.preferredRatedOnly ?? true
        }
    }

    @ViewBuilder private var lookupCard: some View {
        if looking {
            HStack { PCLoader(size: 16); Text("Looking up \(username)…").font(PCFont.small) }
                .pcCard(shadow: false)
        } else if let lookup {
            HStack(spacing: 12) {
                AsyncImage(url: lookup.avatar) { img in img.resizable().scaledToFill() } placeholder: {
                    AccountGlyph(name: lookup.username, size: 44)
                }
                .frame(width: 44, height: 44)
                .clipped()
                VStack(alignment: .leading, spacing: 6) {
                    Text(lookup.username).font(PCFont.headingMD)
                    if let g = lookup.games { Text("\(g) games").font(PCFont.mono(12)) }
                    HStack(spacing: 8) {
                        ForEach(lookup.ratings, id: \.label) { r in
                            VStack(spacing: 1) {
                                Text("\(r.rating)").font(PCFont.mono(14, .semibold))
                                Text(r.label).font(PCFont.mono(10))
                            }
                            .padding(.horizontal, 8).padding(.vertical, 4)
                            .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: 1))
                        }
                    }
                }
                Spacer()
                Image(systemName: "checkmark.circle.fill").foregroundStyle(PC.correct)
            }
            .foregroundStyle(PC.ink)
            .pcCard()
            .accessibilityIdentifier("lookup-found")
        } else if notFound {
            Text("No \(platform.label) player called \(username).").font(PCFont.small).foregroundStyle(PC.incorrect)
        }
    }

    private func scheduleLookup() {
        lookupTask?.cancel()
        lookup = nil
        notFound = false
        let name = username, p = platform
        guard name.count >= 2 else { looking = false; return }
        looking = true
        lookupTask = Task {
            try? await Task.sleep(nanoseconds: 450_000_000)
            if Task.isCancelled { return }
            let found = await PlayerLookup.fetch(name, on: p)
            if Task.isCancelled { return }
            lookup = found
            notFound = found == nil
            looking = false
        }
    }

    private func save() async {
        guard let lookup else { return }
        saving = true
        defer { saving = false }
        error = nil
        let field: ProfileField = platform == .chesscom ? .chesscomUsername : .lichessUsername
        var patch: [ProfileField: RPCValue?] = [field: .string(lookup.username), .preferredRatedOnly: .bool(ratedOnly)]
        // Drill feedback defaults by rating, once per account (FeedbackDefaults).
        let appliedKey = app.profile.map { FeedbackDefaults.appliedKey($0.id) }
        let rating = FeedbackDefaults.rating(fromPerfs: lookup.perfs)
        if let appliedKey, let rating, !UserDefaults.standard.bool(forKey: appliedKey) {
            patch.merge(FeedbackDefaults.forRating(rating).patch) { _, new in new }
        }
        do {
            let updated = try await API.updateProfile(patch)
            if let appliedKey, rating != nil { UserDefaults.standard.set(true, forKey: appliedKey) }
            if let updated { app.apply(profile: updated) } else { await app.refresh() }
        } catch {
            self.error = "We couldn't save your account. Please try again."
        }
    }
}
