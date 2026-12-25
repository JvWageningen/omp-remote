package io.github.jvwageningen.ompremote

/**
 * Minimal semver comparison for release tags (`v0.6.0`, `0.6.0-rc.1`).
 *
 * Only the numeric core and prerelease ordering matter for update
 * prompts: a release outranks its prereleases, and prerelease segments
 * compare numerically when both are numeric, else lexically. Build
 * metadata (`+build`) is ignored.
 */
object Version {
    /** True when [candidate] is strictly newer than [current]. */
    fun isNewer(candidate: String, current: String): Boolean =
        compare(candidate, current) > 0

    /** Negative when [a] < [b], zero when equal, positive when [a] > [b]. */
    fun compare(a: String, b: String): Int {
        val (aCore, aPre) = split(a)
        val (bCore, bPre) = split(b)
        val coreCmp = compareCore(aCore, bCore)
        if (coreCmp != 0) return coreCmp
        if (aPre.isEmpty() && bPre.isEmpty()) return 0
        if (aPre.isEmpty()) return 1 // release > prerelease
        if (bPre.isEmpty()) return -1
        return comparePrerelease(aPre, bPre)
    }

    private fun split(raw: String): Pair<List<Int>, List<String>> {
        val core = raw.trim().removePrefix("v").removePrefix("V")
            .substringBefore('+').substringBefore('-')
        val numbers = core.split('.').mapNotNull { it.toIntOrNull() }
        val pre = raw.trim().removePrefix("v").removePrefix("V")
            .substringBefore('+').substringAfter('-', "")
            .takeIf { it.isNotEmpty() }?.split('.') ?: emptyList()
        return numbers to pre
    }

    private fun compareCore(a: List<Int>, b: List<Int>): Int {
        for (i in 0 until maxOf(a.size, b.size)) {
            val cmp = (a.getOrNull(i) ?: 0) - (b.getOrNull(i) ?: 0)
            if (cmp != 0) return cmp
        }
        return 0
    }

    private fun comparePrerelease(a: List<String>, b: List<String>): Int {
        for (i in 0 until maxOf(a.size, b.size)) {
            val x = a.getOrNull(i) ?: return -1 // shorter list is earlier
            val y = b.getOrNull(i) ?: return 1
            val xn = x.toIntOrNull()
            val yn = y.toIntOrNull()
            val cmp = when {
                xn != null && yn != null -> xn - yn
                xn != null -> -1 // numeric < alphanumeric
                yn != null -> 1
                else -> x.compareTo(y)
            }
            if (cmp != 0) return cmp
        }
        return 0
    }
}
