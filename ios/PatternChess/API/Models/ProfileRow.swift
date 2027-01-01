import Foundation

/// Pixel-avatar parts (`profiles.avatar` JSON; src/lib/avatar.ts `AvatarParts`).
/// NULL in the profile means "the default one", generated from the user id
/// (`Avatar.resolve`). `back` (wings) came later: stored avatars without it
/// read as "none", and a save always writes it, so it is never dropped.
struct AvatarParts: Codable, Hashable, Sendable {
    var background: String
    var skin: String
    var hair: String
    var hairColor: String
    var eyes: String
    var mouth: String
    var outfit: String
    var outfitColor: String
    var accessory: String
    var back: String
    /// The knight's own parts; nil = none.
    var facialHair: String?
    var cheeks: String?

    init(background: String, skin: String, hair: String, hairColor: String, eyes: String, mouth: String,
         outfit: String, outfitColor: String, accessory: String, back: String = "none") {
        self.background = background
        self.skin = skin
        self.hair = hair
        self.hairColor = hairColor
        self.eyes = eyes
        self.mouth = mouth
        self.outfit = outfit
        self.outfitColor = outfitColor
        self.accessory = accessory
        self.back = back
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        background = try c.decode(String.self, forKey: .background)
        skin = try c.decode(String.self, forKey: .skin)
        hair = try c.decode(String.self, forKey: .hair)
        hairColor = try c.decode(String.self, forKey: .hairColor)
        eyes = try c.decode(String.self, forKey: .eyes)
        mouth = try c.decode(String.self, forKey: .mouth)
        outfit = try c.decode(String.self, forKey: .outfit)
        outfitColor = try c.decode(String.self, forKey: .outfitColor)
        accessory = try c.decode(String.self, forKey: .accessory)
        back = try c.decodeIfPresent(String.self, forKey: .back) ?? "none"
        facialHair = try c.decodeIfPresent(String.self, forKey: .facialHair)
        cheeks = try c.decodeIfPresent(String.self, forKey: .cheeks)
    }

    enum CodingKeys: String, CodingKey {
        case background, skin, hair, hairColor, eyes, mouth, outfit, outfitColor, accessory, back, facialHair, cheeks
    }
}

