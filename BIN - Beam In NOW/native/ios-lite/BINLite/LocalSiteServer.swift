import Foundation
import Network

/// Serves the bundled website from 127.0.0.1 so WKWebView sees a secure
/// context (localhost). Camera, microphone and GPS then work like a real site.
final class LocalSiteServer {
    private var listener: NWListener?
    private(set) var port: UInt16 = 0
    private let root: URL

    init(root: URL) {
        self.root = root
    }

    var origin: URL { URL(string: "http://127.0.0.1:\(port)/")! }

    func start() throws {
        let listener = try NWListener(using: .tcp, on: .any)
        self.listener = listener
        let ready = DispatchSemaphore(value: 0)
        var readyError: Error?
        listener.stateUpdateHandler = { state in
            switch state {
            case .ready:
                if let p = listener.port { self.port = p.rawValue }
                ready.signal()
            case .failed(let error):
                readyError = error
                ready.signal()
            default:
                break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            self?.handle(connection)
        }
        listener.start(queue: .global(qos: .userInitiated))
        _ = ready.wait(timeout: .now() + 2)
        if let readyError { throw readyError }
        if port == 0 { throw CocoaError(.fileNoSuchFile) }
    }

    func stop() {
        listener?.cancel()
        listener = nil
    }

    private func handle(_ connection: NWConnection) {
        connection.start(queue: .global(qos: .utility))
        receive(on: connection, buffer: Data())
    }

    private func receive(on connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, isComplete, error in
            var buf = buffer
            if let data { buf.append(data) }
            if let range = buf.range(of: Data("\r\n\r\n".utf8)) {
                let head = String(data: buf.subdata(in: buf.startIndex ..< range.lowerBound), encoding: .utf8) ?? ""
                self.respond(to: head, on: connection)
                return
            }
            if isComplete || error != nil {
                connection.cancel()
                return
            }
            self.receive(on: connection, buffer: buf)
        }
    }

    private func respond(to head: String, on connection: NWConnection) {
        let line = head.split(separator: "\r\n").first.map(String.init) ?? ""
        let parts = line.split(separator: " ")
        var path = parts.count > 1 ? String(parts[1]) : "/"
        if let q = path.firstIndex(of: "?") { path = String(path[..<q]) }
        if path.hasSuffix("/") { path += "index.html" }
        path = path.removingPercentEncoding ?? path
        let relative = path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let file = root.appendingPathComponent(relative)
        let resolved = file.standardizedFileURL
        guard resolved.path.hasPrefix(root.standardizedFileURL.path), FileManager.default.fileExists(atPath: resolved.path) else {
            send(status: 404, type: "text/plain", body: Data("Not found".utf8), on: connection)
            return
        }
        guard let body = try? Data(contentsOf: resolved) else {
            send(status: 500, type: "text/plain", body: Data("Read error".utf8), on: connection)
            return
        }
        send(status: 200, type: mime(resolved.pathExtension), body: body, on: connection)
    }

    private func send(status: Int, type: String, body: Data, on connection: NWConnection) {
        var head = "HTTP/1.1 \(status) \(status == 200 ? "OK" : "ERR")\r\n"
        head += "Content-Type: \(type)\r\n"
        head += "Content-Length: \(body.count)\r\n"
        head += "Cache-Control: no-cache\r\n"
        head += "Connection: close\r\n\r\n"
        var payload = Data(head.utf8)
        payload.append(body)
        connection.send(content: payload, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }

    private func mime(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "webmanifest": return "application/manifest+json"
        case "txt": return "text/plain; charset=utf-8"
        case "xml": return "application/xml"
        default: return "application/octet-stream"
        }
    }
}
