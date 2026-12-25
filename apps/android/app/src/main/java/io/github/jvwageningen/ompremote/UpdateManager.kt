package io.github.jvwageningen.ompremote

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Environment
import android.widget.Toast
import androidx.core.content.FileProvider

/**
 * Automatic and manual update checks against GitHub Releases.
 *
 * The check compares the latest release tag with
 * [BuildConfig.VERSION_NAME]. When a newer release carries a signed
 * `omp-remote.apk` asset, the user can download it and open the system
 * installer from here; Android still shows its own install confirmation
 * (and requires `REQUEST_INSTALL_PACKAGES`), so this never installs
 * silently. Releases without an APK asset only offer the release page.
 *
 * Automatic checks run at most once a day and fail silently (no
 * release yet, offline, or API error). Manual checks report the result.
 */
class UpdateManager(
    private val activity: Activity,
    private val currentVersion: String,
) {
    private val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private var pendingRelease: ReleaseInfo? = null
    private var pendingDownloadId: Long? = null

    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != DownloadManager.ACTION_DOWNLOAD_COMPLETE) return
            val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1)
            if (id != pendingDownloadId) return
            pendingDownloadId = null
            launchInstaller()
        }
    }

    init {
        activity.registerReceiver(
            downloadReceiver,
            IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            Context.RECEIVER_EXPORTED,
        )
    }

    fun unregister() = activity.unregisterReceiver(downloadReceiver)

    /** Check for an update; automatic checks respect the daily throttle. */
    fun check(manual: Boolean) {
        if (!manual && !dueForAutoCheck()) return
        Thread {
            val release = ReleaseCheck.fetchLatest()
            activity.runOnUiThread {
                prefs.edit().putLong(KEY_LAST_CHECK, System.currentTimeMillis()).apply()
                if (release == null) {
                    if (manual) toast(R.string.update_check_failed)
                    return@runOnUiThread
                }
                if (!Version.isNewer(release.version, currentVersion)) {
                    if (manual) toast(R.string.update_up_to_date)
                    return@runOnUiThread
                }
                showUpdateDialog(release)
            }
        }.start()
    }

    private fun dueForAutoCheck(): Boolean =
        System.currentTimeMillis() - prefs.getLong(KEY_LAST_CHECK, 0) >= AUTO_CHECK_INTERVAL_MS

    private fun showUpdateDialog(release: ReleaseInfo) {
        pendingRelease = release
        val dialog = AlertDialog.Builder(activity)
            .setTitle(activity.getString(R.string.update_available, release.version))
            .setMessage(activity.getString(R.string.update_message, release.version))
            .setNegativeButton(R.string.update_later) { _, _ -> pendingRelease = null }
        if (release.apkUrl != null) {
            dialog.setPositiveButton(R.string.update_download) { _, _ -> startDownload(release) }
        } else {
            dialog.setPositiveButton(R.string.update_view_release) { _, _ ->
                openReleasePage(release.releaseUrl)
            }
            dialog.setNeutralButton(R.string.update_later) { _, _ -> }
        }
        dialog.show()
    }

    private fun startDownload(release: ReleaseInfo) {
        val apkUrl = release.apkUrl ?: run { openReleasePage(release.releaseUrl); return }
        if (activity.packageManager.canRequestPackageInstalls()) {
            enqueueDownload(apkUrl, release.version)
        } else {
            pendingRelease = release
            @Suppress("DEPRECATION")
            activity.requestPermissions(
                arrayOf(Manifest.permission.REQUEST_INSTALL_PACKAGES),
                REQ_INSTALL_PERMISSION,
            )
        }
    }

    /** Result of the install-permission prompt; continue or fall back to the release page. */
    fun onInstallPermissionResult(granted: Boolean) {
        val release = pendingRelease ?: return
        pendingRelease = null
        if (granted) {
            release.apkUrl?.let { enqueueDownload(it, release.version) }
        } else {
            toast(R.string.update_install_denied)
            openReleasePage(release.releaseUrl)
        }
    }

    private fun enqueueDownload(apkUrl: String, version: String) {
        val filename = "omp-remote-${version.trimStart('v')}.apk"
        val request = DownloadManager.Request(Uri.parse(apkUrl)).apply {
            setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, filename)
            setMimeType("application/vnd.android.package-archive")
            setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            setTitle(activity.getString(R.string.update_downloading, version))
        }
        pendingDownloadId = (activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager)
            .enqueue(request)
    }

    private fun launchInstaller() {
        val dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: return
        val apk = dir.listFiles { file -> file.extension.equals("apk", ignoreCase = true) }
            ?.maxByOrNull { it.lastModified() } ?: run { toast(R.string.update_download_failed); return }
        val uri = FileProvider.getUriForFile(
            activity, "${activity.packageName}.fileprovider", apk,
        )
        activity.startActivity(Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        })
    }

    private fun openReleasePage(url: String) {
        if (url.isBlank()) return
        activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    }

    private fun toast(resId: Int) =
        Toast.makeText(activity, resId, Toast.LENGTH_SHORT).show()

    companion object {
        const val REQ_INSTALL_PERMISSION = 3
        private const val PREFS = "omp_remote"
        private const val KEY_LAST_CHECK = "last_update_check"
        private const val AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000L
    }
}
