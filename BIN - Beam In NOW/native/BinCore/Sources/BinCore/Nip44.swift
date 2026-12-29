#if canImport(CryptoKit)
import CryptoKit
import Foundation
import Security

/// NIP-44 version 2, checked against the official test vectors in native/test-vectors.
public enum Nip44 {
    public static func encrypt(_ plaintext: String, conversationKey: Data, nonce: Data? = nil) throws -> String {
        let nonce = nonce ?? randomNonce()
        let keys = messageKeys(conversationKey, nonce: nonce)
        let padded = try pad(Data(plaintext.utf8))
        let cipher = chacha20(key: keys.chachaKey, nonce: keys.chachaNonce, data: padded)
        let mac = Data(HMAC<SHA256>.authenticationCode(for: nonce + cipher, using: SymmetricKey(data: keys.hmacKey)))
        var out = Data([0x02])
        out.append(nonce)
        out.append(cipher)
        out.append(mac)
        return out.base64EncodedString()
    }

    public static func decrypt(_ payload: String, conversationKey: Data) throws -> String {
        guard (132 ... 87472).contains(payload.count), !payload.hasPrefix("#") else { throw Nip44Error.badPayload }
        guard let data = Data(base64Encoded: payload), (99 ... 65603).contains(data.count), data[data.startIndex] == 0x02 else {
            throw Nip44Error.badPayload
        }
        let bytes = [UInt8](data)
        let nonce = Data(bytes[1 ..< 33])
        let mac = Data(bytes[(bytes.count - 32)...])
        let cipher = Data(bytes[33 ..< (bytes.count - 32)])
        let keys = messageKeys(conversationKey, nonce: nonce)
        guard HMAC<SHA256>.isValidAuthenticationCode(mac, authenticating: nonce + cipher, using: SymmetricKey(data: keys.hmacKey)) else {
            throw Nip44Error.badMac
        }
        let plain = try unpad(chacha20(key: keys.chachaKey, nonce: keys.chachaNonce, data: cipher))
        guard let text = String(data: plain, encoding: .utf8) else { throw Nip44Error.badPadding }
        return text
    }

    /// The shared point's x coordinate goes in, as NIP-44 specifies (no hashing).
    public static func conversationKey(sharedX: Data) -> Data {
        hkdfExtract(salt: Data("nip44-v2".utf8), ikm: sharedX)
    }

    public static func paddedLength(_ len: Int) -> Int {
        if len <= 32 { return 32 }
        var next = 1
        while next < len { next <<= 1 }
        let chunk = next <= 256 ? 32 : next / 8
        return chunk * ((len - 1) / chunk + 1)
    }

    private static func randomNonce() -> Data {
        var nonce = Data(count: 32)
        _ = nonce.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) }
        return nonce
    }

    private static func messageKeys(_ conversationKey: Data, nonce: Data) -> (chachaKey: Data, chachaNonce: Data, hmacKey: Data) {
        let okm = [UInt8](hkdfExpand(prk: conversationKey, info: nonce, output: 76))
        return (Data(okm[0 ..< 32]), Data(okm[32 ..< 44]), Data(okm[44 ..< 76]))
    }

    private static func pad(_ data: Data) throws -> Data {
        let len = data.count
        guard (1 ... 65535).contains(len) else { throw Nip44Error.badLength }
        var out = Data([UInt8((len >> 8) & 0xff), UInt8(len & 0xff)])
        out.append(data)
        out.append(Data(count: paddedLength(len) - len))
        return out
    }

    private static func unpad(_ data: Data) throws -> Data {
        let bytes = [UInt8](data)
        guard bytes.count >= 2 else { throw Nip44Error.badPadding }
        let len = Int(bytes[0]) << 8 | Int(bytes[1])
        guard len > 0, 2 + len <= bytes.count, bytes.count == 2 + paddedLength(len) else { throw Nip44Error.badPadding }
        return Data(bytes[2 ..< (2 + len)])
    }
}

public enum Nip44Error: Error { case badPayload, badMac, badPadding, badLength }

func hkdfExtract(salt: Data, ikm: Data) -> Data {
    Data(HMAC<SHA256>.authenticationCode(for: ikm, using: SymmetricKey(data: salt)))
}

func hkdfExpand(prk: Data, info: Data, output: Int) -> Data {
    var okm = Data()
    var previous = Data()
    var block: UInt8 = 1
    while okm.count < output {
        var input = previous
        input.append(info)
        input.append(block)
        previous = Data(HMAC<SHA256>.authenticationCode(for: input, using: SymmetricKey(data: prk)))
        okm.append(previous)
        block += 1
    }
    return Data(okm.prefix(output))
}

func chacha20(key: Data, nonce: Data, data: Data) -> Data {
    var state = ChaCha(key: [UInt8](key), nonce: [UInt8](nonce))
    return state.xor(data)
}

private struct ChaCha {
    var state: [UInt32]

    init(key: [UInt8], nonce: [UInt8]) {
        state = [
            0x61707865, 0x3320646e, 0x79622d32, 0x6b206574,
            u32(key, 0), u32(key, 4), u32(key, 8), u32(key, 12),
            u32(key, 16), u32(key, 20), u32(key, 24), u32(key, 28),
            0,
            u32(nonce, 0), u32(nonce, 4), u32(nonce, 8),
        ]
    }

    mutating func xor(_ data: Data) -> Data {
        let bytes = [UInt8](data)
        var out = [UInt8](repeating: 0, count: bytes.count)
        var offset = 0
        while offset < bytes.count {
            var block = state
            for _ in 0 ..< 10 {
                quarter(&block, 0, 4, 8, 12)
                quarter(&block, 1, 5, 9, 13)
                quarter(&block, 2, 6, 10, 14)
                quarter(&block, 3, 7, 11, 15)
                quarter(&block, 0, 5, 10, 15)
                quarter(&block, 1, 6, 11, 12)
                quarter(&block, 2, 7, 8, 13)
                quarter(&block, 3, 4, 9, 14)
            }
            var keystream = [UInt8](repeating: 0, count: 64)
            for i in 0 ..< 16 {
                let v = block[i] &+ state[i]
                keystream[i * 4] = UInt8(v & 0xff)
                keystream[i * 4 + 1] = UInt8((v >> 8) & 0xff)
                keystream[i * 4 + 2] = UInt8((v >> 16) & 0xff)
                keystream[i * 4 + 3] = UInt8((v >> 24) & 0xff)
            }
            let n = min(64, bytes.count - offset)
            for i in 0 ..< n { out[offset + i] = bytes[offset + i] ^ keystream[i] }
            offset += n
            state[12] &+= 1
        }
        return Data(out)
    }
}

private func u32(_ b: [UInt8], _ i: Int) -> UInt32 {
    UInt32(b[i]) | UInt32(b[i + 1]) << 8 | UInt32(b[i + 2]) << 16 | UInt32(b[i + 3]) << 24
}

private func quarter(_ s: inout [UInt32], _ a: Int, _ b: Int, _ c: Int, _ d: Int) {
    s[a] &+= s[b]; s[d] ^= s[a]; s[d] = rotl(s[d], 16)
    s[c] &+= s[d]; s[b] ^= s[c]; s[b] = rotl(s[b], 12)
    s[a] &+= s[b]; s[d] ^= s[a]; s[d] = rotl(s[d], 8)
    s[c] &+= s[d]; s[b] ^= s[c]; s[b] = rotl(s[b], 7)
}

private func rotl(_ v: UInt32, _ n: UInt32) -> UInt32 { (v << n) | (v >> (32 - n)) }
#endif
