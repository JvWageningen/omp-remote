package io.github.jvwageningen.ompremote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VersionTest {
    @Test
    fun newerPatchMinorAndMajorWin() {
        assertTrue(Version.isNewer("0.5.3", "0.5.2"))
        assertTrue(Version.isNewer("0.6.0", "0.5.9"))
        assertTrue(Version.isNewer("1.0.0", "0.9.9"))
        assertTrue(Version.isNewer("v0.6.0", "0.5.2"))
    }

    @Test
    fun equalOrOlderIsNotNewer() {
        assertFalse(Version.isNewer("0.5.2", "0.5.2"))
        assertFalse(Version.isNewer("0.5.2", "0.5.3"))
        assertFalse(Version.isNewer("0.5", "0.5.2"))
    }

    @Test
    fun releaseOutranksPrerelease() {
        assertTrue(Version.isNewer("1.0.0", "1.0.0-rc.1"))
        assertFalse(Version.isNewer("1.0.0-rc.1", "1.0.0"))
        assertTrue(Version.isNewer("1.0.0-rc.2", "1.0.0-rc.1"))
        assertTrue(Version.isNewer("1.0.0-alpha", "1.0.0-1"))
    }

    @Test
    fun buildMetadataIgnored() {
        assertEquals(0, Version.compare("0.5.2+build.1", "0.5.2"))
    }
}
