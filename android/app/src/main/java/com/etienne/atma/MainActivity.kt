package com.etienne.atma

import android.app.Activity
import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.Intent
import android.os.Bundle
import android.text.InputType
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Toast
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * ATMA Operator shell.
 *
 * The UI is bundled HTML/JS in assets/www (no remote code). Every
 * secret lives in the native vault and is injected by native code:
 * the JS layer sends placeholders, never values. Mythic auth
 * responses are intercepted here so the JWT never reaches the UI.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var vault: SecureStore
    private val io = Executors.newCachedThreadPool()
    private var unlocked = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        vault = SecureStore(this)
        web = WebView(this)
        setContentView(web)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = false
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            cacheMode = WebSettings.LOAD_NO_CACHE
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                // Bundled UI only. External links go to the browser.
                if (url.startsWith("file:///android_asset/")) return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)))
                } catch (e: Exception) {
                    toast("No browser available")
                }
                return true
            }
        }
        web.addJavascriptInterface(Bridge(), "AtmaNative")
        requireUnlock()
    }

    private fun requireUnlock() {
        val kg = getSystemService(KEYGUARD_SERVICE) as KeyguardManager
        if (kg.isDeviceSecure) {
            val intent = kg.createConfirmDeviceCredentialIntent(
                "ATMA Operator", "Unlock your operator vault"
            )
            if (intent != null) {
                startActivityForResult(intent, REQ_UNLOCK)
                return
            }
        }
        unlocked = true
        loadUi()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_UNLOCK) {
            if (resultCode == RESULT_OK) {
                unlocked = true
                loadUi()
            } else {
                finish()
            }
        }
    }

    private fun loadUi() {
        web.loadUrl("file:///android_asset/www/index.html")
    }

    private fun toast(msg: String) =
        runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }

    private fun audit(action: String, status: String) {
        val now = System.currentTimeMillis()
        val prev = vault.get("audit")
        val lines = (prev.split("\n").filter { it.isNotBlank() } + "$now|$action|$status")
            .takeLast(200)
        vault.put("audit", lines.joinToString("\n"))
    }

    private fun jsCall(fn: String, vararg args: String) {
        val encoded = args.joinToString(",") { JSONObject.quote(it) }
        runOnUiThread {
            web.evaluateJavascript("window.$fn && window.$fn($encoded)", null)
        }
    }

    inner class Bridge {

        @JavascriptInterface
        fun getSettings(): String {
            val kg = getSystemService(KEYGUARD_SERVICE) as KeyguardManager
            return JSONObject()
                .put("gatewayUrl", vault.get("gateway_url"))
                .put("aiBase", vault.get("ai_base"))
                .put("aiModel", vault.get("ai_model"))
                .put("hasGatewayToken", vault.has("gateway_token"))
                .put("hasAiKey", vault.has("ai_key"))
                .put("hasMythicJwt", vault.has("mythic_jwt"))
                .put("deviceSecure", kg.isDeviceSecure)
                .toString()
        }

        @JavascriptInterface
        fun openVaultSetup() {
            runOnUiThread {
                val fields = listOf(
                    Triple("gateway_url", "Gateway URL (SnapDeploy or Tailscale Serve)", false),
                    Triple("gateway_token", "Gateway token", true),
                    Triple("ai_base", "Direct AI base URL (optional)", false),
                    Triple("ai_model", "Direct AI model (optional)", false),
                    Triple("ai_key", "Direct AI API key (optional)", true)
                )
                val layout = LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(48, 24, 48, 24)
                }
                val inputs = fields.map { (name, label, secret) ->
                    val et = EditText(this@MainActivity).apply {
                        hint = label
                        if (secret) {
                            inputType = InputType.TYPE_CLASS_TEXT or
                                InputType.TYPE_TEXT_VARIATION_PASSWORD
                            if (vault.has(name)) hint = "$label (saved — leave blank to keep)"
                        } else {
                            setText(vault.get(name))
                        }
                    }
                    layout.addView(et)
                    name to et
                }
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Operator vault")
                    .setMessage("Secrets are encrypted on this phone and never shown to the UI.")
                    .setView(ScrollView(this@MainActivity).apply { addView(layout) })
                    .setPositiveButton("Save") { _, _ ->
                        for ((name, et) in inputs) {
                            val v = et.text.toString().trim()
                            if (v.isNotEmpty()) vault.put(name, v)
                        }
                        audit("vault_setup", "saved")
                        jsCall("__atmaSettingsChanged")
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            }
        }

        @JavascriptInterface
        fun openMythicLogin() {
            runOnUiThread {
                val layout = LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(48, 24, 48, 24)
                }
                val user = EditText(this@MainActivity).apply { hint = "Mythic username" }
                val pass = EditText(this@MainActivity).apply {
                    hint = "Mythic password"
                    inputType = InputType.TYPE_CLASS_TEXT or
                        InputType.TYPE_TEXT_VARIATION_PASSWORD
                }
                layout.addView(user)
                layout.addView(pass)
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Mythic login")
                    .setMessage("Credentials go straight to your gateway; the JWT is stored in the vault.")
                    .setView(layout)
                    .setPositiveButton("Log in") { _, _ ->
                        val body = JSONObject()
                            .put("username", user.text.toString().trim())
                            .put("password", pass.text.toString())
                            .toString()
                        doRequest(
                            "mythic-login", "POST",
                            vault.get("gateway_url").trimEnd('/') + "/mythic/auth",
                            JSONObject().put("x-atma-token", "__GATEWAY_TOKEN__").toString(),
                            body, false
                        )
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            }
        }

        @JavascriptInterface
        fun wipeVault() {
            vault.wipeAll()
            audit("vault_wipe", "done")
            jsCall("__atmaSettingsChanged")
        }

        @JavascriptInterface
        fun saveHistory(json: String) = vault.put("chat_history", json)

        @JavascriptInterface
        fun loadHistory(): String = vault.get("chat_history")

        @JavascriptInterface
        fun getAudit(): String = vault.get("audit")

        @JavascriptInterface
        fun shareText(text: String) {
            runOnUiThread {
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, text)
                }
                startActivity(Intent.createChooser(intent, "Share"))
            }
        }

        @JavascriptInterface
        fun openTermux() {
            runOnUiThread {
                val intent = packageManager.getLaunchIntentForPackage("com.termux")
                if (intent != null) startActivity(intent)
                else toast("Termux is not installed")
            }
        }

        /**
         * Native network layer. JS sends placeholders for secrets;
         * substitution happens here, after the URL is validated.
         * HTTPS only. Responses are capped and, for Mythic auth,
         * the JWT is extracted and stripped before reaching JS.
         */
        @JavascriptInterface
        fun request(id: String, method: String, url: String,
                    headersJson: String, body: String, stream: Boolean) {
            doRequest(id, method, url, headersJson, body, stream)
        }
    }

    private fun doRequest(id: String, method: String, url: String,
                          headersJson: String, body: String, stream: Boolean) {
        io.execute {
            var status = 0
            try {
                val target = URL(url)
                require(target.protocol == "https") { "HTTPS only" }
                val conn = target.openConnection() as HttpURLConnection
                conn.requestMethod = method
                conn.connectTimeout = 15_000
                conn.readTimeout = 90_000
                conn.setRequestProperty("Content-Type", "application/json")
                val headers = JSONObject(headersJson.ifBlank { "{}" })
                val keys = headers.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    var v = headers.getString(k)
                    v = v.replace("__GATEWAY_TOKEN__", vault.get("gateway_token"))
                        .replace("__AI_KEY__", vault.get("ai_key"))
                        .replace("__MYTHIC_JWT__", vault.get("mythic_jwt"))
                    conn.setRequestProperty(k, v)
                }
                if (method != "GET" && body.isNotEmpty()) {
                    conn.doOutput = true
                    conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                }
                status = conn.responseCode
                val streamIn = if (status in 200..299) conn.inputStream else conn.errorStream
                if (stream && streamIn != null) {
                    BufferedReader(InputStreamReader(streamIn, Charsets.UTF_8)).use { reader ->
                        var line: String?
                        while (reader.readLine().also { line = it } != null) {
                            jsCall("__atmaChunk", id, line ?: "")
                        }
                    }
                    audit("request", "$id $status stream")
                    jsCall("__atmaDone", id, status.toString(), "")
                    return@execute
                }
                val text = streamIn?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
                    ?.take(2_000_000) ?: ""
                var out = text
                if (url.contains("/mythic/auth") && status in 200..299) {
                    out = interceptMythicAuth(text)
                }
                audit("request", "$id $status")
                jsCall("__atmaDone", id, status.toString(), out)
            } catch (e: Exception) {
                audit("request", "$id error")
                jsCall("__atmaDone", id, "0",
                    JSONObject().put("error", e.message ?: "network error").toString())
            }
        }
    }

    /** Store the JWT in the vault; return only a success marker. */
    private fun interceptMythicAuth(text: String): String {
        return try {
            val obj = JSONObject(text)
            val jwt = listOf("access_token", "token", "jwt", "auth_token")
                .firstOrNull { obj.optString(it).isNotBlank() }
                ?.let { obj.getString(it) } ?: ""
            if (jwt.isNotBlank()) {
                vault.put("mythic_jwt", jwt)
                JSONObject().put("ok", true).put("jwt_stored", true).toString()
            } else {
                JSONObject().put("ok", false)
                    .put("error", "No token field in Mythic auth response")
                    .toString()
            }
        } catch (e: Exception) {
            JSONObject().put("ok", false).put("error", "Unparseable Mythic auth response")
                .toString()
        }
    }

    companion object {
        private const val REQ_UNLOCK = 1001
    }
}
