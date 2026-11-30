import Foundation

/// Pixel-avatar parts (`profiles.avatar` JSON; src/lib/avatar.ts `AvatarParts`).
/// NULL in the profile means "the default one", generated from the user id.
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
    // training prefs
    var showEngineEvals: Bool?
    var revealBeforeSolve: Bool?
    var autoplayRefutation: Bool?
    var showAnswerOnMiss: Bool?
    var soundsEnabled: Bool?
    var usedTrainingFilter: Bool?
    // look (cosmetics)
    /// Legacy 5-value board theme; `theme` is the current pick.
    var boardTheme: String?
    var theme: String?
    var pieceSet: String?
    @Lenient var avatar: AvatarParts?
    var flair: String?
    @Lenient var pathRewardsClaimed: [Int]?
    // community
    var leaderboardOptOut: Bool?
    var followedInstagram: Bool?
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
        case showEngineEvals = "show_engine_evals"
        case revealBeforeSolve = "reveal_before_solve"
        case autoplayRefutation = "autoplay_refutation"
        case showAnswerOnMiss = "show_answer_on_miss"
        case soundsEnabled = "sounds_enabled"
        case usedTrainingFilter = "used_training_filter"
        case boardTheme = "board_theme"
        case theme
        case pieceSet = "piece_set"
        case avatar, flair
        case pathRewardsClaimed = "path_rewards_claimed"
        case leaderboardOptOut = "leaderboard_opt_out"
        case followedInstagram = "followed_instagram"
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
    /// `AvatarParts` (pass `.of(parts)`) or null.
    case avatar
    case showEngineEvals = "show_engine_evals"
    case revealBeforeSolve = "reveal_before_solve"
    case autoplayRefutation = "autoplay_refutation"
    case showAnswerOnMiss = "show_answer_on_miss"
    case soundsEnabled = "sounds_enabled"
    case leaderboardOptOut = "leaderboard_opt_out"
    case usedTrainingFilter = "used_training_filter"
    case followedInstagram = "followed_instagram"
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
}

extension ProfileRow {
    /// The row with a `profile.update` patch applied locally, for the columns
    /// the app shows right away (daily plan, training prefs). Other columns are
    /// left to the server's returned row.
    func applying(_ patch: [ProfileField: RPCValue?]) -> ProfileRow {
        var row = self
        for (field, value) in patch {
            var string: String?, int: Int?, bool: Bool?
            switch value {
            case .string(let s)?: string = s
            case .int(let n)?: int = n
            case .bool(let b)?: bool = b
            default: break
            }
            switch field {
            case .commitmentLevel: row.commitmentLevel = string
            case .dailyPositionsGoal: row.dailyPositionsGoal = int
            case .dailyGamesGoal: row.dailyGamesGoal = int
            case .showEngineEvals: row.showEngineEvals = bool
            case .revealBeforeSolve: row.revealBeforeSolve = bool
            case .autoplayRefutation: row.autoplayRefutation = bool
            case .showAnswerOnMiss: row.showAnswerOnMiss = bool
            case .soundsEnabled: row.soundsEnabled = bool
            case .preferredRatedOnly: row.preferredRatedOnly = bool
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
