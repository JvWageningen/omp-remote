package io.github.jvwageningen.ompremote

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.net.http.SslError
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebStorage
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import android.app.Activity

/**
 * Single-activity shell for the PWA the aggregator serves.
 *
 * The web app (`apps/web`) is the whole client: sign-in, pairing, the
 * `/client` WebSocket, E2E sealing, push enrolment and settings all live
 * there, and every request resolves against `location.origin`. This shell
 * therefore loads the aggregator's own page, so a web deploy reaches
 * installed apps with no APK update. It only supplies what a browser tab
 * does not: an installable launcher entry, a saved server address,
 * a file chooser for attachments, camera/mic permission, Back handling,
 * and a retry screen when the server is unreachable.
 *
 * No native push or passkey code is added: push is Web Push via the page's
 * service worker, and passkeys are gated by the page's `capabilities()`
 * on `isSecureContext` — the same behaviour as opening the PWA in Chrome.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var onboarding: View
    private lateinit var errorView: View
    private lateinit var serverInput: EditText
    private lateinit var errorText: TextView

    private var serverBase: String? = null
    private var fileCallback: android.webkit.ValueCallback<Array<Uri>?>? = null
    private var pendingPermission: PermissionRequest? = null
    private var updateManager: UpdateManager? = null

    private val prefs by lazy {
        getSharedPreferences(PREFS, MODE_PRIVATE)
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        when (requestCode) {
            REQ_FILE_CHOOSER -> {
                val callback = fileCallback
                fileCallback = null
                if (callback != null) {
                    callback.onReceiveValue(
                        if (resultCode != RESULT_OK || data == null) null
                        else if (data.clipData != null) (0 until data.clipData!!.itemCount)
                            .map { data.clipData!!.getItemAt(it).uri }.toTypedArray()
                        else data.data?.let { arrayOf(it) }
                    )
                }
            }
            REQ_PERMISSIONS -> {
                val request = pendingPermission ?: return
                pendingPermission = null
                val resources = request.getResources().filter { resource ->
                    val permission = when (resource) {
                        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
                        else -> null
                    }
                    permission != null &&
                        checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
                }
                if (resources.isEmpty()) request.deny() else request.grant(resources.toTypedArray())
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        onboarding = findViewById(R.id.onboarding)
        errorView = findViewById(R.id.error)
        webView = findViewById(R.id.webView)
        serverInput = findViewById(R.id.server_input)
        errorText = findViewById(R.id.error_text)

        configureWebView()
        findViewById<Button>(R.id.connect).setOnClickListener { connectFromInput() }
        findViewById<Button>(R.id.retry).setOnClickListener {
            serverBase?.let { webView.loadUrl(it) }
        }

        updateManager = UpdateManager(this, BuildConfig.VERSION_NAME)
        updateManager?.check(manual = false)
        val saved = prefs.getString(KEY_SERVER, null)
        if (saved != null) {
            serverInput.setText(saved)
            showWebView()
            webView.loadUrl(saved)
        } else {
            showOnboarding()
        }
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.main, menu)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        return when (item.itemId) {
            R.id.action_change_server -> {
                webView.stopLoading()
                showOnboarding()
                true
            }
            R.id.action_check_updates -> {
                updateManager?.check(manual = true)
                true
            }
            R.id.action_reload -> {
                webView.reload()
                true
            }
            R.id.action_clear_data -> {
                WebStorage.getInstance().deleteAllData()
                CookieManager.getInstance().removeAllCookies(null)
                webView.clearCache(true)
                prefs.edit().remove(KEY_SERVER).apply()
                webView.stopLoading()
                showOnboarding()
                Toast.makeText(this, R.string.data_cleared, Toast.LENGTH_SHORT).show()
                true
            }
            else -> super.onOptionsItemSelected(item)
        }
    }

    override fun onBackPressed() {
        if (::webView.isInitialized && webView.visibility == View.VISIBLE &&
            webView.canGoBack()
        ) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    @Suppress("DEPRECATION")
    override fun onRequestPermissionsResult(
        requestCode: Int, permissions: Array<out String>, grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == UpdateManager.REQ_INSTALL_PERMISSION) {
            updateManager?.onInstallPermissionResult(
                grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED,
            )
        }
    }

    override fun onDestroy() {
        updateManager?.unregister()
        updateManager = null
        webView.destroy()
        super.onDestroy()
    }

    /** Deep link `omp-remote://pair?url=…&code=…`, or any `#pair=` URL. */
    private fun handleIntent(intent: Intent) {
        val data = intent.data ?: return
        if (data.scheme.equals("omp-remote", ignoreCase = true) ||
            data.fragment?.startsWith("pair=") == true ||
            data.toString().contains("#pair=")
        ) {
            val target = ServerUrl.parse(data.toString()) ?: return
            prefs.edit().putString(KEY_SERVER, target.baseUrl).apply()
            serverInput.setText(target.baseUrl)
            serverBase = target.baseUrl
            showWebView()
            webView.loadUrl(target.loadUrl())
        }
    }

    private fun connectFromInput() {
        val target = ServerUrl.parse(serverInput.text.toString())
        if (target == null) {
            Toast.makeText(this, R.string.invalid_server, Toast.LENGTH_LONG).show()
            return
        }
        prefs.edit().putString(KEY_SERVER, target.baseUrl).apply()
        serverBase = target.baseUrl
        showWebView()
        webView.loadUrl(target.loadUrl())
    }

    private fun showOnboarding() {
        onboarding.visibility = View.VISIBLE
        errorView.visibility = View.GONE
        webView.visibility = View.GONE
    }

    private fun showWebView() {
        onboarding.visibility = View.GONE
        errorView.visibility = View.GONE
        webView.visibility = View.VISIBLE
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.setSupportZoom(false)
        settings.javaScriptCanOpenWindowsAutomatically = true

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: android.webkit.ValueCallback<Array<Uri>?>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                fileCallback = filePathCallback
                val intent = fileChooserParams.createIntent().apply {
                    putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("*/*"))
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                return try {
                    startActivityForResult(intent, REQ_FILE_CHOOSER)
                    true
                } catch (e: android.content.ActivityNotFoundException) {
                    fileCallback = null
                    filePathCallback.onReceiveValue(null)
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                val needed = request.getResources().filter {
                    it == PermissionRequest.RESOURCE_VIDEO_CAPTURE ||
                        it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
                }.map {
                    if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) {
                        Manifest.permission.CAMERA
                    } else {
                        Manifest.permission.RECORD_AUDIO
                    }
                }.distinct()
                if (needed.isEmpty() ||
                    needed.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
                ) {
                    if (needed.isNotEmpty()) request.grant(request.getResources()) else request.deny()
                    return
                }
                pendingPermission = request
                @Suppress("DEPRECATION")
                requestPermissions(needed.toTypedArray(), REQ_PERMISSIONS)
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url?.toString() ?: return false
                val base = serverBase ?: return false
                if (ServerUrl.isSameOrigin(base, url)) return false // load in WebView
                if (url.startsWith("http://", true) || url.startsWith("https://", true)) {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    return true
                }
                return true // mailto:, tel:, etc. stay out of the WebView
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                if (errorView.visibility == View.VISIBLE) errorView.visibility = View.GONE
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: android.webkit.WebResourceError
            ) {
                if (!request.isForMainFrame) return
                errorText.text = getString(R.string.error_unreachable, error.description ?: "")
                errorView.visibility = View.VISIBLE
            }

            // Never bypass TLS errors: a compromised HTTPS origin would
            // defeat the E2E channel's transport assumptions.
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                handler.cancel()
            }
        }
    }

    companion object {
        private const val PREFS = "omp_remote"
        private const val KEY_SERVER = "server_url"
        private const val REQ_FILE_CHOOSER = 1
        private const val REQ_PERMISSIONS = 2
    }
}