/// The caller's `profiles` row (`SELECT *`), returned by profile.get,
/// profile.getOrCreate and profile.update. Columns: d1/migrations/0001_app.sql
/// plus 0004 (events_state), 0005 (avatar, piece_set, theme,
/// path_rewards_claimed) and 0007 (events_country).
struct ProfileRow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var displayName: String?
    var avatarUrl: String?
    var createdAt: String?
    // chess accounts + sync
    var lichessUsername: String?
    var chesscomUsername: String?
    var lastSyncedLichessAt: String?
    var lastSyncedChesscomAt: String?
    var preferredRatedOnly: Bool?
    /// Subset of bullet | blitz | rapid | classical.
    @Lenient var preferredTimeControls: [String]?
    // streak
    var currentStreakDays: Int?
    var longestStreakDays: Int?
    var lastDrillLocalDate: String?
    /// IANA zone the streak/day math runs in; nil until the first streak write.
    var timezone: String?
    var streakFreezes: Int?
    var streakFreezesUsed: Int?
    // daily plan (src/lib/dailyGoal.ts)
    /// casual | regular | serious | obsessed | custom
    var commitmentLevel: String?
    var dailyPositionsGoal: Int?
    var dailyGamesGoal: Int?
    /// The player's own goals and order (0028); nil = the default plan.
    @Lenient var dailyPlan: PlanPrefs?
    // training prefs
    var showEngineEvals: Bool?
    var revealBeforeSolve: Bool?
    /// Openings left out of the plan (0026; nil on older servers = none).
    @Lenient var openingFocus: OpeningFocus?
    var autoplayRefutation: Bool?
    var showAnswerOnMiss: Bool?
    var soundsEnabled: Bool?
    var usedTrainingFilter: Bool?
    // look (cosmetics)
    /// Legacy 5-value board theme; `theme` is the current pick.
    var boardTheme: String?
    var theme: String?
    var pieceSet: String?
    /// Board skin over any theme (0032, src/lib/boardSkins.ts); nil = the theme's own board.
    var boardSkin: String?
    @Lenient var avatar: AvatarParts?
    var flair: String?
    @Lenient var pathRewardsClaimed: [Int]?
    // community
    /// NM, CM…: read from Lichess or Chess.com by the server (0028).
    var chessTitle: String?
    var leaderboardOptOut: Bool?
    var followedInstagram: Bool?
    var followedTiktok: Bool?
    var followedYoutube: Bool?
    var sharesCount: Int?
    var referralCode: String?
    var referredBy: String?
    var referralsCount: Int?
    var signupSource: String?
    var anonId: String?
    // openings / learn
    var openingReviewsOpened: Int?
    @Lenient var learnChaptersDone: [String]?
    // email
    var emailOptIn: Bool?
    var contactEmail: String?
    var contactEmailVerifiedAt: String?
    /// daily | few_days | off
    var emailReminders: String?
    /// weekly | monthly | off
    var emailReports: String?
    var emailHour: Int?
    var emailUnsubscribedAt: String?
    // asks (src/lib/asks.ts)
    var appOpens: Int?
    var emailPromptedAt: String?
    var emailPromptCount: Int?
    var coursePromptedAt: String?
    var coursePromptCount: Int?
    var supporterPromptedAt: String?
    var supporterPromptCount: Int?
    // OTB events
    var eventsState: String?
    var eventsCountry: String?
    // onboarding (src/lib/onboardingQuestions.ts): kept whole, so a save never drops a field
    @Lenient var onboardingAnswers: [String: JSONValue]?

    enum CodingKeys: String, CodingKey {
        case id
        case displayName = "display_name"
        case avatarUrl = "avatar_url"
        case createdAt = "created_at"
        case lichessUsername = "lichess_username"
        case chesscomUsername = "chesscom_username"
        case lastSyncedLichessAt = "last_synced_lichess_at"
        case lastSyncedChesscomAt = "last_synced_chesscom_at"
        case preferredRatedOnly = "preferred_rated_only"
        case preferredTimeControls = "preferred_time_controls"
        case currentStreakDays = "current_streak_days"
        case longestStreakDays = "longest_streak_days"
        case lastDrillLocalDate = "last_drill_local_date"
        case timezone
        case streakFreezes = "streak_freezes"
        case streakFreezesUsed = "streak_freezes_used"
        case commitmentLevel = "commitment_level"
        case dailyPositionsGoal = "daily_positions_goal"
        case dailyGamesGoal = "daily_games_goal"
        case dailyPlan = "daily_plan"
        case showEngineEvals = "show_engine_evals"
        case revealBeforeSolve = "reveal_before_solve"
        case openingFocus = "opening_focus"
        case autoplayRefutation = "autoplay_refutation"
        case showAnswerOnMiss = "show_answer_on_miss"
        case soundsEnabled = "sounds_enabled"
        case usedTrainingFilter = "used_training_filter"
        case boardTheme = "board_theme"
        case theme
        case pieceSet = "piece_set"
        case boardSkin = "board_skin"
        case chessTitle = "chess_title"
        case avatar, flair
        case pathRewardsClaimed = "path_rewards_claimed"
        case leaderboardOptOut = "leaderboard_opt_out"
        case followedInstagram = "followed_instagram"
        case followedTiktok = "followed_tiktok"
        case followedYoutube = "followed_youtube"
        case sharesCount = "shares_count"
        case referralCode = "referral_code"
        case referredBy = "referred_by"
        case referralsCount = "referrals_count"
        case signupSource = "signup_source"
        case anonId = "anon_id"
        case openingReviewsOpened = "opening_reviews_opened"
        case learnChaptersDone = "learn_chapters_done"
        case emailOptIn = "email_opt_in"
        case contactEmail = "contact_email"
        case contactEmailVerifiedAt = "contact_email_verified_at"
        case emailReminders = "email_reminders"
        case emailReports = "email_reports"
        case emailHour = "email_hour"
        case emailUnsubscribedAt = "email_unsubscribed_at"
        case appOpens = "app_opens"
        case emailPromptedAt = "email_prompted_at"
        case emailPromptCount = "email_prompt_count"
        case coursePromptedAt = "course_prompted_at"
        case coursePromptCount = "course_prompt_count"
        case supporterPromptedAt = "supporter_prompted_at"
        case supporterPromptCount = "supporter_prompt_count"
        case eventsState = "events_state"
        case eventsCountry = "events_country"
        case onboardingAnswers = "onboarding_answers"
    }

    /// The profile's zone for "today" (web: `profile?.timezone ?? detectTimezone()`).
    var tz: String { timezone ?? LocalDate.detectTimezone() }

    /// Stored daily goals with the web's fallbacks (`dailyGoalsFromJson`,
    /// src/lib/dailyGoal.ts): stored numbers win; the default plan is Regular 10+1.
    var positionsPerDay: Int { dailyPositionsGoal ?? 10 }
    var gamesPerDay: Int { dailyGamesGoal ?? 1 }
}

