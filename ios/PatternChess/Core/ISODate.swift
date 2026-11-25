import Foundation

/// ISO-8601 UTC timestamps with milliseconds, the server's wire format
/// ("2026-11-25T15:15:10.546Z"). Ports `Date#toISOString()` / `new Date(iso)`.
enum ISODate {
    private static let utc = TimeZone(identifier: "UTC")!

    private static let gregorianUTC: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = utc
        return c
    }()

    /// Parses the seconds part (no fraction); the fraction is added by hand so
    /// milliseconds survive exactly.
    private static let wholeSeconds: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        f.timeZone = utc
        return f
    }()

    /// `Date#toISOString()`: "YYYY-MM-DDTHH:MM:SS.mmmZ" in UTC.
    static func format(_ date: Date) -> String {
        let totalMs = Int64((date.timeIntervalSince1970 * 1000).rounded())
        let secs = floorDiv(totalMs, 1000)
        let ms = Int(totalMs - secs * 1000)
        let c = gregorianUTC.dateComponents(
            [.year, .month, .day, .hour, .minute, .second],
            from: Date(timeIntervalSince1970: TimeInterval(secs))
        )
        return String(
            format: "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
            c.year ?? 0, c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0, c.second ?? 0, ms
        )
    }

    /// `new Date(iso)` for the server's timestamps: with or without a fraction,
    /// `Z` or a numeric offset. Nil for anything unparseable.
    static func parse(_ string: String) -> Date? {
        var text = string.trimmingCharacters(in: .whitespaces)
        // D1 rows written by SQLite's datetime() use a space separator.
        if text.count > 10, text[text.index(text.startIndex, offsetBy: 10)] == " " {
            text.replaceSubrange(text.index(text.startIndex, offsetBy: 10)...text.index(text.startIndex, offsetBy: 10), with: "T")
        }
        var fractionMs = 0.0
        if let t = text.firstIndex(of: "T"), let dot = text[t...].firstIndex(of: ".") {
            var end = text.index(after: dot)
            while end < text.endIndex, text[end].isNumber { end = text.index(after: end) }
            let digits = String(text[text.index(after: dot)..<end])
            if !digits.isEmpty, let value = Double("0." + digits) {
                fractionMs = (value * 1000).rounded()
            }
            text.removeSubrange(dot..<end)
        }
        // No zone designator (SQLite's datetime() output) = UTC.
        if let t = text.firstIndex(of: "T"), !text[t...].contains(where: { $0 == "Z" || $0 == "z" || $0 == "+" || $0 == "-" }) {
            text += "Z"
        }
        guard let base = wholeSeconds.date(from: text) else { return nil }
        let baseMs = (base.timeIntervalSince1970 * 1000).rounded()
        return Date(timeIntervalSince1970: (baseMs + fractionMs) / 1000)
    }

    /// Current time as the wire string.
    static func now() -> String { format(Date()) }

    private static func floorDiv(_ a: Int64, _ b: Int64) -> Int64 {
        let q = a / b
        return (a % b != 0 && (a < 0) != (b < 0)) ? q - 1 : q
    }
}

/// `YYYY-MM-DD` local-date helpers. Ports `detectTimezone` / `localDate` /
/// `addDays` / `daysBetween` from src/services/streakService.ts.
enum LocalDate {
    /// `detectTimezone()`: the device's IANA zone.
    static func detectTimezone() -> String {
        TimeZone.current.identifier
    }

    /// `localDate(tz, date)`: the calendar date of `date` in `tz` (unknown zone → UTC).
    static func localDate(tz: String, date: Date = Date()) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: tz) ?? TimeZone(identifier: "UTC")!
        let c = cal.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// `addDays(yyyymmdd, days)`; returns the input unchanged when it isn't a date.
    static func addDays(_ yyyymmdd: String, _ days: Int) -> String {
        guard let n = dayNumber(yyyymmdd) else { return yyyymmdd }
        return string(fromDayNumber: n + days)
    }

    /// `daysBetween(a, b)`: whole days from `a` to `b`; negative when b is earlier, 0 if either is invalid.
    static func daysBetween(_ a: String, _ b: String) -> Int {
        guard let x = dayNumber(a), let y = dayNumber(b) else { return 0 }
        return y - x
    }

    /// Days since 1970-01-01 for a `YYYY-MM-DD` string (month/day overflow normalizes like `Date.UTC`).
    static func dayNumber(_ yyyymmdd: String) -> Int? {
        let parts = yyyymmdd.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3, let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]) else { return nil }
        // Normalize the month first, then let the day offset roll naturally.
        let m0 = m - 1
        let yearAdj = y + Int((Double(m0) / 12).rounded(.down))
        let month = ((m0 % 12) + 12) % 12 + 1
        return daysFromCivil(yearAdj, month, 1) + (d - 1)
    }

    static func string(fromDayNumber n: Int) -> String {
        let (y, m, d) = civilFromDays(n)
        return String(format: "%04d-%02d-%02d", y, m, d)
    }

    // Howard Hinnant's civil-date algorithms (proleptic Gregorian).
    private static func daysFromCivil(_ year: Int, _ m: Int, _ d: Int) -> Int {
        let y = m <= 2 ? year - 1 : year
        let era = (y >= 0 ? y : y - 399) / 400
        let yoe = y - era * 400
        let mp = (m + 9) % 12
        let doy = (153 * mp + 2) / 5 + d - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097 + doe - 719_468
    }

    private static func civilFromDays(_ days: Int) -> (Int, Int, Int) {
        let z = days + 719_468
        let era = (z >= 0 ? z : z - 146_096) / 146_097
        let doe = z - era * 146_097
        let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365
        let y = yoe + era * 400
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        let mp = (5 * doy + 2) / 153
        let d = doy - (153 * mp + 2) / 5 + 1
        let m = mp < 10 ? mp + 3 : mp - 9
        return (m <= 2 ? y + 1 : y, m, d)
    }
}
