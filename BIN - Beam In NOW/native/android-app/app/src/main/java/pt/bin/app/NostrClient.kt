package pt.bin.app

import fr.acinq.secp256k1.Hex
import fr.acinq.secp256k1.Secp256k1
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ConcurrentHashMap

class NostrClient(private val relays: List<String>, val secretKey: ByteArray) {
    private val secp = Secp256k1.get()
    val pubkey: String = Hex.encode(secp.pubKeyCompress(secp.pubkeyCreate(secretKey)).copyOfRange(1, 33))
    private val http = OkHttpClient.Builder().readTimeout(0, java.util.concurrent.TimeUnit.MILLISECONDS).build()
    private val sockets = ConcurrentHashMap<String, WebSocket>()
    private val handlers = CopyOnWriteArrayList<(JSONObject) -> Unit>()
    private val subscriptions = CopyOnWriteArrayList<String>()
    private val seen = LinkedHashSet<String>()
    private val conv = ConcurrentHashMap<String, ByteArray>()
    var onStatus: ((Int, Int) -> Unit)? = null
    private val up = ConcurrentHashMap.newKeySet<String>()
    @Volatile private var closed = false
    private val retry = java.util.concurrent.Executors.newSingleThreadScheduledExecutor()

    fun connect() {
        relays.forEach { open(it) }
    }

    /** Open (or reopen) one relay and replay every subscription on it. */
    private fun open(url: String) {
        if (closed) return
        val ws = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: okhttp3.Response) {
                    up += url
                    onStatus?.invoke(up.size, relays.size)
                    subscriptions.forEach { webSocket.send(it) }
                }
                override fun onMessage(webSocket: WebSocket, text: String) {
                    val arr = runCatching { JSONArray(text) }.getOrNull() ?: return
                    if (arr.optString(0) != "EVENT" || arr.length() < 3) return
                    val event = arr.optJSONObject(2) ?: return
                    val id = event.optString("id")
                    synchronized(seen) {
                        if (!seen.add(id)) return
                        if (seen.size > 5000) seen.remove(seen.first())
                    }
                    handlers.forEach { it(event) }
                }
                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = lost(webSocket)
                override fun onFailure(webSocket: WebSocket, t: Throwable, response: okhttp3.Response?) = lost(webSocket)

                private fun lost(webSocket: WebSocket) {
                    up -= url
                    onStatus?.invoke(up.size, relays.size)
                    if (closed || sockets[url] !== webSocket) return
                    runCatching {
                        retry.schedule({ if (!closed && sockets[url] === webSocket) open(url) }, 3, java.util.concurrent.TimeUnit.SECONDS)
                    }
                }
            })
        sockets[url] = ws
    }

    fun subscribe(filter: JSONObject, handler: (JSONObject) -> Unit) {
        handlers += handler
        val sub = "bin-${System.nanoTime()}"
        val msg = JSONArray().put("REQ").put(sub).put(filter).toString()
        subscriptions += msg
        sockets.values.forEach { it.send(msg) }
    }

    fun publish(kind: Int, tags: List<List<String>>, content: String) {
        val created = (System.currentTimeMillis() / 1000).toInt()
        val id = eventId(pubkey, created, kind, tags, content)
        val sig = Hex.encode(secp.signSchnorr(Hex.decode(id), secretKey, null))
        val event = eventJson(id, pubkey, created, kind, tags, content, sig)
        val msg = JSONArray().put("EVENT").put(event).toString()
        sockets.values.forEach { it.send(msg) }
    }

    fun sendSignal(to: String, msg: JSONObject) {
        val key = conv.getOrPut(to) { Nip44.conversationKey(secretKey, to) }
        val content = Nip44.encrypt(msg.toString(), key)
        publish(BinProtocol.KIND_SIGNAL, listOf(listOf("p", to)), content)
    }

    fun onSignal(handler: (from: String, msg: JSONObject) -> Unit) {
        val since = (System.currentTimeMillis() / 1000).toInt() - 10
        subscribe(JSONObject().put("kinds", JSONArray().put(BinProtocol.KIND_SIGNAL)).put("#p", JSONArray().put(pubkey)).put("since", since)) { event ->
            if ((System.currentTimeMillis() / 1000).toInt() - event.optInt("created_at") > 60) return@subscribe
            val from = event.optString("pubkey")
            val key = runCatching { conv.getOrPut(from) { Nip44.conversationKey(secretKey, from) } }.getOrNull() ?: return@subscribe
            val plain = runCatching { Nip44.decrypt(event.optString("content"), key) }.getOrNull() ?: return@subscribe
            val msg = parseSignal(plain) ?: return@subscribe
            handler(from, msg)
        }
    }

    fun close() {
        closed = true
        sockets.values.forEach { it.close(1000, "bye") }
        sockets.clear()
        retry.shutdownNow()
    }

    companion object {
        fun randomSecret(): ByteArray {
            val b = ByteArray(32)
            SecureRandom().nextBytes(b)
            return b
        }
    }
}

private fun sha256(data: ByteArray) = MessageDigest.getInstance("SHA-256").digest(data)
private fun ByteArray.toHex() = joinToString("") { "%02x".format(it) }

/** NIP-01 event id. Android's org.json escapes "/", which would change the hash, so this serialises by hand. */
fun eventId(pubkey: String, createdAt: Int, kind: Int, tags: List<List<String>>, content: String): String {
    val sb = StringBuilder("[0,")
    jsonString(sb, pubkey)
    sb.append(',').append(createdAt).append(',').append(kind).append(",[")
    tags.forEachIndexed { i, tag ->
        if (i > 0) sb.append(',')
        sb.append('[')
        tag.forEachIndexed { j, v ->
            if (j > 0) sb.append(',')
            jsonString(sb, v)
        }
        sb.append(']')
    }
    sb.append("],")
    jsonString(sb, content)
    sb.append(']')
    return sha256(sb.toString().toByteArray(Charsets.UTF_8)).toHex()
}

private fun jsonString(sb: StringBuilder, s: String) {
    sb.append('"')
    for (c in s) {
        when (c) {
            '"' -> sb.append("\\\"")
            '\\' -> sb.append("\\\\")
            '\n' -> sb.append("\\n")
            '\r' -> sb.append("\\r")
            '\t' -> sb.append("\\t")
            '\b' -> sb.append("\\b")
            '\u000c' -> sb.append("\\f")
            else -> if (c < ' ') sb.append("\\u%04x".format(c.code)) else sb.append(c)
        }
    }
    sb.append('"')
}

object BinConfig {
    val relays = listOf("wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net", "wss://offchain.pub")
    val stun = listOf("stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302")
    const val publicUrl = "https://bin.pt"
    const val maxTreeDepth = 6
    const val broadcasterCapacity = 2
    const val relayCapacity = 1
    const val maxBitrate = 900_000
    const val frameRate = 24
}
