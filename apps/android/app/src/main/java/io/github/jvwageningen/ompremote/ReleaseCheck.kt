package io.github.jvwageningen.ompremote

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** A GitHub release newer than the running app, if one exists. */
data class ReleaseInfo(
    val version: String,
    val releaseUrl: String,
    /** Download URL of the signed APK asset, or null when the release has none. */
    val apkUrl: String?,
)

/**
 * Fetches and parses the GitHub Releases API for this repository.
 *
 * Pure parsing ([parseLatest]) is separate from the network fetch so
 * both can be unit-tested without a device or network. A 404 (no
 * releases published yet) is a normal "no update", not an error.
 */
object ReleaseCheck {
    const val LATEST_URL =
        "https://api.github.com/repos/JvWageningen/omp-remote/releases/latest"

    /** Fetch the latest release, or null when none exists / unreachable. */
    fun fetchLatest(): ReleaseInfo? = runCatching {
        val connection = (URL(LATEST_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 10_000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("User-Agent", "omp-remote-android")
        }
        try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) return null
            parseLatest(connection.inputStream.bufferedReader().readText())
        } finally {
            connection.disconnect()
        }
    }.getOrNull()

    /** Parse a `releases/latest` response body, or null when unusable. */
    fun parseLatest(json: String): ReleaseInfo? = runCatching {
        val root = JSONObject(json)
        val tag = root.getString("tag_name").trim().takeIf { it.isNotEmpty() } ?: return null
        val apkUrl = root.optJSONArray("assets")?.let { assets ->
            (0 until assets.length()).mapNotNull { assets.optJSONObject(it) }
                .firstOrNull { it.optString("name") == "omp-remote.apk" }
                ?: (0 until assets.length()).mapNotNull { assets.optJSONObject(it) }
                    .firstOrNull { it.optString("name").endsWith(".apk", ignoreCase = true) }
        }?.optString("browser_download_url")?.takeIf { it.isNotBlank() }
        ReleaseInfo(
            version = tag,
            releaseUrl = root.optString("html_url"),
            apkUrl = apkUrl,
        )
    }.getOrNull()
}
