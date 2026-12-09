package com.pocketcards.app

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.print.PrintAttributes
import android.print.PrintManager
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * The whole app: one screen hosting the Pocket Cards site, plus what a browser tab can't do:
 * the card follows the phone's tilt, Android's share sheet and print dialog, contacts and
 * downloads, shared links opening here, a proper back gesture, and an offline screen.
 */
class MainActivity : ComponentActivity() {
    private val base: Uri = Uri.parse(BuildConfig.BASE_URL)
    private val origin: String = base.scheme + "://" + base.authority

    private lateinit var webHost: FrameLayout
    private lateinit var notice: View
    private lateinit var noticeTitle: TextView
    private lateinit var noticeBody: TextView
    private lateinit var noticeAction: Button
    private var web: WebView? = null
    private lateinit var tilt: TiltSensor
    private lateinit var downloads: Downloads

    /** The first page has drawn (the launch screen stays up until then). */
    private var firstPaint = false
    private val launchedAt = SystemClock.uptimeMillis()
    /** The page asked for tilt; sensors only run while this is set and the app is in front. */
    private var tiltWanted = false
    /** Main-frame load failed: [notice] is showing and this is what to load on retry. */
    private var failedUrl: String? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var lastOverlayCount = 0
    private var lastOverlayBackAt = 0L

    private val pickFile = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        fileCallback?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        fileCallback = null
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            runOnUiThread { if (failedUrl != null) retry() }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        // Hold the launch screen until the page has something to show, but never for long.
        splash.setKeepOnScreenCondition { !firstPaint && SystemClock.uptimeMillis() - launchedAt < 2500 }

        setContentView(R.layout.activity_main)
        webHost = findViewById(R.id.web_host)
        notice = findViewById(R.id.notice)
        noticeTitle = findViewById(R.id.notice_title)
        noticeBody = findViewById(R.id.notice_body)
        noticeAction = findViewById(R.id.notice_action)

