import Foundation
import PostHog

/// Product analytics (PostHog, the web's project 779455): the only door, like
/// src/lib/analytics.ts. Event names and props match the web exactly, so one
/// funnel splits by `platform` ("ios" here, a super property on every event).
///
/// - Off unless a project token is configured: Release builds carry it
///   (project.yml `PC_POSTHOG_KEY`), Debug builds don't (set the launch
///   environment `PC_POSTHOG_KEY` to test), and UI tests never send.
/// - `identify` only for real accounts (better-auth user id + provider), never
///   guests; `reset()` on sign-out and when a guest session starts.
/// - No session replay, no usernames, emails or names in props.
enum Analytics {
    private static var enabled = false

    static func setup() {
        let env = ProcessInfo.processInfo.environment
        guard env["PC_UI_TEST"] != "1" else { return }
        let key = env["PC_POSTHOG_KEY"] ?? plist("PCPostHogKey")
        guard let key, !key.isEmpty else { return }
        let host = env["PC_POSTHOG_HOST"] ?? plist("PCPostHogHost") ?? "https://us.i.posthog.com"
        let config = PostHogConfig(projectToken: key, host: host)
        config.captureApplicationLifecycleEvents = true
        config.captureScreenViews = false
        config.personProfiles = .identifiedOnly
        config.sessionReplay = false
        PostHogSDK.shared.setup(config)
        PostHogSDK.shared.register(["platform": "ios"])
        enabled = true
    }

    static func capture(_ event: String, _ props: [String: Any] = [:]) {
        guard enabled else { return }
        PostHogSDK.shared.capture(event, properties: props)
    }

    /// A real account (never a guest): the web's `identifyUser`.
    static func identify(userId: String, provider: String?, createdAt: Date?) {
        guard enabled else { return }
        var props: [String: Any] = [:]
        if let provider { props["auth_provider"] = provider }
        if let createdAt { props["created_at"] = ISODate.format(createdAt) }
        PostHogSDK.shared.identify(userId, userProperties: props)
    }

    static func reset() {
        guard enabled else { return }
        PostHogSDK.shared.reset()
        PostHogSDK.shared.register(["platform": "ios"])
    }

    private static func plist(_ key: String) -> String? {
        guard let v = Bundle.main.object(forInfoDictionaryKey: key) as? String,
              !v.isEmpty, !v.hasPrefix("$(") else { return nil }
        return v
    }
}
