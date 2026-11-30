import ChessKitEngine
import Foundation

/// Maia on the phone: lc0 (bundled by chesskit-engine) with a Maia net
/// (Bots/Weights/maia-<net>.pb.gz from scripts/maia/download.sh), one node,
/// VerboseMoveStats and PolicyTemperature 1, so every legal move's policy
/// share comes back exactly as lc0 computes it (the web reproduces these
/// numbers through ONNX; tests/fixtures/maia-parity.json). Separate from
/// `StockfishEngine`, which keeps analysing in the background.
actor MaiaEngine {
    static let shared = MaiaEngine()

    enum MaiaError: Error { case notStarted, missingNet(Int), timedOut, noMoves }

    private var engine: Engine?
    private var listener: Task<Void, Never>?
    private var pending: CheckedContinuation<[String: Double], Error>?
    private var collected: [String: Double] = [:]
    private var loadedNet: Int?
    private var searchId = 0

    static func weightsURL(_ net: Int) -> URL? {
        Bundle.main.url(forResource: "maia-\(net).pb", withExtension: "gz")
    }

    func start() async throws {
        if engine != nil { return }
        let e = Engine(type: .lc0)
        engine = e
        await e.start(coreCount: 1, multipv: 1)
        let deadline = Date().addingTimeInterval(15)
        while !(await e.isRunning) {
            if Date() > deadline { throw MaiaError.notStarted }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        await e.send(command: .setoption(id: "VerboseMoveStats", value: "true"))
        await e.send(command: .setoption(id: "PolicyTemperature", value: "1.0"))
        if let stream = await e.responseStream {
            listener = Task { [weak self] in
                for await response in stream { await self?.handle(response) }
            }
        }
    }

    private func handle(_ response: EngineResponse) async {
        switch response {
        case .info(let info):
            if let line = info.string, let parsed = MaiaPolicy.parseVerbose(line) {
                collected[parsed.uci] = parsed.p
            }
        case .bestmove:
            // Lines arrive on separate tasks: let the last verbose lines land.
            try? await Task.sleep(nanoseconds: 40_000_000)
            let result = collected
            collected = [:]
            if result.isEmpty { pending?.resume(throwing: MaiaError.noMoves) } else { pending?.resume(returning: result) }
            pending = nil
        default:
            break
        }
    }

    /// Maia's odds for every legal move after `moves` (UCI) from the start position.
    func policy(net: Int, moves: [String], timeout: TimeInterval = 20) async throws -> [String: Double] {
        try await start()
        guard let engine else { throw MaiaError.notStarted }
        if loadedNet != net {
            guard let url = Self.weightsURL(net) else { throw MaiaError.missingNet(net) }
            await engine.send(command: .setoption(id: "WeightsFile", value: url.path()))
            loadedNet = net
        }
        searchId += 1
        let id = searchId
        collected = [:]
        return try await withCheckedThrowingContinuation { cont in
            pending = cont
            Task {
                await engine.send(command: .position(.startpos, moves: moves.isEmpty ? nil : moves))
                await engine.send(command: .go(nodes: 1))
            }
            Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
                await self?.timeOut(id)
            }
        }
    }

    private func timeOut(_ id: Int) {
        guard id == searchId, let p = pending else { return }
        pending = nil
        p.resume(throwing: MaiaError.timedOut)
    }

    /// The bot's move: odds → style → sample. `legal` describes each legal move.
    func chooseMove(bot: Bot, moves: [String], legal: [MaiaPolicy.LegalMove]) async throws -> String {
        let odds = try await policy(net: bot.net, moves: moves)
        let wild = bot.style.wildSharpness != nil && Double.random(in: 0..<1) < 0.5
        let dist = MaiaPolicy.styled(odds, moves: legal, style: bot.style, wild: wild)
        guard let pick = MaiaPolicy.sample(dist, rand: Double.random(in: 0..<1)) else { throw MaiaError.noMoves }
        return pick
    }
}
