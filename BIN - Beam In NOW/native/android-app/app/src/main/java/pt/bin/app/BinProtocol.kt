package pt.bin.app

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import kotlin.math.max

object BinProtocol {
    const val VERSION = "1"
    const val APP_TAG = "beaminnow"
    const val KIND_LIVE = 30311
    const val KIND_CHAT = 1311
    const val KIND_SIGNAL = 25050
    const val KIND_HEARTS = 25051
    const val ANNOUNCE_STALE_MS = 180_000L
}

/** What kind of broadcast it is. It picks the reaction viewers send. */
enum class BroadcastType(val id: String, val label: String, val hint: String, val reaction: String, val reactionName: String) {
    GENERAL("general", "General", "Anything else", "\u2764\uFE0F", "Heart"),
    PROTEST("protest", "Protest", "Marches, rallies, strikes", "\uD83D\uDCAA", "Support"),
    EVENT("event", "Event", "Concerts, festivals, games", "\uD83C\uDFB5", "Cheer"),
    OUTDOORS("outdoors", "Outdoors", "Walks, trips, views", "\uD83C\uDFDE\uFE0F", "Wow");

    companion object {
        fun from(id: String?) = entries.firstOrNull { it.id == id } ?: GENERAL
    }
}

data class StreamInfo(
    val pubkey: String,
    val streamId: String,
    val title: String,
    val status: String,
    val startedAt: Int,
    val updatedAt: Int,
    val geohash: String?,
    val tags: List<String>,
    val viewers: Int,
    val protectedMode: Boolean,
    val type: BroadcastType = BroadcastType.GENERAL,
    /** Reactions received so far, as counted by the broadcaster. */
    val reactions: Int = 0,
) {
    val key get() = "$pubkey:$streamId"
}

data class EventTemplate(val kind: Int, val createdAt: Int, val tags: List<List<String>>, val content: String)

fun streamRef(pubkey: String, id: String) = "${BinProtocol.KIND_LIVE}:$pubkey:$id"

fun buildAnnouncement(
    id: String,
    title: String,
    status: String,
    startedAt: Int,
    geohash: String?,
    tags: List<String>,
    viewers: Int,
    protectedMode: Boolean,
    watchUrl: String,
    type: BroadcastType = BroadcastType.GENERAL,
    reactions: Int = 0,
    now: Int = (System.currentTimeMillis() / 1000).toInt(),
): EventTemplate {
    val t = mutableListOf(
        listOf("d", id),
        listOf("title", title.take(120)),
        listOf("status", status),
        listOf("starts", startedAt.toString()),
        listOf("current_participants", max(0, viewers).toString()),
        listOf("t", BinProtocol.APP_TAG),
        listOf("bin", BinProtocol.VERSION, if (protectedMode) "protected" else "open", type.id),
        listOf("reactions", max(0, reactions).toString()),
        listOf("alt", "BIN live broadcast: ${title.take(80)}. Watch at $watchUrl"),
    )
    if (status == "ended") t += listOf("ends", now.toString())
    normaliseTags(tags).forEach { t += listOf("t", it) }
    geohash?.let { g -> Geo.prefixes(g).forEach { t += listOf("g", it) } }
    return EventTemplate(BinProtocol.KIND_LIVE, now, t, "")
}

fun parseAnnouncement(kind: Int, createdAt: Int, pubkey: String, tags: List<List<String>>): StreamInfo? {
    if (kind != BinProtocol.KIND_LIVE) return null
    fun first(name: String) = tags.firstOrNull { it.firstOrNull() == name }?.getOrNull(1)
    val bin = tags.firstOrNull { it.firstOrNull() == "bin" } ?: return null
    if (bin.getOrNull(1) != BinProtocol.VERSION) return null
    val id = first("d") ?: return null
    if (!id.matches(Regex("^[0-9a-f]{8,64}$"))) return null
    val status = first("status") ?: return null
    if (status != "live" && status != "ended") return null
    val geos = tags.filter { it.firstOrNull() == "g" && Geo.isGeohash(it.getOrNull(1).orEmpty()) }.map { it[1] }
    val geohash = geos.maxByOrNull { it.length }
    val userTags = tags.filter { it.firstOrNull() == "t" && it.getOrNull(1) != BinProtocol.APP_TAG }.mapNotNull { it.getOrNull(1) }
    return StreamInfo(
        pubkey = pubkey,
        streamId = id,
        title = first("title") ?: "Untitled",
        status = status,
        startedAt = first("starts")?.toIntOrNull() ?: createdAt,
        updatedAt = createdAt,
        geohash = geohash,
        tags = userTags,
        viewers = first("current_participants")?.toIntOrNull() ?: 0,
        protectedMode = bin.getOrNull(2) == "protected",
        type = BroadcastType.from(bin.getOrNull(3)),
        reactions = first("reactions")?.toIntOrNull() ?: 0,
    )
}

