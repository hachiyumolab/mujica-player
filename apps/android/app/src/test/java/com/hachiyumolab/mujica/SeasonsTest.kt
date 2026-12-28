package com.hachiyumolab.mujica

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File
import java.time.LocalDate

class SeasonsTest {
    private val shared = File("../../desktop/src/screens")
    private val dictionary = SeasonDictionary(File(shared, "seasonDictionary/seasons.json").readText())
    private val cases = JSONObject(File(shared, "seasonCases.json").readText())
    private fun JSONArray.objects() = List(length()) { getJSONObject(it) }

    private fun track(id: String, title: String) =
        Track(id = id, title = title, artist = null, album = null, durationMs = 0, hasCover = false, sourceMissing = false)

    private val tracks = cases.getJSONArray("score").objects().mapIndexed { index, case ->
        val lyrics = case.optJSONArray("lyrics")
        track("t$index", case.getString("title")).copy(lyricSeasons = List(lyrics?.length() ?: 0) { lyrics!!.getString(it) })
    }

    // PWA の seasonalData.test.ts と同じ例。言葉の一覧や決まりを変えたら、両方で同じ答えになることを確かめる
    @Test
    fun scoresEveryTitleTheSameAsThePwa() {
        for (case in cases.getJSONArray("score").objects()) {
            val title = case.getString("title")
            val expected = case.getJSONObject("hits").let { hits ->
                hits.keySet().associateWith(hits::getInt)
            }
            val actual = SEASON_TITLES.keys.associateWith { dictionary.score(it, title) }.filterValues { it > 0 }
            assertEquals(title, expected, actual)
        }
    }

    @Test
    fun picksTheSameSongsInTheSameOrderAsThePwa() {
        for (case in cases.getJSONArray("pick").objects()) {
            val day = case.getString("day")
            val pick = dictionary.pick(tracks, LocalDate.parse(day)) { _, _ -> null }
            assertEquals(day, case.optString("season"), pick?.season)
            assertEquals(day, case.getString("heading"), pick?.heading)
            assertEquals(day, List(case.getJSONArray("ids").length()) { case.getJSONArray("ids").getString(it) }, pick?.tracks?.map { it.id })
        }
    }

    @Test
    fun recordsOfMergedSeasonsAreReadAsTheNewSeason() {
        val renamed = JSONObject(File(shared, "seasonDictionary/seasons.json").readText()).getJSONObject("renamed")
        assertEquals(renamed.keySet().associateWith(renamed::getString), RENAMED_SEASONS)
        val song = track("a", "ただの昼さがり")
        val old = "sakura|${trackKeys(song).first()}".let { it to ListeningRecord("season", it, JSONObject().put("mode", SEASON_ADD), 1L) }
        assertEquals(SEASON_ADD, mapOf(old).seasonMode("spring", song))
        assertNull(mapOf(old).seasonMode("winter", song))
    }

    @Test
    fun addedSongsComeFirstAndHiddenSongsAreLeftOut() {
        val songs = listOf(track("a", "雪のベル"), track("b", "聖夜の灯り"), track("c", "ただの昼さがり"), track("d", "クリスマスの約束帳"))
        val christmas = LocalDate.of(2026, 12, 24)
        val modes = mapOf("c" to SEASON_ADD, "b" to SEASON_HIDE)
        val pick = dictionary.pick(songs, christmas) { season, song -> modes[song.id].takeIf { season == "christmas" } }!!
        assertEquals("c", pick.tracks.first().id)
        assertEquals(setOf("a", "c", "d"), pick.tracks.mapTo(HashSet()) { it.id })
        assertEquals(setOf("c"), pick.manual)
        // 曲名とアーティスト名が同じ曲は 1 曲だけ。片方を外せば、もう片方も出さない
        val twins = songs + track("e", "雪のベル")
        assertEquals(1, dictionary.pick(twins, christmas) { _, _ -> null }!!.tracks.count { it.id in setOf("a", "e") })
        assertEquals(0, dictionary.pick(twins, christmas) { _, song -> mapOf("a" to SEASON_HIDE, "c" to SEASON_ADD)[song.id] }!!.tracks.count { it.id in setOf("a", "e") })
        // 3 曲に届かなければ、次の季節（冬）を試し、それも足りなければ出さない
        assertNull(dictionary.pick(songs.take(2), christmas) { _, _ -> null })
    }
}
