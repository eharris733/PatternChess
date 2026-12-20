import Foundation

/// The Lord of the Board's rewards (src/lib/rewards.ts, the `story` entries,
/// in story order), titled like `rewardTitle`. Earned only by beating the
/// challenger (Apollyon also by his deal); Supporter perks never grant them.
struct StoryReward: Identifiable, Equatable {
    enum Kind: Equatable {
        case pieceSet
        case board
        case flair
        /// An avatar part (outfit, back, accessory): listed, put on from the web's avatar builder.
        case avatar(part: String)
    }

    /// The web's reward id (its seen-set key).
    let id: String
    let kind: Kind
    /// The web's item id (`piece_set` / `flair` value, or the avatar option).
    let item: String
    let title: String
    let botId: String

    /// The profile field "Use it now" writes, if any.
    var profileField: ProfileField? {
        switch kind {
        case .pieceSet: .pieceSet
        case .board: .boardSkin
        case .flair: .flair
        case .avatar: nil
        }
    }

    var icon: PCIcon {
        switch kind {
        case .pieceSet: .pieces
        case .board: .theme
        case .flair: .medal
        case .avatar: .account
        }
    }

    /// The same reward in `Rewards.all`, for its picture.
    var rewardItem: RewardItem? { Rewards.all.first { $0.id == id }?.item }

    static let all: [StoryReward] = [
        .init(id: "story-radomir-rough-wooden", kind: .pieceSet, item: "rough-wooden", title: "Rough Wooden pieces", botId: "radomir"),
        .init(id: "story-radomir-board", kind: .board, item: "rough-wooden", title: "Rough Wooden board", botId: "radomir"),
        .init(id: "story-loche-adept", kind: .flair, item: "adept", title: "The Adept title", botId: "loche"),
        .init(id: "story-ida-class-clown", kind: .flair, item: "class-clown", title: "The Class Clown title", botId: "ida-valaris"),
        .init(id: "story-graegan-hunter", kind: .flair, item: "hunter", title: "The Hunter title", botId: "graegan"),
        .init(id: "story-graegan-cloak", kind: .avatar(part: "outfit"), item: "hunter-cloak", title: "Olweni Hunter Cloak skin for your avatar", botId: "graegan"),
        .init(id: "story-aeryn-rebel", kind: .flair, item: "rebel", title: "The Rebel title", botId: "aeryn"),
        .init(id: "story-aeryn-chivalric", kind: .pieceSet, item: "chivalric", title: "Chivalric pieces", botId: "aeryn"),
        .init(id: "story-aeryn-board", kind: .board, item: "chivalric", title: "Chivalric board", botId: "aeryn"),
        .init(id: "story-brun-liberator", kind: .flair, item: "liberator", title: "The Liberator title", botId: "lord-brun"),
        .init(id: "story-brun-dallenhorn", kind: .pieceSet, item: "dallenhorn", title: "Dallenhorn pieces", botId: "lord-brun"),
        .init(id: "story-brun-board", kind: .board, item: "dallenhorn", title: "Dallenhorn board", botId: "lord-brun"),
        .init(id: "story-malluk-ascendant", kind: .flair, item: "ascendant", title: "The Ascendant title", botId: "malluk"),
        .init(id: "story-malluk-robe", kind: .avatar(part: "outfit"), item: "angelic-robe", title: "Angelic skin for your avatar", botId: "malluk"),
        .init(id: "story-malluk-wings", kind: .avatar(part: "back"), item: "angel-wings", title: "Angel wings for your avatar", botId: "malluk"),
        .init(id: "story-imogen-ascendant-set", kind: .pieceSet, item: "ascendant", title: "Ascendant pieces", botId: "imogen"),
        .init(id: "story-imogen-board", kind: .board, item: "ascendant", title: "Ascendant board", botId: "imogen"),
        .init(id: "story-imatra-avenger", kind: .flair, item: "avenger", title: "The Avenger title", botId: "lady-imatra"),
        .init(id: "story-imatra-oathkeeper", kind: .avatar(part: "outfit"), item: "oathkeeper-armor", title: "Oathkeeper skin for your avatar", botId: "lady-imatra"),
        .init(id: "story-imatra-chaos", kind: .pieceSet, item: "chaos", title: "Planes of Chaos pieces", botId: "lady-imatra"),
        .init(id: "story-imatra-board", kind: .board, item: "chaos", title: "Planes of Chaos board", botId: "lady-imatra"),
        .init(id: "story-apollyon-lord", kind: .flair, item: "lord-of-the-board", title: "The Lord of the Board title", botId: "apollyon"),
        .init(id: "story-apollyon-crown", kind: .avatar(part: "accessory"), item: "dispossessed-crown", title: "Dispossessed Crown for your avatar", botId: "apollyon"),
        .init(id: "story-apollyon-robe", kind: .avatar(part: "outfit"), item: "fallen-robe", title: "Fallen Angel skin for your avatar", botId: "apollyon"),
        .init(id: "story-apollyon-wings", kind: .avatar(part: "back"), item: "fallen-wings", title: "Fallen wings for your avatar", botId: "apollyon"),
    ]

    /// `storyRewardsFor`: what one challenger gives.
    static func forBot(_ id: String) -> [StoryReward] { all.filter { $0.botId == id } }
}
