package pt.bin.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.File
import java.security.MessageDigest

class Nip44VectorsTest {
    private val v2: JSONObject by lazy {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "test-vectors/nip44.vectors.json") }
            .first { it.exists() }
        JSONObject(file.readText()).getJSONObject("v2")
    }

    private fun hex(b: ByteArray) = BinHex.encode(b)

    @Test
    fun conversationKeys() {
        val cases = v2.getJSONObject("valid").getJSONArray("get_conversation_key")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            assertEquals(c.getString("conversation_key"), hex(Nip44.conversationKey(BinHex.decode(c.getString("sec1")), c.getString("pub2"))))
        }
    }

    @Test
    fun invalidConversationKeys() {
        val cases = v2.getJSONObject("invalid").getJSONArray("get_conversation_key")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            assertThrows(c.getString("note"), Throwable::class.java) {
                Nip44.conversationKey(BinHex.decode(c.getString("sec1")), c.getString("pub2"))
            }
        }
    }

    @Test
    fun paddedLengths() {
        val cases = v2.getJSONObject("valid").getJSONArray("calc_padded_len")
        for (i in 0 until cases.length()) {
            val pair = cases.getJSONArray(i)
            assertEquals(pair.getInt(1), Nip44.paddedLength(pair.getInt(0)))
        }
    }

    @Test
    fun encryptDecrypt() {
        val cases = v2.getJSONObject("valid").getJSONArray("encrypt_decrypt")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val conv = BinHex.decode(c.getString("conversation_key"))
            assertEquals(c.getString("conversation_key"), hex(Nip44.conversationKey(BinHex.decode(c.getString("sec1")), pubkeyOf(c.getString("sec2")))))
            val payload = Nip44.encrypt(c.getString("plaintext"), conv, BinHex.decode(c.getString("nonce")))
            assertEquals(c.getString("payload"), payload)
            assertEquals(c.getString("plaintext"), Nip44.decrypt(payload, conv))
        }
    }

    @Test
    fun longMessages() {
        val cases = v2.getJSONObject("valid").getJSONArray("encrypt_decrypt_long_msg")
        val sha = { s: String -> hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())) }
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val plain = c.getString("pattern").repeat(c.getInt("repeat"))
            assertEquals(c.getString("plaintext_sha256"), sha(plain))
            val payload = Nip44.encrypt(plain, BinHex.decode(c.getString("conversation_key")), BinHex.decode(c.getString("nonce")))
            assertEquals(c.getString("payload_sha256"), sha(payload))
        }
    }

    @Test
    fun invalidDecrypts() {
        val cases = v2.getJSONObject("invalid").getJSONArray("decrypt")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            assertThrows(c.getString("note"), Throwable::class.java) {
                Nip44.decrypt(c.getString("payload"), BinHex.decode(c.getString("conversation_key")))
            }
        }
    }

    @Test
    fun eventIdMatchesJsonStringify() {
        val id = eventId(
            "a".repeat(64), 1700000000, 30311,
            listOf(listOf("d", "0123abcd"), listOf("alt", "Watch at https://bin.pt/watch.html#x"), listOf("t", "café")),
            "line\n\"quote\" \\ tab\t ctrl\u0001 /slash/ AgAB+/=",
        )
        assertEquals("4dba91504d47347458cd4cd3b27dda51dc8d4d07b57e2cd278d35a44d7259bc9", id)
    }

    private fun pubkeyOf(secHex: String): String {
        val secp = fr.acinq.secp256k1.Secp256k1.get()
        return hex(secp.pubKeyCompress(secp.pubkeyCreate(BinHex.decode(secHex))).copyOfRange(1, 33))
    }
}
