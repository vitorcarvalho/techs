import BinCore
import CryptoKit
import Foundation
import P256K

struct EventSigner {
    let secretKey: Data
    let pubkey: String
    var persistent: Bool

    static func ephemeral() -> EventSigner {
        let key = try! P256K.Schnorr.PrivateKey()
        let secret = Data(key.dataRepresentation)
        let pubkey = key.publicKey.xonly.bytes.map { String(format: "%02x", $0) }.joined()
        return EventSigner(secretKey: secret, pubkey: pubkey, persistent: false)
    }

    func sign(_ template: EventTemplate) throws -> SignedEvent {
        let id = eventId(template, pubkey: pubkey)
        let key = try P256K.Schnorr.PrivateKey(dataRepresentation: secretKey)
        var message = id.hexBytes
        var auxRand = (0 ..< 32).map { _ in UInt8.random(in: .min ... .max) }
        let sig = try key.signature(message: &message, auxiliaryRand: &auxRand, strict: true)
        let sigHex = sig.dataRepresentation.map { String(format: "%02x", $0) }.joined()
        return SignedEvent(
            kind: template.kind,
            createdAt: template.createdAt,
            tags: template.tags,
            content: template.content,
            id: id,
            pubkey: pubkey,
            sig: sigHex
        )
    }

    func conversationKey(with pubkeyHex: String) throws -> Data {
        let xonly = Data(pubkeyHex.hexBytes)
        var compressed = Data([0x02])
        compressed.append(xonly)
        let theirs = try P256K.KeyAgreement.PublicKey(dataRepresentation: compressed, format: .compressed)
        let mine = try P256K.KeyAgreement.PrivateKey(dataRepresentation: secretKey)
        let shared = mine.sharedSecretFromKeyAgreement(with: theirs, format: .compressed)
        let sharedX = shared.withUnsafeBytes { Data($0.suffix(32)) }
        return Nip44.conversationKey(sharedX: sharedX)
    }
}

extension String {
    var hexBytes: [UInt8] {
        var bytes: [UInt8] = []
        var index = startIndex
        while index < endIndex {
            let next = self.index(index, offsetBy: 2, limitedBy: endIndex) ?? endIndex
            bytes.append(UInt8(self[index ..< next], radix: 16) ?? 0)
            index = next
        }
        return bytes
    }
}
