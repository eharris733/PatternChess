import SwiftUI

/// "Recommended for you" (Recommended.tsx): what to work on next, read off the
/// player's own games — the tactic that gets them most, the opening that cost
/// the most games, the endings that got away, then a lesson, a game to review
/// and the next opponent. Shown once the plan is done.
struct Recommended: View {
    let model: TodayModel
    var limit = 4
    @Environment(AppModel.self) private var app
    @Environment(AppRouter.self) private var router
    @State private var reviewing: String?

    private struct Item: Identifiable {
        var id: String
        var icon: PCIcon
        var title: String
        var why: String
        var go: () -> Void
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Recommended for you").font(PCFont.headingMD).accessibilityAddTraits(.isHeader)
            if let facts = model.facts {
                ForEach(items(facts).prefix(limit)) { item in
                    Button(action: item.go) {
                        HStack(spacing: 12) {
                            Icon(item.icon, size: 34)
                                .frame(width: 56, height: 56)
                                .overlay(Rectangle().strokeBorder(PC.ink, lineWidth: PC.border))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.title).font(PCFont.bodyStrong).lineLimit(1)
                                Text(item.why).font(PCFont.small).lineLimit(1)
                            }
                            Spacer(minLength: 0)
                            Glyph(.forward, size: 15)
                        }
                        .foregroundStyle(PC.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(.pcCard(padding: 8))
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityIdentifier("recommended-\(item.id)")
                }
            } else {
                ForEach(0..<limit, id: \.self) { _ in Skeleton(height: 76) }
            }
        }
        .foregroundStyle(PC.ink)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("recommended")
        .fullScreenCover(item: Binding(get: { reviewing.map(QuizTarget.init) }, set: { reviewing = $0?.id })) { t in
            GameQuizView(gameId: t.id)
                .environment(app)
                .environment(router)
        }
    }

    private var dayZero: Bool {
        guard let made = app.profile?.createdAt.flatMap(ISODate.parse) else { return false }
        return LocalDate.localDate(tz: app.tz, date: made) == app.plan.today
    }

    private func items(_ f: GameFacts) -> [Item] {
        var out: [Item] = []
        // Tagged blunders a motif needs before it's called a weakness.
        if let m = f.motifs.first(where: { $0.motif != .defensiveMistake }), m.count >= 3 {
            out.append(Item(id: "motif", icon: .train, title: m.motif.label, why: "\(m.count) in your games") {
                router.startDrill(.motif(m.motif.rawValue), app: app)
            })
        }
        if let o = f.openingToFix {
            out.append(Item(id: "opening", icon: .openings, title: o.family, why: "\(o.moves) to fix") {
                router.openOpenings(OpeningKey.make(o.family, o.side))
            })
        }
        if let e = f.ending {
            out.append(Item(id: "endgame", icon: .endgames, title: e.theme.label, why: "\(e.count) from your games") { router.openEndgames(theme: e.theme) })
        }
        if let pick = CoursePick.current(app, match: model.courseMatch), !(pick.followed && app.plan.showLesson) {
            let why = pick.place.map { PlanCopy.lessonMoves(found: $0.found, total: $0.total) }
                ?? (pick.followed ? "Day \(pick.day) is open" : "Course with \(pick.course.creator.name)")
            let item = Item(id: "course", icon: .lesson, title: pick.course.title, why: why) {
                router.openCourses(slug: pick.course.slug, day: pick.day)
            }
            if pick.place != nil { out.insert(item, at: 0) } else { out.append(item) }
        }
        if let r = model.reviewCandidate {
            out.append(Item(id: "review", icon: .review, title: "Review a game", why: "Your game vs \(r.opponent)") { reviewing = r.gameId })
        }
        // A game against a bot and a review on the first day bring players back:
        // before a first win the first challenger leads, and on the account's
        // first day the last game's review comes right after.
        let beaten = app.botsBeaten
        let villain = Pathways.nextOpponent(beaten: beaten, pathway: .lordOfTheBoard)
        let first = beaten.isEmpty ? villain : nil
        let play = Item(id: "play", icon: .play, title: first.map { "Play \($0.name)" } ?? "Play",
                        why: first != nil ? (app.gold.on ? "+100 gold for a first win" : "Your first challenger")
                            : villain.map { "Next: \($0.name)" } ?? "Play a bot at your level") {
            router.tab = .play
        }
        if first != nil { out.insert(play, at: 0) } else { out.append(play) }
        if dayZero, let at = out.firstIndex(where: { $0.id == "review" }) {
            var review = out.remove(at: at)
            review.title = "Review your last game"
            out.insert(review, at: first != nil ? 1 : 0)
        }
        return out
    }
}
