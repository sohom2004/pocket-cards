package com.pocketcards.app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Files the pages offer for download (a contact card, a QR image). A contact opens straight
 * in the phone's contacts app; anything else is saved to Downloads. No storage permission is
 * needed for either.
 */
class Downloads(private val activity: Activity, private val userAgent: String) {

    fun start(url: String, contentDisposition: String?, mimeType: String?) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            toast(R.string.download_failed)
            return
        }
        val cookies = CookieManager.getInstance().getCookie(url)
        thread(name = "pc-download") {
            try {
                val conn = URL(url).openConnection() as HttpURLConnection
                conn.connectTimeout = 15_000
                conn.readTimeout = 30_000
                conn.instanceFollowRedirects = false // never forward the session cookie to another host
                conn.setRequestProperty("User-Agent", userAgent)
                if (!cookies.isNullOrEmpty()) conn.setRequestProperty("Cookie", cookies)
                try {
                    if (conn.responseCode !in 200..299) error("HTTP ${conn.responseCode}")
                    val type = (conn.contentType ?: mimeType ?: "application/octet-stream").substringBefore(';').trim().lowercase()
                    val disposition = conn.getHeaderField("Content-Disposition") ?: contentDisposition
                    val name = safeName(URLUtil.guessFileName(url, disposition, type), type)
                    val dir = File(activity.cacheDir, "shared").apply { mkdirs() }
                    dir.listFiles()?.forEach { it.delete() } // keep only the latest file around
                    val file = File(dir, name)
                    conn.inputStream.use { input -> file.outputStream().use { input.copyTo(it) } }
                    if (file.length() > MAX_BYTES) error("too large")
                    activity.runOnUiThread { deliver(file, type) }
                } finally {
                    conn.disconnect()
                }
            } catch (e: Exception) {
                activity.runOnUiThread { toast(R.string.download_failed) }
            }
        }
    }

    private fun safeName(guessed: String, type: String): String {
        var name = guessed.replace(Regex("[^A-Za-z0-9._ -]"), "_").trim().take(80).ifEmpty { "pocket-card" }
        // The server's file type decides the extension, not the link.
        val ext = when {
            type.contains("vcard") -> "vcf"
            type == "image/png" -> "png"
            type == "image/svg+xml" -> "svg"
            type == "image/jpeg" -> "jpg"
            type == "image/webp" -> "webp"
            else -> null
        }
        if (ext != null && !name.lowercase().endsWith(".$ext")) name = name.substringBeforeLast('.', name) + "." + ext
        return name
    }

    private fun deliver(file: File, type: String) {
        if (activity.isFinishing || activity.isDestroyed) return
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", file)
        if (type.contains("vcard")) {
            val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "text/x-vcard").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            try {
                activity.startActivity(view)
            } catch (e: ActivityNotFoundException) {
                send(uri, "text/x-vcard")
            }
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                put(MediaStore.Downloads.MIME_TYPE, type)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val resolver = activity.contentResolver
            val target: Uri? = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            val ok = target != null && runCatching {
                resolver.openOutputStream(target)!!.use { out -> file.inputStream().use { it.copyTo(out) } }
            }.isSuccess
            if (ok) toast(R.string.saved_to_downloads) else send(uri, type)
        } else {
            // Before Android 10 saving to Downloads needs a storage permission; hand the file to the share sheet instead.
            send(uri, type)
        }
    }

    private fun send(uri: Uri, type: String) {
        val send = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try {
            activity.startActivity(Intent.createChooser(send, activity.getString(R.string.share_via)))
        } catch (e: ActivityNotFoundException) {
            toast(R.string.download_failed)
        }
    }

    private fun toast(res: Int) = Toast.makeText(activity, res, Toast.LENGTH_SHORT).show()

    private companion object {
        const val MAX_BYTES = 25L * 1024 * 1024
    }
}
