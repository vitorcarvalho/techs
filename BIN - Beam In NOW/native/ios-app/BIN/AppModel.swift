import Combine
import BinCore
import Foundation
import UIKit

@MainActor
final class AppModel: ObservableObject {
    @Published var streams: [StreamInfo] = []
    @Published var relayUp = 0
    @Published var relayTotal = 0
    @Published var filter = ""
    @Published var error: String?

    let config = AppConfig.default
    private var nostr: NostrClient?
    private var known: [String: StreamInfo] = [:]
    private var timer: Timer?

    func start() {
        guard nostr == nil else { return }
        let identity = EventSigner.ephemeral()
        let client = NostrClient(relays: config.relays, signer: identity)
        nostr = client
        relayTotal = config.relays.count
        client.onRelayStatus = { [weak self] up, total in
            Task { @MainActor in
                self?.relayUp = up
                self?.relayTotal = total
            }
        }
        let since = Int(Date().timeIntervalSince1970) - 6 * 3600
        client.subscribe(filters: [[
            "kinds": [BinProtocol.kindLive],
            "#t": [BinProtocol.appTag],
            "since": since,
        ]]) { [weak self] event in
            Task { @MainActor in self?.ingest(event) }
        }
        timer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.publishList() }
        }
        UIApplication.shared.isIdleTimerDisabled = true
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        nostr?.close()
        nostr = nil
        UIApplication.shared.isIdleTimerDisabled = false
    }

    var visible: [StreamInfo] {
        var q = filter.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if q.hasPrefix("#") { q.removeFirst() }
        return streams
            .filter { isLive($0) }
            .filter { info in
                q.isEmpty || info.tags.contains { $0.contains(q) } || info.title.lowercased().contains(q)
            }
            .sorted { lhs, rhs in
                if lhs.viewers != rhs.viewers { return lhs.viewers > rhs.viewers }
                return lhs.startedAt > rhs.startedAt
            }
    }

    var watchClient: NostrClient? { nostr }

    private func ingest(_ event: SignedEvent) {
        guard let info = parseAnnouncement(event) else { return }
        if mergeAnnouncement(&known, info) { publishList() }
    }

    private func publishList() {
        streams = Array(known.values)
    }
}
