import Foundation

/// Where OTB events are listed for: a country, plus a state in the US
/// (src/lib/eventRegions.ts + src/lib/usStates.ts). Saved in
/// `profiles.events_country` / `events_state`; until the player saves one,
/// the region is a guess from `events.locate`, else the timezone, and a guess
/// is never written back (src/hooks/useEventsRegion.ts).
struct EventsRegion: Hashable, Sendable {
    /// An events country code, or any ISO country (no listings) for a guess.
    var country: String
    /// US state code when `country` is US.
    var state: String?
}

enum EventRegions {
    struct Country: Hashable, Sendable {
        var code: String
        var name: String
        var tz: String?
    }

    static let us = "US"

    /// `EVENT_COUNTRIES`.
    static let countries: [Country] = [
        Country(code: "US", name: "United States", tz: nil),
        Country(code: "CA", name: "Canada", tz: "America/Toronto"),
        Country(code: "GB-ENG", name: "England", tz: "Europe/London"),
        Country(code: "GB-SCT", name: "Scotland", tz: nil),
        Country(code: "GB-WLS", name: "Wales", tz: nil),
        Country(code: "IE", name: "Ireland", tz: "Europe/Dublin"),
        Country(code: "AU", name: "Australia", tz: "Australia/Sydney"),
        Country(code: "NZ", name: "New Zealand", tz: "Pacific/Auckland"),
        Country(code: "IN", name: "India", tz: "Asia/Kolkata"),
        Country(code: "ZA", name: "South Africa", tz: "Africa/Johannesburg"),
        Country(code: "DE", name: "Germany", tz: "Europe/Berlin"),
        Country(code: "FR", name: "France", tz: "Europe/Paris"),
        Country(code: "ES", name: "Spain", tz: "Europe/Madrid"),
        Country(code: "NL", name: "Netherlands", tz: "Europe/Amsterdam"),
    ]

    /// `US_STATES`.
    static let states: [(code: String, name: String)] = [
        ("AL", "Alabama"), ("AK", "Alaska"), ("AZ", "Arizona"), ("AR", "Arkansas"), ("CA", "California"),
        ("CO", "Colorado"), ("CT", "Connecticut"), ("DE", "Delaware"), ("DC", "District of Columbia"), ("FL", "Florida"),
        ("GA", "Georgia"), ("HI", "Hawaii"), ("ID", "Idaho"), ("IL", "Illinois"), ("IN", "Indiana"),
        ("IA", "Iowa"), ("KS", "Kansas"), ("KY", "Kentucky"), ("LA", "Louisiana"), ("ME", "Maine"),
        ("MD", "Maryland"), ("MA", "Massachusetts"), ("MI", "Michigan"), ("MN", "Minnesota"), ("MS", "Mississippi"),
        ("MO", "Missouri"), ("MT", "Montana"), ("NE", "Nebraska"), ("NV", "Nevada"), ("NH", "New Hampshire"),
        ("NJ", "New Jersey"), ("NM", "New Mexico"), ("NY", "New York"), ("NC", "North Carolina"), ("ND", "North Dakota"),
        ("OH", "Ohio"), ("OK", "Oklahoma"), ("OR", "Oregon"), ("PA", "Pennsylvania"), ("RI", "Rhode Island"),
        ("SC", "South Carolina"), ("SD", "South Dakota"), ("TN", "Tennessee"), ("TX", "Texas"), ("UT", "Utah"),
        ("VT", "Vermont"), ("VA", "Virginia"), ("WA", "Washington"), ("WV", "West Virginia"), ("WI", "Wisconsin"),
        ("WY", "Wyoming"),
    ]

    static func isCountryCode(_ code: String?) -> Bool { code.map { c in countries.contains { $0.code == c } } ?? false }
    static func isStateCode(_ code: String?) -> Bool { code.map { c in states.contains { $0.code == c } } ?? false }
    static func stateName(_ code: String) -> String { states.first { $0.code == code }?.name ?? code }

    /// `savedRegion`: rows from before countries existed have only a US state.
    static func savedRegion(country: String?, state: String?) -> EventsRegion? {
        let st = isStateCode(state) ? state : nil
        if let country, isCountryCode(country) {
            return EventsRegion(country: country, state: country == us ? st : nil)
        }
        return st.map { EventsRegion(country: us, state: $0) }
    }

    /// Zones that belong to one state only (`ZONE_STATE`).
    private static let zoneState: [String: String] = [
        "America/Phoenix": "AZ", "US/Arizona": "AZ", "Pacific/Honolulu": "HI", "US/Hawaii": "HI",
        "America/Anchorage": "AK", "America/Juneau": "AK", "America/Sitka": "AK", "America/Nome": "AK",
        "America/Yakutat": "AK", "America/Metlakatla": "AK", "America/Adak": "AK", "US/Alaska": "AK",
        "America/Boise": "ID", "America/Detroit": "MI", "America/Menominee": "MI", "US/Michigan": "MI",
        "America/Indianapolis": "IN", "America/Fort_Wayne": "IN", "US/East-Indiana": "IN", "America/Louisville": "KY",
        "America/New_York": "NY", "US/Eastern": "NY", "America/Chicago": "IL", "US/Central": "IL",
        "America/Denver": "CO", "US/Mountain": "CO", "America/Los_Angeles": "CA", "US/Pacific": "CA",
    ]

    /// `guessStateFromTimezone`.
    static func guessState(timezone tz: String?) -> String? {
        guard let tz else { return nil }
        if tz.hasPrefix("America/Indiana/") { return "IN" }
        if tz.hasPrefix("America/Kentucky/") { return "KY" }
        if tz.hasPrefix("America/North_Dakota/") { return "ND" }
        return zoneState[tz]
    }

    /// `eventCountryFromTimezone`: a covered country from an IANA zone (non-US).
    static func countryFromTimezone(_ tz: String?) -> String? {
        guard let tz else { return nil }
        return countries.first { $0.tz == tz }?.code
    }

    /// The region to list for when nothing is saved: Cloudflare's guess, else the timezone.
    static func guess(locatedCountry: String?, locatedRegion: String?, timezone tz: String?) -> EventsRegion? {
        if let c = locatedCountry {
            let st = c == us ? (isStateCode(locatedRegion) ? locatedRegion : guessState(timezone: tz)) : nil
            return EventsRegion(country: c, state: st)
        }
        if let st = guessState(timezone: tz) { return EventsRegion(country: us, state: st) }
        return countryFromTimezone(tz).map { EventsRegion(country: $0, state: nil) }
    }

    /// `regionName`: "Massachusetts", "Canada", or a plain country name ("Brazil").
    static func name(_ r: EventsRegion) -> String {
        if r.country == us, let st = r.state, isStateCode(st) { return stateName(st) }
        if let known = countries.first(where: { $0.code == r.country }) { return known.name }
        return Locale(identifier: "en_US").localizedString(forRegionCode: r.country) ?? r.country
    }

    static func countryName(_ code: String) -> String {
        countries.first { $0.code == code }?.name ?? Locale(identifier: "en_US").localizedString(forRegionCode: code) ?? code
    }
}
