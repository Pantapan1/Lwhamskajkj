package com.renpocket.studio

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.Charset

/**
 * Pure Kotlin binary AndroidManifest.xml (AXML) StringPool patcher.
 * Rebuilds the string pool with updated offsets & 4-byte padding so Cyrillic game
 * titles and arbitrary packageId lengths remain completely valid.
 */
object AxmlPatcher {
    private const val CHUNK_AXML_FILE = 0x00080003
    private const val CHUNK_STRING_POOL = 0x001C0001
    private const val UTF8_FLAG = 0x00000100

    fun patchManifest(raw: ByteArray, replacements: Map<String, String>): ByteArray {
        val buf = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN)
        val magic = buf.getInt(0)
        if (magic != CHUNK_AXML_FILE) return raw

        val spOffset = 8
        val spType = buf.getInt(spOffset)
        if (spType != CHUNK_STRING_POOL) return raw

        val spHeaderSize = buf.getShort(spOffset + 2).toInt() and 0xFFFF
        val spChunkSize = buf.getInt(spOffset + 4)
        val stringCount = buf.getInt(spOffset + 8)
        val styleCount = buf.getInt(spOffset + 12)
        val flags = buf.getInt(spOffset + 16)
        val stringsStart = buf.getInt(spOffset + 20)
        val stylesStart = buf.getInt(spOffset + 24)
        val isUtf8 = (flags and UTF8_FLAG) != 0

        val offsetsBase = spOffset + spHeaderSize
        val strDataBase = spOffset + stringsStart
        val strings = MutableList(stringCount) { i ->
            val relOff = buf.getInt(offsetsBase + i * 4)
            readString(raw, strDataBase + relOff, isUtf8)
        }

        var changed = false
        for (i in strings.indices) {
            val orig = strings[i]
            val rep = replacements[orig]
            if (rep != null && rep != orig) {
                strings[i] = rep
                changed = true
            }
        }
        if (!changed) return raw

        // Encode updated string bytes (preserving original UTF-8 or UTF-16LE encoding)
        val encodedList = ArrayList<ByteArray>(stringCount)
        val newOffsets = IntArray(stringCount)
        var cursor = 0
        for (i in strings.indices) {
            newOffsets[i] = cursor
            val enc = if (isUtf8) encodeUtf8String(strings[i]) else encodeUtf16String(strings[i])
            encodedList.add(enc)
            cursor += enc.size
        }

        val paddedStringsLen = (cursor + 3) and 3.inv()
        val padBytes = paddedStringsLen - cursor

        val styleBytes = if (styleCount > 0 && stylesStart > 0) {
            val sStart = spOffset + stylesStart
            val sEnd = spOffset + spChunkSize
            raw.copyOfRange(sStart, sEnd)
        } else ByteArray(0)

        val newStringsStart = spHeaderSize + stringCount * 4 + styleCount * 4
        val newStylesStart = if (styleCount > 0) newStringsStart + paddedStringsLen else 0
        val newSpChunkSize = newStringsStart + paddedStringsLen + styleBytes.size
        val tailStart = spOffset + spChunkSize
        val tail = raw.copyOfRange(tailStart, raw.size)
        val newTotalSize = 8 + newSpChunkSize + tail.size

        val out = ByteBuffer.allocate(newTotalSize).order(ByteOrder.LITTLE_ENDIAN)
        out.putInt(CHUNK_AXML_FILE)
        out.putInt(newTotalSize)

        // String pool header
        out.putInt(CHUNK_STRING_POOL)
        out.putInt(newSpChunkSize)
        out.putInt(stringCount)
        out.putInt(styleCount)
        out.putInt(flags)
        out.putInt(newStringsStart)
        out.putInt(newStylesStart)

        // Offsets table
        for (off in newOffsets) out.putInt(off)
        if (styleCount > 0) {
            val styleOffsetsBase = offsetsBase + stringCount * 4
            for (i in 0 until styleCount) out.putInt(buf.getInt(styleOffsetsBase + i * 4))
        }

        // String payloads + alignment pad
        for (b in encodedList) out.put(b)
        for (i in 0 until padBytes) out.put(0.toByte())
        if (styleBytes.isNotEmpty()) out.put(styleBytes)

        // Remaining XML chunks untouched
        out.put(tail)
        return out.array()
    }

    private fun readString(data: ByteArray, offset: Int, isUtf8: Boolean): String {
        return if (isUtf8) {
            var pos = offset
            val (_, u16Step) = readLen8(data, pos)
            pos += u16Step
            val (byteLen, bStep) = readLen8(data, pos)
            pos += bStep
            String(data, pos, byteLen, Charsets.UTF_8)
        } else {
            val (charLen, step) = readLen16(data, offset)
            String(data, offset + step, charLen * 2, Charset.forName("UTF-16LE"))
        }
    }

    private fun readLen8(data: ByteArray, offset: Int): Pair<Int, Int> {
        val first = data[offset].toInt() and 0xFF
        return if ((first and 0x80) != 0) {
            val second = data[offset + 1].toInt() and 0xFF
            (((first and 0x7F) shl 8) or second) to 2
        } else first to 1
    }

    private fun readLen16(data: ByteArray, offset: Int): Pair<Int, Int> {
        val first = (data[offset].toInt() and 0xFF) or ((data[offset + 1].toInt() and 0xFF) shl 8)
        return if ((first and 0x8000) != 0) {
            val second = (data[offset + 2].toInt() and 0xFF) or ((data[offset + 3].toInt() and 0xFF) shl 8)
            (((first and 0x7FFF) shl 16) or second) to 4
        } else first to 2
    }

    private fun encodeLen8(len: Int): ByteArray =
        if (len >= 0x80) byteArrayOf(((len ushr 8) or 0x80).toByte(), (len and 0xFF).toByte())
        else byteArrayOf(len.toByte())

    private fun encodeLen16(len: Int): ByteArray {
        return if (len >= 0x8000) {
            val hi = (len ushr 16) or 0x8000
            val lo = len and 0xFFFF
            byteArrayOf((hi and 0xFF).toByte(), (hi ushr 8).toByte(), (lo and 0xFF).toByte(), (lo ushr 8).toByte())
        } else {
            byteArrayOf((len and 0xFF).toByte(), (len ushr 8).toByte())
        }
    }

    private fun encodeUtf8String(s: String): ByteArray {
        val utf8 = s.toByteArray(Charsets.UTF_8)
        val cLen = encodeLen8(s.length)
        val bLen = encodeLen8(utf8.size)
        return cLen + bLen + utf8 + byteArrayOf(0)
    }

    private fun encodeUtf16String(s: String): ByteArray {
        val utf16 = s.toByteArray(Charset.forName("UTF-16LE"))
        val cLen = encodeLen16(s.length)
        return cLen + utf16 + byteArrayOf(0, 0)
    }
}
