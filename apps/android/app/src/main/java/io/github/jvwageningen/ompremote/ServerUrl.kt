package io.github.jvwageningen.ompremote

import java.net.URI
import java.net.URLDecoder

/**
 * Parses and normalizes a server address entered by the user or carried by a
 * pairing link. Mirrors the web app's `location.origin` contract: the app is
 * served by the aggregator, so every API call (under `/auth`, `/push` and
 * `/pair`) and the `/client` WebSocket resolve against this origin. The
 * app therefore loads the aggregator's own PWA instead of bundling a copy,
 * which would break that binding and freeze the UI at install time.
 *
 * Accepted forms:
 * - `http://192.168.1.20:8788` / `https://omp.example.com` (a reverse-proxy
 *   path prefix such as `/omp` is preserved, as in the CLI's `httpBaseUrl`)
 * - a full pairing link: `<base>/#pair=<code>` — returns the base and the code
 * - a deep link: `omp-remote://pair?url=<base>&code=<code>` or
 *   `omp-remote://pair?url=<base>/#pair=<code>`
 *
 * Rejected: non-http(s) schemes, missing host, embedded credentials, and
 * non-URL input. Plain HTTP is accepted because the LAN default is plain
 * HTTP (see README); the E2E channel, not TLS, protects transcripts.
 */
data class ServerTarget(val baseUrl: String, val pairCode: String? = null)

object ServerUrl {
    private val PAIR_FRAGMENT = Regex("""^pair=(.+)$""")

    /** Parse [raw] into a [ServerTarget], or null when it is not usable. */
    fun parse(raw: String?): ServerTarget? {
        val input = raw?.trim().orEmpty()
        if (input.isEmpty()) return null
        return if (input.startsWith("omp-remote://", ignoreCase = true)) {
            parseDeepLink(input)
        } else {
            parseHttp(input)
        }
    }

    /** True when [url] is on the same scheme/host/port as [baseUrl]. */
    fun isSameOrigin(baseUrl: String, url: String): Boolean {
        val base = runCatching { URI(baseUrl) }.getOrNull() ?: return false
        val other = runCatching { URI(url) }.getOrNull() ?: return false
        return base.scheme?.equals(other.scheme, ignoreCase = true) == true &&
            base.host?.equals(other.host, ignoreCase = true) == true &&
            effectivePort(base) == effectivePort(other)
    }

    private fun parseDeepLink(raw: String): ServerTarget? {
        val uri = runCatching { URI(raw) }.getOrNull() ?: return null
        if (!uri.host.equals("pair", ignoreCase = true)) return null
        val params = uri.query.orEmpty().split("&").filter { it.isNotEmpty() }
            .mapNotNull {
                val (key, value) = it.split("=", limit = 2)
                    .let { parts -> parts[0] to (parts.getOrNull(1) ?: "") }
                runCatching { key.decodeQuery() to value.decodeQuery() }.getOrNull()
            }.toMap()
        val url = params["url"] ?: params["server"] ?: return null
        val nested = parseHttp(url) ?: return null
        return ServerTarget(nested.baseUrl, params["code"] ?: nested.pairCode)
    }

    private fun parseHttp(raw: String): ServerTarget? {
        val uri = runCatching { URI(raw) }.getOrNull() ?: return null
        if (uri.scheme !in setOf("http", "https")) return null
        val host = uri.host?.lowercase().orEmpty()
        if (host.isEmpty() || uri.userInfo != null) return null
        val portPart = if (uri.port >= 0) ":${uri.port}" else ""
        val path = uri.path?.trimEnd('/').orEmpty()
        val base = "${uri.scheme}://$host$portPart$path"
        val pairCode = uri.fragment?.let { fragment ->
            PAIR_FRAGMENT.matchEntire(fragment)?.groupValues?.get(1)?.trim()
                ?.takeIf { it.isNotEmpty() }
        }
        return ServerTarget(base, pairCode)
    }

    private fun effectivePort(uri: URI): Int = when (uri.port) {
        -1 -> if (uri.scheme.equals("https", ignoreCase = true)) 443 else 80
        else -> uri.port
    }

    private fun String.decodeQuery(): String =
        URLDecoder.decode(this, Charsets.UTF_8.name())
}

/** URL to load: the base, plus `#pair=<code>` when pairing from a link. */
fun ServerTarget.loadUrl(): String =
    if (pairCode.isNullOrEmpty()) baseUrl else "$baseUrl/#pair=${pairCode}"
