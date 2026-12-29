import BinCore
import Foundation

final class NostrClient: @unchecked Sendable {
    let relays: [String]
    let signer: EventSigner
    var onRelayStatus: ((Int, Int) -> Void)?

    private var tasks: [String: URLSessionWebSocketTask] = [:]
    private var session: URLSession
    private var handlers: [(SignedEvent) -> Void] = []
    private var subscriptions: [[Any]] = []
    private var seen = Set<String>()
    private var connected = Set<String>()
    private var convKeys: [String: Data] = [:]
    private var closed = false
    private let lock = NSLock()

    init(relays: [String], signer: EventSigner) {
        self.relays = relays
        self.signer = signer
        session = URLSession(configuration: .default)
        relays.forEach(connect)
        reportStatus()
    }

    var pubkey: String { signer.pubkey }

    func subscribe(filters: [[String: Any]], handler: @escaping (SignedEvent) -> Void) {
        let sub = "bin-\(UUID().uuidString.prefix(8))"
        let msg: [Any] = ["REQ", sub] + filters
        lock.withLock {
            handlers.append(handler)
            subscriptions.append(msg)
        }
        sendJSON(msg)
    }

    func publish(_ template: EventTemplate) async throws -> SignedEvent {
        let event = try signer.sign(template)
        sendJSON(["EVENT", eventDict(event)])
        return event
    }

    func sendSignal(to pubkey: String, _ message: SignalMessage) async throws {
        let key = try conversationKey(pubkey)
        let content = try Nip44.encrypt(message.jsonString(), conversationKey: key)
        _ = try await publish(EventTemplate(
            kind: BinProtocol.kindSignal,
            createdAt: Int(Date().timeIntervalSince1970),
            tags: [["p", pubkey]],
            content: content
        ))
    }

    func onSignal(_ handler: @escaping (String, SignalMessage) -> Void) {
        let since = Int(Date().timeIntervalSince1970) - 10
        subscribe(filters: [["kinds": [BinProtocol.kindSignal], "#p": [signer.pubkey], "since": since]]) { [weak self] event in
            guard let self else { return }
            if Int(Date().timeIntervalSince1970) - event.createdAt > 60 { return }
            guard let key = try? self.conversationKey(event.pubkey),
                  let plain = try? Nip44.decrypt(event.content, conversationKey: key),
                  let message = parseSignal(plain)
            else { return }
            handler(event.pubkey, message)
        }
    }

    func close() {
        let open = lock.withLock { () -> [URLSessionWebSocketTask] in
            closed = true
            defer { tasks.removeAll() }
            return Array(tasks.values)
        }
        open.forEach { $0.cancel(with: .goingAway, reason: nil) }
    }

    private func conversationKey(_ pubkey: String) throws -> Data {
        if let existing = lock.withLock({ convKeys[pubkey] }) { return existing }
        let key = try signer.conversationKey(with: pubkey)
        lock.withLock { convKeys[pubkey] = key }
        return key
    }

    /// Open (or reopen) one relay and replay every subscription on it. A failed socket task cannot be resumed.
    private func connect(_ urlString: String) {
        guard let url = URL(string: urlString) else { return }
        let task = session.webSocketTask(with: url)
        let subs = lock.withLock { () -> [[Any]]? in
            if closed { return nil }
            tasks[urlString] = task
            return subscriptions
        }
        guard let subs else { return }
        task.resume()
        for sub in subs { send(sub, on: task) }
        listen(task, url: urlString)
    }

    private func listen(_ task: URLSessionWebSocketTask, url: String) {
        task.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let message):
                self.lock.withLock { _ = self.connected.insert(url) }
                self.reportStatus()
                if case .string(let text) = message { self.handle(text) }
                self.listen(task, url: url)
            case .failure:
                self.lock.withLock { _ = self.connected.remove(url) }
                self.reportStatus()
                DispatchQueue.global().asyncAfter(deadline: .now() + 3) { [weak self] in
                    guard let self, self.lock.withLock({ self.tasks[url] === task }) else { return }
                    self.connect(url)
                }
            }
        }
    }

    private func handle(_ text: String) {
        guard let data = text.data(using: .utf8),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [Any],
              arr.first as? String == "EVENT",
              arr.count >= 3,
              let obj = arr[2] as? [String: Any]
        else { return }
        guard let event = parseEvent(obj), markSeen(event.id) else { return }
        let current = lock.withLock { handlers }
        current.forEach { $0(event) }
    }

    private func markSeen(_ id: String) -> Bool {
        lock.withLock {
            if seen.contains(id) { return false }
            seen.insert(id)
            if seen.count > 5000, let first = seen.first { seen.remove(first) }
            return true
        }
    }

    private func sendJSON(_ value: Any) {
        let open = lock.withLock { Array(tasks.values) }
        for task in open { send(value, on: task) }
    }

    private func send(_ value: Any, on task: URLSessionWebSocketTask) {
        guard JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value, options: [.withoutEscapingSlashes]),
              let text = String(data: data, encoding: .utf8)
        else { return }
        task.send(.string(text)) { _ in }
    }

    private func reportStatus() {
        let up = lock.withLock { connected.count }
        onRelayStatus?(up, relays.count)
    }
}

func parseEvent(_ obj: [String: Any]) -> SignedEvent? {
    guard let id = obj["id"] as? String,
          let pubkey = obj["pubkey"] as? String,
          let created = obj["created_at"] as? Int,
          let kind = obj["kind"] as? Int,
          let sig = obj["sig"] as? String,
          let content = obj["content"] as? String,
          let tags = obj["tags"] as? [[String]]
    else { return nil }
    return SignedEvent(kind: kind, createdAt: created, tags: tags, content: content, id: id, pubkey: pubkey, sig: sig)
}

func eventDict(_ event: SignedEvent) -> [String: Any] {
    [
        "id": event.id,
        "pubkey": event.pubkey,
        "created_at": event.createdAt,
        "kind": event.kind,
        "tags": event.tags,
        "content": event.content,
        "sig": event.sig,
    ]
}
