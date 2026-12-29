#if canImport(CryptoKit)
import CryptoKit
import XCTest
@testable import BinCore

final class Nip44VectorsTests: XCTestCase {
    private var v2: [String: Any] {
        get throws {
            let url = URL(fileURLWithPath: #filePath)
                .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
                .appendingPathComponent("test-vectors/nip44.vectors.json")
            let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as! [String: Any]
            return root["v2"] as! [String: Any]
        }
    }

    private func group(_ validity: String, _ name: String) throws -> [Any] {
        try (v2[validity] as! [String: Any])[name] as! [Any]
    }

    private func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }
    private func bytes(_ s: String) -> Data { Data(s.hexBytes) }

    func testPaddedLengths() throws {
        for case let pair as [Int] in try group("valid", "calc_padded_len") {
            XCTAssertEqual(Nip44.paddedLength(pair[0]), pair[1], "len \(pair[0])")
        }
    }

    func testEncryptDecrypt() throws {
        for case let c as [String: String] in try group("valid", "encrypt_decrypt") {
            let conv = bytes(c["conversation_key"]!)
            let payload = try Nip44.encrypt(c["plaintext"]!, conversationKey: conv, nonce: bytes(c["nonce"]!))
            XCTAssertEqual(payload, c["payload"])
            XCTAssertEqual(try Nip44.decrypt(payload, conversationKey: conv), c["plaintext"])
        }
    }

    func testLongMessages() throws {
        for case let c as [String: Any] in try group("valid", "encrypt_decrypt_long_msg") {
            let plain = String(repeating: c["pattern"] as! String, count: c["repeat"] as! Int)
            XCTAssertEqual(hex(Data(SHA256.hash(data: Data(plain.utf8)))), c["plaintext_sha256"] as? String)
            let payload = try Nip44.encrypt(plain, conversationKey: bytes(c["conversation_key"] as! String), nonce: bytes(c["nonce"] as! String))
            XCTAssertEqual(hex(Data(SHA256.hash(data: Data(payload.utf8)))), c["payload_sha256"] as? String)
        }
    }

    func testInvalidDecrypts() throws {
        for case let c as [String: String] in try group("invalid", "decrypt") {
            XCTAssertThrowsError(try Nip44.decrypt(c["payload"]!, conversationKey: bytes(c["conversation_key"]!)), c["note"]!)
        }
    }

    func testEventIdMatchesJsonStringify() {
        let template = EventTemplate(
            kind: 30311,
            createdAt: 1_700_000_000,
            tags: [["d", "0123abcd"], ["alt", "Watch at https://bin.pt/watch.html#x"], ["t", "café"]],
            content: "line\n\"quote\" \\ tab\t ctrl\u{01} /slash/ AgAB+/="
        )
        XCTAssertEqual(eventId(template, pubkey: String(repeating: "a", count: 64)), "4dba91504d47347458cd4cd3b27dda51dc8d4d07b57e2cd278d35a44d7259bc9")
    }
}

private extension String {
    var hexBytes: [UInt8] {
        var out: [UInt8] = []
        var i = startIndex
        while i < endIndex {
            let j = index(i, offsetBy: 2)
            out.append(UInt8(self[i ..< j], radix: 16)!)
            i = j
        }
        return out
    }
}
#endif
