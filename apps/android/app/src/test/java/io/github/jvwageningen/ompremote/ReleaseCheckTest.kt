package io.github.jvwageningen.ompremote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReleaseCheckTest {
    @Test
    fun parsesLatestReleaseWithApkAsset() {
        val release = ReleaseCheck.parseLatest(
            """
            {"tag_name": "v0.6.0", "html_url": "https://github.com/JvWageningen/omp-remote/releases/tag/v0.6.0",
             "assets": [{"name": "omp-remote.apk",
                         "browser_download_url": "https://example.invalid/omp-remote.apk"}]}
            """.trimIndent(),
        )
        assertEquals("v0.6.0", release?.version)
        assertEquals("https://example.invalid/omp-remote.apk", release?.apkUrl)
        assertTrue(Version.isNewer(release!!.version, "0.5.2"))
    }

    @Test
    fun fallsBackToAnyApkAsset() {
        val release = ReleaseCheck.parseLatest(
            """{"tag_name": "v0.6.0", "assets": [{"name": "app-release.apk",
                "browser_download_url": "https://example.invalid/app-release.apk"}]}""",
        )
        assertEquals("https://example.invalid/app-release.apk", release?.apkUrl)
    }

    @Test
    fun releaseWithoutApkOffersNoDownload() {
        val release = ReleaseCheck.parseLatest(
            """{"tag_name": "v0.6.0", "html_url": "https://example.invalid/r", "assets": []}""",
        )
        assertEquals("v0.6.0", release?.version)
        assertNull(release?.apkUrl)
    }

    @Test
    fun malformedJsonIsNull() {
        assertNull(ReleaseCheck.parseLatest("not json"))
        assertNull(ReleaseCheck.parseLatest("{}"))
    }
}
