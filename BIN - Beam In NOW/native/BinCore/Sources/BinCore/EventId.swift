#if canImport(CryptoKit)
import CryptoKit
import Foundation

/// NIP-01 event id: SHA-256 of the serialised event, matching JSON.stringify in the website.
public func eventId(_ template: EventTemplate, pubkey: String) -> String {
    let payload: [Any] = [0, pubkey, template.createdAt, template.kind, template.tags, template.content]
    let data = try! JSONSerialization.data(withJSONObject: payload, options: [.withoutEscapingSlashes])
    return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}
#endif
