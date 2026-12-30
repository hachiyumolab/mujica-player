package com.hachiyumolab.mujica

import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ReadingsTest {
    private val shared = File("../../desktop/src")
    private val cases = JSONObject(File(shared, "readingCases.json").readText()) // デスクトップの readings.test.ts と共通
    private fun lines(name: String) = File(shared, "readings/$name.txt").readLines().asSequence()
    private fun pairs(key: String) = cases.getJSONArray(key).let { all -> List(all.length()) { all.getJSONArray(it).let { p -> p.getString(0) to p.getString(1) } } }
    private fun <T> JSONArray.list(at: JSONArray.(Int) -> T) = List(length()) { at(it) }

    @After
    fun forget() {
        readingTables = null
    }

    @Test
    fun namesAreFoundByKanjiReadingsAndKatakanaEnglish() {
        assertFalse(nameMatches("雨音", "あめおと")) // 表を読み込む前は、書いてある文字だけで比べる
        readingTables = ReadingTables(lines("kanji"), lines("english"), lines("sounds"))
        for ((name, query) in pairs("match")) assertTrue("$query で $name", nameMatches(name, query))
        for ((name, query) in pairs("miss")) assertFalse("$query で $name", nameMatches(name, query))
        val rank = cases.getJSONObject("rank")
        assertEquals(rank.getJSONArray("ranks").list { getInt(it) }, rank.getJSONArray("names").list { getString(it) }.map { nameRank(it, rank.getString("query")) })
    }
}