        // The page sits between the status bar and the navigation bar (or the keyboard).
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root)) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }

        // `adb shell am start ... --es tilt_sensor accel` (never in the release build).
        val accelOnly = BuildConfig.BUILD_TYPE != "release" && intent?.getStringExtra("tilt_sensor") == "accel"
        tilt = TiltSensor(this, { currentRotation() }, accelOnly) { x, y -> sendTilt(x, y) }
        downloads = Downloads(this, "PocketCardsAndroid/${BuildConfig.VERSION_NAME}")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = goBack()
        })

        if (!createWebView()) return
        val w = web ?: return
        if (savedInstanceState == null || w.restoreState(savedInstanceState) == null) {
            w.loadUrl(startUrl(intent))
        }
    }

    /** Where to start: a shared card link that opened the app, else the holder. */
    private fun startUrl(intent: Intent?): String {
        // The manifest only lets https://<site>/c/... in; check again, then use this build's server.
        val data = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data
        if (data != null && data.host.equals(base.host, ignoreCase = true) && data.path?.startsWith("/c/") == true) {
            // Same path on the server this build talks to.
            return base.buildUpon().encodedPath(data.encodedPath).encodedQuery(data.encodedQuery).build().toString()
        }
        return "$origin/holder"
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == Intent.ACTION_VIEW && intent.data != null) web?.loadUrl(startUrl(intent))
    }

    /* ------------------------------- web view ------------------------------- */

    /** False when this phone's WebView can't run the site; the update notice is then showing. */
    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): Boolean {
        val pkg = runCatching { WebViewCompat.getCurrentWebViewPackage(this) }.getOrNull()
        val major = pkg?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0
        val supported = major >= MIN_WEBVIEW &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        val w = if (supported) runCatching { WebView(this) }.getOrNull() else null
        if (w == null) {
            showUpdateNotice(pkg?.packageName)
            return false
        }
        web = w
        w.setBackgroundColor(Color.parseColor("#050506"))
        w.overScrollMode = View.OVER_SCROLL_NEVER
        w.isVerticalScrollBarEnabled = false
        w.isHorizontalScrollBarEnabled = false
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            setSupportZoom(false)
            // Respect the system font size, within what the layouts can take.
            textZoom = (resources.configuration.fontScale * 100).toInt().coerceIn(85, 130)
            userAgentString = "$userAgentString PocketCardsAndroid/${BuildConfig.VERSION_NAME}"
        }
        // The pages are dark already; never let the system recolour them.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(w.settings, false)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(w, false)
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        // Bridge for our own pages only (never other sites, never sub-frames).
        WebViewCompat.addWebMessageListener(w, "__pcHost", setOf(origin)) { _, message, _, isMainFrame, _ ->
            if (isMainFrame) message.data?.let { onPageMessage(it) }
        }
        WebViewCompat.addDocumentStartJavaScript(w, BRIDGE_SCRIPT, setOf(origin))

        w.webViewClient = Client()
        w.webChromeClient = Chrome()
        w.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            if (isOurs(Uri.parse(url))) downloads.start(url, contentDisposition, mimeType) else openOutside(Uri.parse(url))
        }
        webHost.addView(w, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        return true
    }

    private fun isOurs(uri: Uri): Boolean =
        (uri.scheme == "https" || uri.scheme == base.scheme) && uri.host.equals(base.host, ignoreCase = true) &&
            (uri.port == base.port || uri.scheme == "https" && base.scheme == "https")

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (isOurs(uri)) return false
            // Everything else (mail, phone, other sites) belongs to the app that handles it.
            if (request.isForMainFrame) openOutside(uri)
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            // A new document: its tilt listeners are gone until it asks again.
            setTilt(false)
        }

        override fun onPageCommitVisible(view: WebView, url: String?) {
            firstPaint = true
            if (failedUrl == null) hideNotice()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            firstPaint = true
            CookieManager.getInstance().flush()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                firstPaint = true
                failedUrl = request.url.toString()
                showConnectionNotice()
                return
            }
            // The page itself came from cache but its code could not be fetched: without it the
            // page stays on its placeholders forever and cannot report the problem itself.
            val path = request.url.path.orEmpty()
            val connection = error.errorCode in CONNECTION_ERRORS
            if (failedUrl == null && connection && isOurs(request.url) && path.startsWith("/_next/static/") && path.endsWith(".js")) {
                failedUrl = view.url ?: "$origin/holder"
                showConnectionNotice()
            }
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            // The page's process was killed (low memory) or crashed: rebuild it instead of dying.
            val url = view.url
            webHost.removeView(view)
            view.destroy()
            web = null
            setTilt(false)
            if (createWebView()) web?.loadUrl(url?.takeIf { isOurs(Uri.parse(it)) } ?: "$origin/holder")
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            val types = params.acceptTypes.filter { it.isNotBlank() }
            val mime = if (types.isEmpty() || types.all { it.startsWith("image/") || it.startsWith(".") }) "image/*" else "*/*"
            return try {
                pickFile.launch(mime)
                true
            } catch (e: ActivityNotFoundException) {
                fileCallback = null
                callback.onReceiveValue(null)
                true
            }
        }
    }

    /* ------------------------------ page → app ------------------------------ */

    private fun onPageMessage(raw: String) {
        val msg = runCatching { JSONObject(raw) }.getOrNull() ?: return
        when (msg.optString("t")) {
            "share" -> share(msg.optString("title"), msg.optString("text"), msg.optString("url"))
            "print" -> printPage()
            "haptic" -> haptic(msg.optString("kind"))
            "tilt" -> setTilt(msg.optBoolean("on"))
            // The page drew (from cache) but cannot reach the server: same notice as a failed load.
            "unreachable" -> if (failedUrl == null) {
                failedUrl = web?.url ?: "$origin/holder"
                showConnectionNotice()
            }
        }
    }

    private fun share(title: String, text: String, url: String) {
        val body = listOf(text, url).filter { it.isNotBlank() }.joinToString("\n")
        if (body.isBlank()) return
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, body)
        if (title.isNotBlank()) send.putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TITLE, title)
        startActivity(Intent.createChooser(send, title.ifBlank { getString(R.string.share_via) }))
    }

    private fun printPage() {
        val w = web ?: return
        val manager = getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return
        val name = getString(R.string.print_job)
        runCatching { manager.print(name, w.createPrintDocumentAdapter(name), PrintAttributes.Builder().build()) }
    }

    private fun haptic(kind: String) {
        val w = web ?: return
        val effect = when {
            kind == "success" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> HapticFeedbackConstants.CONFIRM
            kind == "warning" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> HapticFeedbackConstants.REJECT
            else -> HapticFeedbackConstants.CONTEXT_CLICK
        }
        w.performHapticFeedback(effect)
    }

    private fun openOutside(uri: Uri) {
        val scheme = uri.scheme?.lowercase()
        if (scheme !in OUTSIDE_SCHEMES) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show()
        }
    }

    /* --------------------------------- tilt --------------------------------- */

    private fun setTilt(on: Boolean) {
        tiltWanted = on
        if (on && hasWindowFocus()) {
            if (!tilt.start() && BuildConfig.DEBUG) Log.d(TAG, "no motion sensor on this device")
        } else {
            tilt.stop()
        }
    }

    private fun sendTilt(x: Float, y: Float) {
        // Kotlin prints floats with a dot in every locale, which is what JavaScript needs.
        web?.evaluateJavascript("window.__pcTilt&&window.__pcTilt(${round4(x)},${round4(y)})", null)
    }

    private fun round4(v: Float): Float = Math.round(v * 10000f) / 10000f

    @Suppress("DEPRECATION")
    private fun currentRotation(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) display?.rotation ?: 0 else windowManager.defaultDisplay.rotation

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        // Sensors off whenever the page isn't the thing being looked at.
        if (hasFocus && tiltWanted) tilt.start() else tilt.stop()
    }

    /* ------------------------------ back gesture ---------------------------- */

    private fun goBack() {
        val w = web
        if (w == null || failedUrl != null) {
            moveTaskToBack(true)
            return
        }
        w.evaluateJavascript(CLOSE_OVERLAY_SCRIPT) { result ->
            val open = result?.toIntOrNull() ?: 0
            val now = SystemClock.uptimeMillis()
            // If the same sheets are still open after we already asked them to close, stop asking.
            val stuck = open > 0 && open >= lastOverlayCount && now - lastOverlayBackAt < 1500
            lastOverlayCount = open
            lastOverlayBackAt = now
            if (open > 0 && !stuck) return@evaluateJavascript
            if (w.canGoBack()) w.goBack() else moveTaskToBack(true)
        }
    }

    /* -------------------------------- notices ------------------------------- */

    private fun isOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        return cm.activeNetwork != null
    }

    private fun showConnectionNotice() {
        val offline = !isOnline()
        noticeTitle.setText(if (offline) R.string.offline_title else R.string.unreachable_title)
        noticeBody.setText(if (offline) R.string.offline_body else R.string.unreachable_body)
        noticeAction.setText(R.string.try_again)
        noticeAction.setOnClickListener { retry() }
        notice.visibility = View.VISIBLE
        web?.visibility = View.INVISIBLE
    }

    private fun showUpdateNotice(webViewPackage: String?) {
        firstPaint = true
        noticeTitle.setText(R.string.update_title)
        noticeBody.setText(R.string.update_body)
        noticeAction.setText(R.string.update_action)
        noticeAction.setOnClickListener {
            val id = webViewPackage ?: "com.google.android.webview"
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$id")))
            } catch (e: ActivityNotFoundException) {
                openOutside(Uri.parse("https://play.google.com/store/apps/details?id=$id"))
            }
        }
        notice.visibility = View.VISIBLE
    }

    private fun hideNotice() {
        notice.visibility = View.GONE
        web?.visibility = View.VISIBLE
    }

    private fun retry() {
        val url = failedUrl ?: return
        failedUrl = null
        web?.loadUrl(url)
    }

    /* ------------------------------- lifecycle ------------------------------ */

    override fun onStart() {
        super.onStart()
        runCatching { (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).registerDefaultNetworkCallback(networkCallback) }
    }

    override fun onStop() {
        runCatching { (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(networkCallback) }
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        web?.onResume()
    }

    override fun onPause() {
        tilt.stop()
        web?.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web?.saveState(outState)
    }

    override fun onDestroy() {
        tilt.stop()
        web?.let {
            webHost.removeView(it)
            it.destroy()
        }
        web = null
        super.onDestroy()
    }

    private companion object {
        const val TAG = "PocketCards"
        /** Oldest Chromium the site's CSS and JavaScript run on. */
        const val MIN_WEBVIEW = 111
        val OUTSIDE_SCHEMES = setOf("http", "https", "mailto", "tel", "sms", "geo")
        /** Failures that mean "no route to the server", as opposed to a missing file. */
        val CONNECTION_ERRORS = setOf(
            WebViewClient.ERROR_CONNECT, WebViewClient.ERROR_HOST_LOOKUP, WebViewClient.ERROR_TIMEOUT,
            WebViewClient.ERROR_IO, WebViewClient.ERROR_PROXY_AUTHENTICATION,
        )
    }
}
