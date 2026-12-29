package pt.bin.app

import fr.acinq.secp256k1.Secp256k1
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** NIP-44 version 2, checked against the official test vectors in native/test-vectors. */
object Nip44 {
    fun conversationKey(secretKey: ByteArray, theirXonlyHex: String): ByteArray {
        val secp = Secp256k1.get()
        val theirs = ByteArray(33)
        theirs[0] = 0x02
        val x = BinHex.decode(theirXonlyHex)
        System.arraycopy(x, 0, theirs, 1, 32)
        val shared = secp.pubKeyCompress(secp.pubKeyTweakMul(theirs, secretKey))
        val sharedX = shared.copyOfRange(1, 33)
        return hkdfExtract("nip44-v2".toByteArray(), sharedX)
    }

    fun encrypt(plain: String, conv: ByteArray, nonce: ByteArray = ByteArray(32).also { SecureRandom().nextBytes(it) }): String {
        val keys = messageKeys(conv, nonce)
        val padded = pad(plain.toByteArray(Charsets.UTF_8))
        val cipher = ChaCha20.xor(keys.copyOfRange(0, 32), keys.copyOfRange(32, 44), padded)
        val mac = hmac(keys.copyOfRange(44, 76), nonce + cipher)
        return Base64.getEncoder().encodeToString(byteArrayOf(0x02) + nonce + cipher + mac)
    }

    fun decrypt(payload: String, conv: ByteArray): String {
        require(payload.length in 132..87472 && payload[0] != '#') { "invalid payload length" }
        val data = Base64.getDecoder().decode(payload)
        require(data.size in 99..65603 && data[0] == 0x02.toByte()) { "unknown version" }
        val nonce = data.copyOfRange(1, 33)
        val mac = data.copyOfRange(data.size - 32, data.size)
        val cipher = data.copyOfRange(33, data.size - 32)
        val keys = messageKeys(conv, nonce)
        val expect = hmac(keys.copyOfRange(44, 76), nonce + cipher)
        require(MessageDigest.isEqual(expect, mac)) { "invalid MAC" }
        return unpad(ChaCha20.xor(keys.copyOfRange(0, 32), keys.copyOfRange(32, 44), cipher)).toString(Charsets.UTF_8)
    }

    fun paddedLength(len: Int): Int {
        if (len <= 32) return 32
        val next = Integer.highestOneBit(len - 1) shl 1
        val chunk = if (next <= 256) 32 else next / 8
        return chunk * ((len - 1) / chunk + 1)
    }

    private fun messageKeys(conv: ByteArray, nonce: ByteArray) = hkdfExpand(conv, nonce, 76)

    private fun pad(data: ByteArray): ByteArray {
        require(data.size in 1..65535) { "invalid plaintext length" }
        val out = ByteArray(2 + paddedLength(data.size))
        out[0] = ((data.size shr 8) and 0xff).toByte()
        out[1] = (data.size and 0xff).toByte()
        System.arraycopy(data, 0, out, 2, data.size)
        return out
    }

    private fun unpad(data: ByteArray): ByteArray {
        require(data.size >= 2) { "invalid padding" }
        val len = ((data[0].toInt() and 0xff) shl 8) or (data[1].toInt() and 0xff)
        require(len > 0 && 2 + len <= data.size && data.size == 2 + paddedLength(len)) { "invalid padding" }
        return data.copyOfRange(2, 2 + len)
    }
}

private fun hmac(key: ByteArray, data: ByteArray): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(key, "HmacSHA256"))
    return mac.doFinal(data)
}

private fun hkdfExtract(salt: ByteArray, ikm: ByteArray) = hmac(salt, ikm)

private fun hkdfExpand(prk: ByteArray, info: ByteArray, output: Int): ByteArray {
    val out = ByteArray(output)
    var previous = ByteArray(0)
    var block: Byte = 1
    var filled = 0
    while (filled < output) {
        previous = hmac(prk, previous + info + byteArrayOf(block))
        val n = minOf(previous.size, output - filled)
        System.arraycopy(previous, 0, out, filled, n)
        filled += n
        block++
    }
    return out
}

private object ChaCha20 {
    fun xor(key: ByteArray, nonce: ByteArray, data: ByteArray): ByteArray {
        val k = key.copyOf(32)
        val n = nonce.copyOf(12)
        val state = intArrayOf(
            0x61707865, 0x3320646e, 0x79622d32, 0x6b206574,
            u32(k, 0), u32(k, 4), u32(k, 8), u32(k, 12),
            u32(k, 16), u32(k, 20), u32(k, 24), u32(k, 28),
            0, u32(n, 0), u32(n, 4), u32(n, 8),
        )
        val out = ByteArray(data.size)
        var offset = 0
        while (offset < data.size) {
            val block = state.copyOf()
            repeat(10) {
                q(block, 0, 4, 8, 12); q(block, 1, 5, 9, 13); q(block, 2, 6, 10, 14); q(block, 3, 7, 11, 15)
                q(block, 0, 5, 10, 15); q(block, 1, 6, 11, 12); q(block, 2, 7, 8, 13); q(block, 3, 4, 9, 14)
            }
            val ks = ByteArray(64)
            for (i in 0 until 16) {
                val v = block[i] + state[i]
                ks[i * 4] = (v and 0xff).toByte()
                ks[i * 4 + 1] = ((v ushr 8) and 0xff).toByte()
                ks[i * 4 + 2] = ((v ushr 16) and 0xff).toByte()
                ks[i * 4 + 3] = ((v ushr 24) and 0xff).toByte()
            }
            val ncopy = minOf(64, data.size - offset)
            for (i in 0 until ncopy) out[offset + i] = (data[offset + i].toInt() xor ks[i].toInt()).toByte()
            offset += ncopy
            state[12]++
        }
        return out
    }
    private fun u32(b: ByteArray, i: Int) =
        (b[i].toInt() and 0xff) or ((b[i + 1].toInt() and 0xff) shl 8) or ((b[i + 2].toInt() and 0xff) shl 16) or ((b[i + 3].toInt() and 0xff) shl 24)
    private fun q(s: IntArray, a: Int, b: Int, c: Int, d: Int) {
        s[a] += s[b]; s[d] = s[d] xor s[a]; s[d] = rotl(s[d], 16)
        s[c] += s[d]; s[b] = s[b] xor s[c]; s[b] = rotl(s[b], 12)
        s[a] += s[b]; s[d] = s[d] xor s[a]; s[d] = rotl(s[d], 8)
        s[c] += s[d]; s[b] = s[b] xor s[c]; s[b] = rotl(s[b], 7)
    }
    private fun rotl(v: Int, n: Int) = (v shl n) or (v ushr (32 - n))
}

object BinHex {
    fun decode(hex: String): ByteArray {
        val out = ByteArray(hex.length / 2)
        var i = 0
        while (i < hex.length) {
            out[i / 2] = hex.substring(i, i + 2).toInt(16).toByte()
            i += 2
        }
        return out
    }
    fun encode(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
}