/// Columns a client may write through `profile.update` (PROFILE_WRITABLE in
/// functions/_shared/rpc/profile.ts). Anything else is a 400
/// `column_not_writable`; a bad value is a 400 `bad_profile_value`.
enum ProfileField: String, CaseIterable, Sendable {
    case displayName = "display_name"
    case avatarUrl = "avatar_url"
    case lichessUsername = "lichess_username"
    case chesscomUsername = "chesscom_username"
    case preferredRatedOnly = "preferred_rated_only"
    /// Array of bullet | blitz | rapid | classical.
    case preferredTimeControls = "preferred_time_controls"
    /// One of the five legacy themes only.
    case boardTheme = "board_theme"
    case theme
    case pieceSet = "piece_set"
    /// `PCBoardSkin` id or null.
    case boardSkin = "board_skin"
    /// `AvatarParts` (pass `.of(parts)`) or null.
    case avatar
    case showEngineEvals = "show_engine_evals"
    case revealBeforeSolve = "reveal_before_solve"
    /// `OpeningFocus` object.
    case openingFocus = "opening_focus"
    case autoplayRefutation = "autoplay_refutation"
    case showAnswerOnMiss = "show_answer_on_miss"
    case soundsEnabled = "sounds_enabled"
    case leaderboardOptOut = "leaderboard_opt_out"
    case usedTrainingFilter = "used_training_filter"
    case followedInstagram = "followed_instagram"
    case followedTiktok = "followed_tiktok"
    case followedYoutube = "followed_youtube"
    case flair
    case lastSyncedLichessAt = "last_synced_lichess_at"
    case lastSyncedChesscomAt = "last_synced_chesscom_at"
    case currentStreakDays = "current_streak_days"
    case longestStreakDays = "longest_streak_days"
    case lastDrillLocalDate = "last_drill_local_date"
    case timezone
    case streakFreezes = "streak_freezes"
    /// casual | regular | serious | obsessed | custom. Obsessed needs perks (403 `supporter_plan`).
    case commitmentLevel = "commitment_level"
    /// The player's own goals and order (`PlanPrefs`, pass `.of(prefs)`) or null for the suggested plan.
    case dailyPlan = "daily_plan"
    /// 1...100; above 20 needs perks (403 `supporter_plan`).
    case dailyPositionsGoal = "daily_positions_goal"
    /// 0...10
    case dailyGamesGoal = "daily_games_goal"
    case emailOptIn = "email_opt_in"
    case emailHour = "email_hour"
    case emailPromptedAt = "email_prompted_at"
    case emailReminders = "email_reminders"
    case emailReports = "email_reports"
    /// Setting a new address mails a confirm link; 409 `email_in_use` when another account owns it.
    case contactEmail = "contact_email"
    case eventsState = "events_state"
    case eventsCountry = "events_country"
    /// Email language: en | es | pt, or null for English.
    case locale
    /// Onboarding answers object (src/lib/onboardingQuestions.ts).
    case onboardingAnswers = "onboarding_answers"
}

