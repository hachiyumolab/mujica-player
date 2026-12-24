package com.hachiyumolab.mujica

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ListeningSyncTest {
    @Test
    fun exchangeSendsChangesToMujicaServerAndReadsCursorAndDeletions() = runBlocking {
        val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
        server.soTimeout = 5_000
        val worker = Executors.newSingleThreadExecutor()
        val exchange = worker.submit<Pair<String, JSONObject>> {
            server.accept().use { socket ->
                socket.soTimeout = 5_000
                val reader = socket.getInputStream().bufferedReader(Charsets.UTF_8)
                val requestLine = reader.readLine()
                val headers = generateSequence { reader.readLine() }.takeWhile { it.isNotEmpty() }.toList()
                val length = headers.first { it.startsWith("Content-Length:", ignoreCase = true) }
                    .substringAfter(':').trim().toInt()
                val body = String(CharArray(length) { reader.read().toChar() })
                val response = """{"seq":9,"more":true,"changes":[{"kind":"star","key":"id:other","value":null,"at":100}]}"""
                    .toByteArray(Charsets.UTF_8)
                socket.getOutputStream().apply {
                    write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n" +
                        "Content-Length: ${response.size}\r\nConnection: close\r\n\r\n").toByteArray(Charsets.US_ASCII))
                    write(response)
                    flush()
                }
                requestLine to JSONObject(body)
            }
        }
        try {
            val change = ListeningRecord("like", "id:song", JSONObject().put("id", "song"), 90)
            val request = listeningRequest(4, listOf(change))
            val response = MujicaApi.exchangeListening("http://127.0.0.1:${server.localPort}", request)
            val (requestLine, received) = exchange.get(5, TimeUnit.SECONDS)
            assertEquals("POST /api/v1/sync/listening HTTP/1.1", requestLine)
            assertEquals(4, received.getInt("since"))
            val accepts = received.getJSONArray("accepts")
            assertEquals(listOf("dislike", "rating", "season"), List(accepts.length()) { accepts.getString(it) })
            val sent = ListeningRecord.decode(received.getJSONArray("changes").getJSONObject(0))
            assertEquals("like", sent.kind)
            assertEquals("id:song", sent.key)
            assertEquals("song", (sent.value as JSONObject).getString("id"))
            assertEquals(9L, response.sequence)
            assertTrue(response.more)
            assertEquals("star", response.changes.single().kind)
            assertNull(response.changes.single().value)
        } finally {
            server.close()
            worker.shutdownNow()
        }
    }

    @Test
    fun markSyncSupportsDislikeAndKeepsLegacyMarkNames() {
        assertEquals("like", TrackMark.FAVORITE.wireKey)
        assertEquals("favorite", TrackMark.FAVORITE.legacyKey)
        assertEquals("star", TrackMark.STAR.wireKey)
        val disliked = ListeningRecord("dislike", "id:song", JSONObject().put("id", "song"), 110)
        val wire = listeningRequest(0, listOf(disliked))
        assertEquals("dislike", ListeningRecord.decode(wire.getJSONArray("changes").getJSONObject(0)).kind)
        assertFalse(listeningCursorKey("example") == "example")
    }

    @Test
    fun likeAndDislikeReplaceEachOtherAndBothAliasesTogether() {
        val keys = listOf("hash:song", "id:song")
        val memory = JSONObject().put("id", "song")
        val changes = markChanges(keys, TrackMark.DISLIKE, true, memory, 120)
        assertEquals(4, changes.size)
        assertTrue(changes.all { it.at == 120L && it.kind != "star" })
        val selected = changes.single { it.value != null }
        assertEquals("dislike", selected.kind)
        assertEquals("hash:song", selected.key)
        assertEquals(memory, selected.value)
        assertTrue(markChanges(keys, TrackMark.FAVORITE, false, memory, 121).all { it.value == null })
        assertEquals(listOf("star", "star"), markChanges(keys, TrackMark.STAR, true, memory, 122).map { it.kind })
    }

    @Test
    fun favoriteCoexistsWithLikeOrDislike() {
        assertEquals(emptySet<TrackMark>(), resolveTrackMarks(null, null, null))
        assertEquals(setOf(TrackMark.FAVORITE), resolveTrackMarks(10, null, null))
        assertEquals(setOf(TrackMark.FAVORITE, TrackMark.STAR), resolveTrackMarks(20, null, 10))
        assertEquals(setOf(TrackMark.DISLIKE), resolveTrackMarks(10, 20, null))
        assertEquals(setOf(TrackMark.FAVORITE), resolveTrackMarks(20, 10, null))
        assertEquals(setOf(TrackMark.DISLIKE, TrackMark.STAR), resolveTrackMarks(10, 20, 15))
        assertEquals(setOf(TrackMark.DISLIKE), resolveTrackMarks(10, 10, null))
    }

    @Test
    fun wireFormatKeepsFalseAndNullDistinct() {
        val deletion = ListeningRecord("listen", "event", null, 40)
        assertTrue(deletion.encode().isNull("value"))
        assertNull(ListeningRecord.decode(deletion.encode()).value)
        val event = ListeningRecord("listen", "event", JSONObject().put("counted", false), 30)
        val decoded = ListeningRecord.decode(event.encode())
        assertFalse((decoded.value as JSONObject).getBoolean("counted"))
    }
}
