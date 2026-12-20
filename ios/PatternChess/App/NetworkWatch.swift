import Foundation
import Network

/// The web's `online` event.
enum NetworkWatch {
    /// Returns once a missing connection comes back (or the task is cancelled).
    /// With a connection all along it keeps waiting.
    static func backOnline() async {
        let monitor = NWPathMonitor()
        let paths = AsyncStream<Bool> { c in
            monitor.pathUpdateHandler = { c.yield($0.status == .satisfied) }
            c.onTermination = { _ in monitor.cancel() }
            monitor.start(queue: DispatchQueue(label: "pc.network"))
        }
        var wasOffline = false
        for await online in paths {
            if online, wasOffline { return }
            if !online { wasOffline = true }
        }
    }
}