extension ProfileRow {
    /// The row with a `profile.update` patch applied locally, for the columns
    /// the app shows right away (daily plan, training prefs, look, email,
    /// community, avatar). Other columns are left to the server's returned row.
    func applying(_ patch: [ProfileField: RPCValue?]) -> ProfileRow {
        var row = self
        for (field, value) in patch {
            var string: String?, int: Int?, bool: Bool?, strings: [String]?
            switch value {
            case .string(let s)?: string = s
            case .int(let n)?: int = n
            case .bool(let b)?: bool = b
            case .array(let items)?: strings = items.compactMap { item -> String? in
                if case .string(let s)? = item { return s }
                return nil
            }
            default: break
            }
            switch field {
            case .commitmentLevel: row.commitmentLevel = string
            case .dailyPositionsGoal: row.dailyPositionsGoal = int
            case .dailyGamesGoal: row.dailyGamesGoal = int
            case .dailyPlan:
                if case .encodable(let e)? = value, let data = try? JSONEncoder().encode(e) {
                    row.dailyPlan = try? JSONDecoder().decode(PlanPrefs.self, from: data)
                } else {
                    row.dailyPlan = nil
                }
            case .showEngineEvals: row.showEngineEvals = bool
            case .revealBeforeSolve: row.revealBeforeSolve = bool
            case .openingFocus: row.openingFocus = OpeningFocus(rpc: value)
            case .autoplayRefutation: row.autoplayRefutation = bool
            case .showAnswerOnMiss: row.showAnswerOnMiss = bool
            case .soundsEnabled: row.soundsEnabled = bool
            case .preferredRatedOnly: row.preferredRatedOnly = bool
            case .preferredTimeControls: row.preferredTimeControls = strings ?? []
            case .leaderboardOptOut: row.leaderboardOptOut = bool
            case .followedInstagram: row.followedInstagram = bool
            case .followedTiktok: row.followedTiktok = bool
            case .followedYoutube: row.followedYoutube = bool
            case .flair: row.flair = string
            case .theme: row.theme = string
            case .pieceSet: row.pieceSet = string
            case .boardSkin: row.boardSkin = string
            case .emailOptIn: row.emailOptIn = bool
            case .emailHour: row.emailHour = int
            case .eventsCountry: row.eventsCountry = string
            case .eventsState: row.eventsState = string
            case .onboardingAnswers:
                if let value, let data = try? JSONEncoder().encode(value) {
                    row.onboardingAnswers = try? JSONDecoder().decode([String: JSONValue].self, from: data)
                } else {
                    row.onboardingAnswers = nil
                }
            case .avatar:
                // `.of(parts)` round-trips through JSON; nil = back to the default.
                if case .encodable(let e)? = value, let data = try? JSONEncoder().encode(e) {
                    row.avatar = try? JSONDecoder().decode(AvatarParts.self, from: data)
                } else {
                    row.avatar = nil
                }
            default: break
            }
        }
        return row
    }
}

/// Orders profile reads against local writes, so a read already in flight when
/// the player changed a setting can never put the old value back. Ports
/// src/auth/profileFreshness.ts (the Casual → Regular bug, 2026-11-29: picking
/// Casual and pressing "Start today's plan" raced the onboarding refresh, whose
/// stale row put Regular back).
struct ProfileFreshness {
    private var writes = 0
    private var pending = 0

    /// Token to hand back to `canApply` when the read returns.
    func beginRead() -> Int { writes }

    /// A read applies only if no write started since it began and none is pending.
    func canApply(_ token: Int) -> Bool { token == writes && pending == 0 }

    mutating func beginWrite() {
        writes += 1
        pending += 1
    }

    mutating func endWrite() { pending = max(0, pending - 1) }
}
