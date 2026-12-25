package io.github.jvwageningen.ompremote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerUrlTest {
    @Test fun `plain http lan address`() {
        assertEquals(
            ServerTarget("http://192.168.1.20:8788"),
            ServerUrl.parse("http://192.168.1.20:8788")
        )
    }

    @Test fun `trailing slash and query dropped, path prefix kept`() {
        assertEquals(
            ServerTarget("https://example.com/omp"),
            ServerUrl.parse("https://example.com/omp/?x=1")
        )
    }

    @Test fun `pair link keeps code and load url re-adds fragment`() {
        val target = ServerUrl.parse("http://10.0.0.2:8788/#pair=ABC%20123")
        assertEquals(ServerTarget("http://10.0.0.2:8788", "ABC 123"), target)
        assertEquals("http://10.0.0.2:8788/#pair=ABC 123", target!!.loadUrl())
    }

    @Test fun `deep link with encoded url and code`() {
        val target = ServerUrl.parse(
            "omp-remote://pair?url=http%3A%2F%2F10.0.0.2%3A8788&code=XYZ"
        )
        assertEquals(ServerTarget("http://10.0.0.2:8788", "XYZ"), target)
    }

    @Test fun `rejects non http schemes credentials and garbage`() {
        assertNull(ServerUrl.parse("ftp://example.com"))
        assertNull(ServerUrl.parse("https://user:pass@example.com"))
        assertNull(ServerUrl.parse("not a url"))
        assertNull(ServerUrl.parse(""))
        assertNull(ServerUrl.parse(null))
        assertNull(ServerUrl.parse("omp-remote://other?url=http://example.com"))
    }

    @Test fun `same origin compares scheme host and effective port`() {
        assertTrue(ServerUrl.isSameOrigin("http://example.com:8788", "http://example.com:8788/x"))
        assertTrue(ServerUrl.isSameOrigin("https://example.com", "https://example.com:443/x"))
        assertTrue(!ServerUrl.isSameOrigin("http://example.com:8788", "http://example.com:9999/x"))
        assertTrue(!ServerUrl.isSameOrigin("http://example.com:8788", "https://example.com:8788/x"))
    }
}
