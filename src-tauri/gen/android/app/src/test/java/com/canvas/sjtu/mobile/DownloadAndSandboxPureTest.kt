package com.canvas.sjtu.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class DownloadAndSandboxPureTest {
    @Test fun sanitizeStripsPathTraversalAndBackslashes() {
        assertEquals("b.zip", sanitizeExportFileName("../a/b.zip"))
        assertEquals("b.zip", sanitizeExportFileName("..\\..\\out\\b.zip"))
        assertEquals("my_file.zip", sanitizeExportFileName("my:file.zip"))
        assertEquals("_hidden.txt", sanitizeExportFileName(".hidden.txt"))
        assertFalse(sanitizeExportFileName("../..././x.txt").contains('/'))
        assertFalse(sanitizeExportFileName("../..././x.txt").contains('\\'))
    }

    @Test fun sanitizeHandlesControlCharsAndLengthLimit() {
        assertEquals("ab__c.txt", sanitizeExportFileName("ab\u0000\nc.txt"))
        assertEquals("name.txt", sanitizeExportFileName("clean\u0000\u001F/name.txt"))
        val longName = "报告".repeat(90) + ".zip"
        val sanitized = sanitizeExportFileName(longName)
        assertTrue(sanitized.length <= 120)
        assertTrue(sanitized.endsWith(".zip"))
        assertEquals("导出文件", sanitizeExportFileName("///"))
        assertEquals("导出文件", sanitizeExportFileName("   .  "))
    }

    @Test fun downloadTargetAllowsWritableDirsAndRejectsReadonlyAndTraversal() {
        assertEquals("work" to "work/downloads", validateDownloadTargetPath("/workspace/work/downloads"))
        assertEquals("work" to "work/downloads", validateDownloadTargetPath("/workspace/work/downloads/"))
        assertEquals("out" to "pkg", validateDownloadTargetPath("/workspace/out/pkg"))
        assertEquals("out" to "", validateDownloadTargetPath("/workspace/out"))
        assertEquals("work" to "work/pkg", validateDownloadTargetPath("/work/work/pkg"))

        for (bad in listOf(
            "/workspace/downloads",
            "/workspace/downloads/a.srt",
            "/workspace/imported/x",
            "/workspace/linked/clip/a.txt",
            "/workspace/../escape",
            "/workspace/work/../downloads/x",
            "/workspace/work/.hidden",
            "/work/downloads",
            "/in/downloads/a.srt",
            "/etc/passwd",
        )) {
            try {
                validateDownloadTargetPath(bad)
                fail("Expected rejection for $bad")
            } catch (_: IllegalArgumentException) {
                // expected
            }
        }
    }

    @Test fun extractFileNameFromUrlsAndMime() {
        assertEquals("notes.zip", downloadFileNameFromUrl("https://example.com/files/notes.zip?token=abc#frag", 0))
        assertEquals("第1讲字幕.srt", downloadFileNameFromUrl("https://example.com/media/%E7%AC%AC1%E8%AE%B2%E5%AD%97%E5%B9%95.srt?x=1", 0))
        assertEquals("stream", downloadFileNameFromUrl("https://example.com/api/stream", 0))
        assertEquals("stream.mp4", downloadFileNameFromUrl("https://example.com/media/stream", 1, "video/mp4; charset=utf-8"))
        assertEquals("download_3.pdf", downloadFileNameFromUrl("https://example.com/", 2, "application/pdf"))
        assertEquals("b.zip", downloadFileNameFromUrl("https://example.com/media/a/b.zip", 0))
    }

    @Test fun uniqueBatchNamesAvoidDuplicatesWithinBatch() {
        val used = HashSet<String>()
        assertEquals("a.zip", uniqueBatchFileName("a.zip", used))
        assertEquals("a (1).zip", uniqueBatchFileName("a.zip", used))
        assertEquals("A (2).ZIP", uniqueBatchFileName("A.ZIP", used))
    }
}
