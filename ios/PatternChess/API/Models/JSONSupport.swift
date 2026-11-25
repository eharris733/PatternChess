import Foundation

// Shared decoding helpers for the RPC row models.
//
// Rows come back through `decodeRow` (functions/_shared/schema.ts): snake_case
// keys, INTEGER 0/1 turned into real booleans, JSON TEXT columns parsed. When a
// JSON column holds malformed text, decodeRow leaves the raw string in place,
// so every JSON column is wrapped in `Lenient` and decodes to nil instead of
// failing the whole response.

/// Any JSON value. Used for payloads whose shape varies (`clock_per_ply`,
/// unknown drill data) and as a fallback when a typed model is too strict.
enum JSONValue: Codable, Hashable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }

    var stringValue: String? { if case .string(let v) = self { return v }; return nil }
    var doubleValue: Double? { if case .number(let v) = self { return v }; return nil }
    var intValue: Int? { doubleValue.map { Int($0) } }
    var boolValue: Bool? { if case .bool(let v) = self { return v }; return nil }
    var arrayValue: [JSONValue]? { if case .array(let v) = self { return v }; return nil }
    var objectValue: [String: JSONValue]? { if case .object(let v) = self { return v }; return nil }
    var isNull: Bool { self == .null }
    subscript(key: String) -> JSONValue? { objectValue?[key] }
}

/// A value that decodes to nil (instead of throwing) when the key is missing,
/// null, or holds something of the wrong shape. Used for every JSON column.
@propertyWrapper
struct Lenient<T: Codable>: Codable {
    var wrappedValue: T?

    init(wrappedValue: T?) { self.wrappedValue = wrappedValue }

    init(from decoder: Decoder) throws {
        wrappedValue = try? T(from: decoder)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        if let v = wrappedValue { try c.encode(v) } else { try c.encodeNil() }
    }
}

extension Lenient: Equatable where T: Equatable {}
extension Lenient: Hashable where T: Hashable {}
extension Lenient: Sendable where T: Sendable {}

extension KeyedDecodingContainer {
    /// Missing keys decode as `Lenient(nil)` rather than throwing keyNotFound.
    func decode<T>(_ type: Lenient<T>.Type, forKey key: Key) throws -> Lenient<T> {
        (try? decodeIfPresent(type, forKey: key)) ?? Lenient(wrappedValue: nil)
    }
}

/// Day-boundary helper the API layer needs that Core's `LocalDate` doesn't
/// have. Timestamps and local dates themselves go through Core's `ISODate` /
/// `LocalDate` (ios/PatternChess/Core/ISODate.swift).
enum APIDayClock {
    /// The next local midnight in `tz` (unknown zone → UTC): when free daily
    /// limits reset (`nextLocalMidnight` in src/lib/dailyLimit.ts).
    static func nextMidnight(after date: Date = Date(), tz: String) -> Date {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: tz) ?? TimeZone(identifier: "UTC")!
        let start = cal.startOfDay(for: date)
        return cal.date(byAdding: .day, value: 1, to: start) ?? date.addingTimeInterval(86_400)
    }
}