fun parseAnnouncement(event: JSONObject): StreamInfo? {
    val rows = event.optJSONArray("tags") ?: return null
    val tags = (0 until rows.length()).map { i ->
        val row = rows.getJSONArray(i)
        (0 until row.length()).map { row.optString(it) }
    }
    return parseAnnouncement(event.optInt("kind"), event.optInt("created_at"), event.optString("pubkey"), tags)
}

fun isLive(info: StreamInfo, now: Long = System.currentTimeMillis()) =
    info.status == "live" && now - info.updatedAt * 1000L < BinProtocol.ANNOUNCE_STALE_MS

fun normaliseTags(tags: List<String>): List<String> {
    val out = linkedSetOf<String>()
    for (raw in tags) {
        var t = raw.trim().lowercase()
        if (t.startsWith("#")) t = t.drop(1)
        t = t.filter { it.isLetterOrDigit() || it == '_' || it == '-' }.take(32)
        if (t.isNotEmpty() && t != BinProtocol.APP_TAG) out += t
        if (out.size >= 5) break
    }
    return out.toList()
}

fun splitTitle(raw: String): Pair<String, List<String>> {
    val tags = Regex("#([\\p{L}\\p{N}_-]{2,32})").findAll(raw).map { it.groupValues[1] }.toList()
    val title = raw.replace(Regex("\\s+"), " ").trim().take(120).ifEmpty { "Live now" }
    return title to normaliseTags(tags)
}

fun randomStreamId(): String {
    val b = ByteArray(8)
    SecureRandom().nextBytes(b)
    return b.joinToString("") { "%02x".format(it) }
}

fun shortName(pubkey: String): String {
    val adjectives = listOf("amber", "brave", "calm", "deep", "eager", "fair", "gold", "happy", "iron", "jade", "keen", "lucid", "mild", "noble", "open", "proud")
    val nouns = listOf("owl", "fox", "lynx", "wren", "hare", "kite", "seal", "crow", "deer", "moth", "newt", "orca", "puma", "rook", "swan", "toad")
    val a = pubkey.take(2).toIntOrNull(16) ?: 0
    val n = pubkey.substring(2, 4).toIntOrNull(16) ?: 0
    return "${adjectives[a % adjectives.size]}-${nouns[n % nouns.size]}-${pubkey.substring(4, 8)}"
}

fun parseSignal(raw: String): JSONObject? = try {
    val o = JSONObject(raw)
    val t = o.optString("t")
    val s = o.optString("s")
    if (s.length > 200) null
    else when (t) {
        "join", "assign", "adopt", "full", "offer", "answer", "reject", "report", "orphan", "leave" -> o
        else -> null
    }
} catch (_: Exception) { null }

fun timeAgo(unix: Int): String {
    val s = max(0, (System.currentTimeMillis() / 1000).toInt() - unix)
    return when {
        s < 60 -> "${s}s"
        s < 3600 -> "${s / 60} min"
        else -> "${s / 3600} h ${(s % 3600) / 60} min"
    }
}

object Geo {
    private const val BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz"
    fun isGeohash(value: String) = value.length in 1..12 && value.all { it in BASE32 }
    fun prefixes(hash: String, min: Int = 2) = (min.coerceAtLeast(1)..hash.length).map { hash.substring(0, it) }
    fun decode(hash: String): Pair<Double, Double> {
        var latMin = -90.0; var latMax = 90.0; var lonMin = -180.0; var lonMax = 180.0
        var even = true
        for (c in hash.lowercase()) {
            val idx = BASE32.indexOf(c)
            for (n in 4 downTo 0) {
                val on = (idx shr n) and 1 == 1
                if (even) {
                    val mid = (lonMin + lonMax) / 2
                    if (on) lonMin = mid else lonMax = mid
                } else {
                    val mid = (latMin + latMax) / 2
                    if (on) latMin = mid else latMax = mid
                }
                even = !even
            }
        }
        return (latMin + latMax) / 2 to (lonMin + lonMax) / 2
    }
    fun encode(lat: Double, lon: Double, precision: Int): String {
        var latMin = -90.0; var latMax = 90.0; var lonMin = -180.0; var lonMax = 180.0
        var hash = ""
        var bit = 0; var ch = 0; var even = true
        while (hash.length < precision) {
            if (even) {
                val mid = (lonMin + lonMax) / 2
                if (lon >= mid) { ch = (ch shl 1) or 1; lonMin = mid } else { ch = ch shl 1; lonMax = mid }
            } else {
                val mid = (latMin + latMax) / 2
                if (lat >= mid) { ch = (ch shl 1) or 1; latMin = mid } else { ch = ch shl 1; latMax = mid }
            }
            even = !even
            if (++bit == 5) { hash += BASE32[ch]; bit = 0; ch = 0 }
        }
        return hash
    }
}

fun eventJson(id: String, pubkey: String, createdAt: Int, kind: Int, tags: List<List<String>>, content: String, sig: String) = JSONObject().apply {
    put("id", id); put("pubkey", pubkey); put("created_at", createdAt); put("kind", kind)
    put("tags", JSONArray(tags.map { JSONArray(it) })); put("content", content); put("sig", sig)
}
