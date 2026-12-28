const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('expo/config-plugins');

const DEFAULT_PACKAGE_NAME = 'com.keepaccounts.app';
const PACKAGE_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)*$/;

const INSTALL_PERMISSION = 'android.permission.REQUEST_INSTALL_PACKAGES';
const SILENT_UPDATE_PERMISSION = 'android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION';
const STATUS_RECEIVER_CLASS = '.ZeroTallyAppUpdateStatusReceiver';
const REPLACED_RECEIVER_CLASS = '.ZeroTallyAppUpdateReplacedReceiver';
const MAIN_APP_MARKER = '// [zerotally] app-updater-package';
const PROGUARD_MARKER = '# [zerotally] app-updater-keep';

function resolveAndroidPackage(config) {
  const raw = typeof config?.android?.package === 'string' ? config.android.package.trim() : '';
  const pkg = raw || DEFAULT_PACKAGE_NAME;
  if (!PACKAGE_NAME_PATTERN.test(pkg)) {
    throw new Error(`非法的 Android 包名配置：${pkg}`);
  }
  return pkg;
}

function writeFileEnsuringDir(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function upsertPermission(manifest, permissionName) {
  if (!Array.isArray(manifest['uses-permission'])) {
    manifest['uses-permission'] = [];
  }
  const exists = manifest['uses-permission'].some(
    (item) => item?.$?.['android:name'] === permissionName
  );
  if (!exists) {
    manifest['uses-permission'].push({
      $: { 'android:name': permissionName },
    });
  }
}

function upsertReceiver(receivers, receiverEntry) {
  const targetName = receiverEntry.$['android:name'];
  const existingIndex = receivers.findIndex((item) => item?.$?.['android:name'] === targetName);
  if (existingIndex >= 0) {
    receivers[existingIndex] = receiverEntry;
  } else {
    receivers.push(receiverEntry);
  }
}

function buildUpdaterModuleKotlinSource(packageName) {
  return `package ${packageName}

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.pm.PackageInfoCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * ZeroTally Android 应用内升级原生模块：
 * - 所有 HTTP 请求与下载均在原生层手动处理重定向，显式强制 https:// 并校验白名单域名，杜绝明文降级；
 * - 流式计算 SHA-256、校验包名、versionCode 严格防降级与签名证书指纹一致性；
 * - 使用 PackageInstaller Session 提交安装，处理 STATUS_PENDING_USER_ACTION、升级完成通知兜底与缓存清理。
 */
class ZeroTallyAppUpdaterModule(
  reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  private val cancelFlag = AtomicBoolean(false)
  private val activeConnection = AtomicReference<HttpURLConnection?>(null)
  private val downloadInFlight = AtomicBoolean(false)

  init {
    activeReactContext = WeakReference(reactContext)
  }

  override fun getName(): String = MODULE_NAME

  override fun invalidate() {
    cancelFlag.set(true)
    activeConnection.getAndSet(null)?.disconnect()
    if (activeReactContext.get() === reactApplicationContext) {
      activeReactContext = WeakReference(null)
    }
    super.invalidate()
  }

  // RN NativeEventEmitter 要求的空实现
  @ReactMethod
  fun addListener(eventName: String) {}

  @ReactMethod
  fun removeListeners(count: Double) {}

  @ReactMethod
  fun getInstalledInfo(promise: Promise) {
    try {
      val ctx = reactApplicationContext
      val info = getInstalledPackageInfo(ctx)
      val map = Arguments.createMap().apply {
        putString("packageName", ctx.packageName)
        putString("versionName", info.versionName ?: "")
        putDouble("versionCode", PackageInfoCompat.getLongVersionCode(info).toDouble())
        val abis = Arguments.createArray()
        Build.SUPPORTED_ABIS.forEach { abis.pushString(it) }
        putArray("supportedAbis", abis)
        val certs = Arguments.createArray()
        extractSigningCertSha256s(info).sorted().forEach { certs.pushString(it) }
        putArray("signingCertSha256s", certs)
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("E_UPDATER_INFO", e.message ?: "读取当前应用信息失败", e)
    }
  }

  @ReactMethod
  fun canRequestPackageInstalls(promise: Promise) {
    try {
      val allowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        reactApplicationContext.packageManager.canRequestPackageInstalls()
      } else {
        true
      }
      promise.resolve(allowed)
    } catch (e: Exception) {
      promise.reject("E_UPDATER_PERM", e.message ?: "检查安装权限失败", e)
    }
  }

  @ReactMethod
  fun canPostNotifications(promise: Promise) {
    try {
      promise.resolve(areNotificationsEnabled(reactApplicationContext))
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openInstallPermissionSettings(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:" + reactApplicationContext.packageName)
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactApplicationContext.startActivity(intent)
        promise.resolve(true)
      } else {
        promise.resolve(true)
      }
    } catch (e: Exception) {
      promise.reject("E_UPDATER_OPEN_SETTINGS", e.message ?: "无法打开系统安装权限设置页", e)
    }
  }

  @ReactMethod
  fun fetchHttpsText(rawUrl: String, acceptHeader: String, maxBytesDouble: Double, promise: Promise) {
    val maxBytes = maxBytesDouble.toInt().coerceIn(1024, MAX_TEXT_RESPONSE_BYTES)
    Thread {
      var conn: HttpURLConnection? = null
      try {
        conn = openStrictHttpsConnection(
          rawUrl = rawUrl,
          acceptHeader = acceptHeader.ifBlank { "*/*" },
          connectTimeoutMs = 15_000,
          readTimeoutMs = 20_000
        )
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val body = if (stream != null) {
          stream.use { input -> readBoundedUtf8(input, maxBytes) }
        } else {
          ""
        }
        val result = Arguments.createMap().apply {
          putInt("status", status)
          putString("body", body)
          putString("contentType", conn.contentType ?: "")
        }
        promise.resolve(result)
      } catch (e: Exception) {
        promise.reject("E_UPDATER_FETCH", e.message ?: "网络请求失败", e)
      } finally {
        conn?.disconnect()
      }
    }.start()
  }

  @ReactMethod
  fun cancelDownload() {
    cancelFlag.set(true)
    activeConnection.getAndSet(null)?.disconnect()
  }

  @ReactMethod
  fun downloadAndVerifyApk(
    rawUrl: String,
    expectedSha256Raw: String,
    destName: String,
    promise: Promise
  ) {
    val expectedSha256 = expectedSha256Raw.trim().lowercase()
    if (!SHA256_PATTERN.matches(expectedSha256)) {
      promise.reject("E_UPDATER_SHA_INVALID", "缺失或非法的 SHA-256 校验值，已拒绝下载安装")
      return
    }
    if (!APK_FILE_NAME_PATTERN.matches(destName)) {
      promise.reject("E_UPDATER_FILENAME", "非法的安装包文件名")
      return
    }
    if (!downloadInFlight.compareAndSet(false, true)) {
      promise.reject("E_UPDATER_BUSY", "已有正在进行的更新下载任务")
      return
    }

    cancelFlag.set(false)
    val ctx = reactApplicationContext
    Thread {
      var conn: HttpURLConnection? = null
      var partFile: File? = null
      var targetFile: File? = null
      try {
        val updateDir = ensureUpdateCacheDir(ctx)
        cleanDirectory(updateDir)

        partFile = File(updateDir, "$destName.part")
        targetFile = File(updateDir, destName)

        conn = openStrictHttpsConnection(
          rawUrl = rawUrl,
          acceptHeader = "application/vnd.android.package-archive, application/octet-stream",
          connectTimeoutMs = 15_000,
          readTimeoutMs = 30_000,
          connRef = activeConnection,
          cancelFlag = cancelFlag
        )

        val status = conn.responseCode
        if (status !in 200..299) {
          throw IllegalStateException("下载安装包失败（HTTP $status）")
        }

        val totalBytes = conn.contentLengthLong
        if (totalBytes > MAX_APK_BYTES) {
          throw IllegalStateException("安装包体积超过安全上限（256 MiB）")
        }

        emitProgress("downloading", 0L, totalBytes)

        val digest = MessageDigest.getInstance("SHA-256")
        var receivedBytes = 0L
        var lastEmitMs = 0L
        val buffer = ByteArray(64 * 1024)

        BufferedInputStream(conn.inputStream).use { input ->
          FileOutputStream(partFile).use { output ->
            while (true) {
              if (cancelFlag.get()) {
                throw InterruptedException("已取消下载")
              }
              val read = input.read(buffer)
              if (read == -1) break
              receivedBytes += read
              if (receivedBytes > MAX_APK_BYTES) {
                throw IllegalStateException("安装包体积超过安全上限（256 MiB）")
              }
              digest.update(buffer, 0, read)
              output.write(buffer, 0, read)

              val now = System.currentTimeMillis()
              if (now - lastEmitMs >= PROGRESS_THROTTLE_MS) {
                lastEmitMs = now
                emitProgress("downloading", receivedBytes, totalBytes)
              }
            }
            output.fd.sync()
          }
        }

        if (cancelFlag.get()) {
          throw InterruptedException("已取消下载")
        }

        emitProgress("verifying", receivedBytes, totalBytes)
        val actualSha256 = digest.digest().toHexLower()
        if (actualSha256 != expectedSha256) {
          throw SecurityException("安装包 SHA-256 校验失败，文件可能已损坏或被篡改")
        }

        if (targetFile.exists()) {
          targetFile.delete()
        }
        if (!partFile.renameTo(targetFile)) {
          partFile.copyTo(targetFile, overwrite = true)
          partFile.delete()
        }

        val verified = verifyApkArchive(ctx, targetFile)
        val result = Arguments.createMap().apply {
          putString("filePath", targetFile.canonicalPath)
          putString("sha256", actualSha256)
          putDouble("sizeBytes", targetFile.length().toDouble())
          putString("packageName", verified.packageName)
          putString("versionName", verified.versionName)
          putDouble("versionCode", verified.versionCode.toDouble())
        }
        promise.resolve(result)
      } catch (e: InterruptedException) {
        partFile?.delete()
        targetFile?.delete()
        promise.reject("E_UPDATER_CANCELLED", "已取消下载", e)
      } catch (e: Exception) {
        partFile?.delete()
        targetFile?.delete()
        if (cancelFlag.get()) {
          promise.reject("E_UPDATER_CANCELLED", "已取消下载", e)
        } else {
          promise.reject("E_UPDATER_DOWNLOAD", e.message ?: "下载或校验安装包失败", e)
        }
      } finally {
        activeConnection.compareAndSet(conn, null)
        conn?.disconnect()
        downloadInFlight.set(false)
      }
    }.start()
  }

  @ReactMethod
  fun installApk(apkPath: String, targetVersionName: String, releaseNotes: String, promise: Promise) {
    val ctx = reactApplicationContext
    Thread {
      var session: PackageInstaller.Session? = null
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.packageManager.canRequestPackageInstalls()) {
          val res = Arguments.createMap().apply {
            putString("status", "needs_permission")
          }
          promise.resolve(res)
          return@Thread
        }

        val updateDir = ensureUpdateCacheDir(ctx).canonicalFile
        val apkFile = File(apkPath).canonicalFile
        val dirPrefix = updateDir.path.trimEnd(File.separatorChar) + File.separator
        if (!apkFile.path.startsWith(dirPrefix) || !apkFile.name.endsWith(".apk") || !apkFile.isFile) {
          throw SecurityException("安装包路径无效，已拒绝提交安装")
        }

        val currentInfo = getInstalledPackageInfo(ctx)
        val currentVersionCode = PackageInfoCompat.getLongVersionCode(currentInfo)
        val currentVersionName = currentInfo.versionName ?: ""
        // 提交前再次核验包名、防降级与签名，消除下载到安装间的 TOCTOU 窗口
        verifyApkArchive(ctx, apkFile)

        val prefs = getPrefs(ctx)
        prefs.edit()
          .putString(KEY_PENDING_VERSION_NAME, targetVersionName)
          .putString(KEY_PENDING_FROM_VERSION_NAME, currentVersionName)
          .putLong(KEY_PENDING_FROM_VERSION_CODE, currentVersionCode)
          .putString(KEY_PENDING_RELEASE_NOTES, releaseNotes.take(MAX_STORED_NOTES_CHARS))
          .putLong(KEY_PENDING_AT_MS, System.currentTimeMillis())
          .remove(KEY_LAST_INSTALL_ERROR)
          .apply()

        val installer = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
          setAppPackageName(ctx.packageName)
          setSize(apkFile.length())
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
          }
        }

        val sessionId = installer.createSession(params)
        session = installer.openSession(sessionId)

        FileInputStream(apkFile).use { input ->
          session.openWrite("base.apk", 0, apkFile.length()).use { output ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
              val read = input.read(buffer)
              if (read == -1) break
              output.write(buffer, 0, read)
            }
            session.fsync(output)
          }
        }

        val callbackIntent = Intent(ctx, ZeroTallyAppUpdateStatusReceiver::class.java).apply {
          setPackage(ctx.packageName)
        }
        val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
          PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pendingIntent = PendingIntent.getBroadcast(ctx, STATUS_PENDING_INTENT_CODE, callbackIntent, piFlags)
        session.commit(pendingIntent.intentSender)
        session.close()
        session = null

        val res = Arguments.createMap().apply {
          putString("status", "submitted")
        }
        promise.resolve(res)
      } catch (e: Exception) {
        try {
          session?.abandon()
        } catch (_: Exception) {}
        try {
          session?.close()
        } catch (_: Exception) {}
        promise.reject("E_UPDATER_INSTALL", e.message ?: "提交系统安装器失败", e)
      }
    }.start()
  }

  @ReactMethod
  fun cleanupUpdateCache(promise: Promise) {
    try {
      val dir = File(reactApplicationContext.cacheDir, UPDATE_CACHE_DIR_NAME)
      val removed = if (dir.exists()) cleanDirectory(dir) else 0
      promise.resolve(removed)
    } catch (e: Exception) {
      promise.reject("E_UPDATER_CLEAN", e.message ?: "清理更新缓存失败", e)
    }
  }

  @ReactMethod
  fun consumeLastInstallError(promise: Promise) {
    try {
      val prefs = getPrefs(reactApplicationContext)
      val msg = prefs.getString(KEY_LAST_INSTALL_ERROR, null)
      if (!msg.isNullOrBlank()) {
        prefs.edit().remove(KEY_LAST_INSTALL_ERROR).apply()
      }
      promise.resolve(msg)
    } catch (_: Exception) {
      promise.resolve(null)
    }
  }

  @ReactMethod
  fun consumePostUpgradeState(promise: Promise) {
    try {
      val ctx = reactApplicationContext
      val prefs = getPrefs(ctx)
      NotificationManagerCompat.from(ctx).cancel(UPDATE_COMPLETE_NOTIFICATION_ID)

      val currentInfo = getInstalledPackageInfo(ctx)
      val currentVersionCode = PackageInfoCompat.getLongVersionCode(currentInfo)
      val currentVersionName = currentInfo.versionName ?: ""

      val completedJson = prefs.getString(KEY_COMPLETED_UPDATE_JSON, null)
      val pendingFromCode = prefs.getLong(KEY_PENDING_FROM_VERSION_CODE, -1L)
      val pendingFromName = prefs.getString(KEY_PENDING_FROM_VERSION_NAME, "") ?: ""
      val pendingNotes = prefs.getString(KEY_PENDING_RELEASE_NOTES, "") ?: ""
      val pendingAtMs = prefs.getLong(KEY_PENDING_AT_MS, 0L)
      val lastSeenCode = prefs.getLong(KEY_LAST_SEEN_VERSION_CODE, -1L)
      val lastSeenName = prefs.getString(KEY_LAST_SEEN_VERSION_NAME, "") ?: ""

      var result: WritableMap? = null
      var shouldRefreshAndClean = false

      if (!completedJson.isNullOrBlank()) {
        val obj = JSONObject(completedJson)
        result = Arguments.createMap().apply {
          putString("previousVersionName", obj.optString("previousVersionName", ""))
          putString("currentVersionName", obj.optString("currentVersionName", currentVersionName))
          putString("releaseNotes", obj.optString("releaseNotes", ""))
          putDouble("installedAtMs", obj.optLong("installedAtMs", System.currentTimeMillis()).toDouble())
          putBoolean("inAppInitiated", obj.optBoolean("inAppInitiated", true))
        }
        shouldRefreshAndClean = true
      } else if (pendingFromCode > 0L && currentVersionCode > pendingFromCode) {
        result = Arguments.createMap().apply {
          putString("previousVersionName", pendingFromName)
          putString("currentVersionName", currentVersionName)
          putString("releaseNotes", pendingNotes)
          putDouble("installedAtMs", if (pendingAtMs > 0L) pendingAtMs.toDouble() else System.currentTimeMillis().toDouble())
          putBoolean("inAppInitiated", true)
        }
        shouldRefreshAndClean = true
      } else if (lastSeenCode > 0L && currentVersionCode > lastSeenCode) {
        result = Arguments.createMap().apply {
          putString("previousVersionName", lastSeenName)
          putString("currentVersionName", currentVersionName)
          putString("releaseNotes", "")
          putDouble("installedAtMs", System.currentTimeMillis().toDouble())
          putBoolean("inAppInitiated", false)
        }
        shouldRefreshAndClean = true
      }

      val editor = prefs.edit()
        .putLong(KEY_LAST_SEEN_VERSION_CODE, currentVersionCode)
        .putString(KEY_LAST_SEEN_VERSION_NAME, currentVersionName)

      if (shouldRefreshAndClean) {
        editor
          .remove(KEY_COMPLETED_UPDATE_JSON)
          .remove(KEY_PENDING_VERSION_NAME)
          .remove(KEY_PENDING_FROM_VERSION_NAME)
          .remove(KEY_PENDING_FROM_VERSION_CODE)
          .remove(KEY_PENDING_RELEASE_NOTES)
          .remove(KEY_PENDING_AT_MS)
        if (!downloadInFlight.get()) {
          cleanupCacheDirQuietly(ctx)
        }
        refreshWidgetsQuietly(ctx)
      }
      editor.apply()

      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("E_UPDATER_POST_UPGRADE", e.message ?: "读取升级后状态失败", e)
    }
  }

  @ReactMethod
  fun refreshHomeWidgets(promise: Promise) {
    promise.resolve(refreshWidgetsQuietly(reactApplicationContext))
  }

  private fun emitProgress(phase: String, receivedBytes: Long, totalBytes: Long) {
    val map = Arguments.createMap().apply {
      putString("phase", phase)
      putDouble("receivedBytes", receivedBytes.toDouble())
      putDouble("totalBytes", totalBytes.toDouble())
    }
    emitEvent(EVENT_PROGRESS, map)
  }

  private data class VerifiedArchive(
    val packageName: String,
    val versionName: String,
    val versionCode: Long
  )

  private fun verifyApkArchive(ctx: Context, apkFile: File): VerifiedArchive {
    val pm = ctx.packageManager
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES
    } else {
      @Suppress("DEPRECATION")
      PackageManager.GET_SIGNATURES
    }

    val archiveInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageArchiveInfo(apkFile.canonicalPath, PackageManager.PackageInfoFlags.of(flags.toLong()))
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageArchiveInfo(apkFile.canonicalPath, flags)
    } ?: throw IllegalStateException("无法解析安装包信息，文件可能已损坏")

    val archivePkg = archiveInfo.packageName ?: ""
    if (archivePkg != ctx.packageName) {
      throw SecurityException("安装包名不匹配（期望 " + ctx.packageName + "，实际 " + archivePkg + "）")
    }

    val installedInfo = getInstalledPackageInfo(ctx)
    val installedVersionCode = PackageInfoCompat.getLongVersionCode(installedInfo)
    val archiveVersionCode = PackageInfoCompat.getLongVersionCode(archiveInfo)
    if (archiveVersionCode <= installedVersionCode) {
      throw SecurityException(
        "安装包版本号未高于当前版本（当前 $installedVersionCode，新包 $archiveVersionCode），已拒绝降级或同版本覆盖"
      )
    }

    val installedCerts = extractSigningCertSha256s(installedInfo)
    val archiveCerts = extractSigningCertSha256s(archiveInfo)
    if (installedCerts.isEmpty() || archiveCerts.isEmpty() || installedCerts != archiveCerts) {
      throw SecurityException("安装包签名证书与当前应用不一致，已拒绝安装")
    }

    return VerifiedArchive(
      packageName = archivePkg,
      versionName = archiveInfo.versionName ?: "",
      versionCode = archiveVersionCode
    )
  }

  private fun openStrictHttpsConnection(
    rawUrl: String,
    acceptHeader: String,
    connectTimeoutMs: Int,
    readTimeoutMs: Int,
    maxRedirects: Int = MAX_REDIRECTS,
    connRef: AtomicReference<HttpURLConnection?>? = null,
    cancelFlag: AtomicBoolean? = null
  ): HttpURLConnection {
    var currentUrl = validateStrictHttpsUrl(rawUrl)
    val visited = HashSet<String>()

    for (hop in 0..maxRedirects) {
      if (cancelFlag?.get() == true) {
        throw InterruptedException("已取消下载")
      }
      if (!visited.add(currentUrl)) {
        throw SecurityException("检测到重定向循环，已中止请求")
      }
      val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        useCaches = false
        requestMethod = "GET"
        connectTimeout = connectTimeoutMs
        readTimeout = readTimeoutMs
        setRequestProperty("User-Agent", "ZeroTally-Android-Updater")
        setRequestProperty("Accept", acceptHeader)
      }
      connRef?.set(conn)
      val code = conn.responseCode
      if (cancelFlag?.get() == true) {
        connRef?.compareAndSet(conn, null)
        conn.disconnect()
        throw InterruptedException("已取消下载")
      }
      if (code in setOf(301, 302, 303, 307, 308)) {
        val location = conn.getHeaderField("Location")
        connRef?.compareAndSet(conn, null)
        conn.disconnect()
        if (location.isNullOrBlank()) {
          throw IllegalStateException("重定向响应缺失 Location 头")
        }
        val resolved = URI(currentUrl).resolve(location).toString()
        currentUrl = validateStrictHttpsUrl(resolved)
        continue
      }
      return conn
    }
    throw IllegalStateException("重定向次数超过上限（$maxRedirects）")
  }

  private fun validateStrictHttpsUrl(rawUrl: String): String {
    val trimmed = rawUrl.trim()
    val uri = try {
      URI(trimmed)
    } catch (e: Exception) {
      throw SecurityException("非法的更新地址")
    }
    val scheme = uri.scheme?.lowercase() ?: ""
    if (scheme != "https") {
      throw SecurityException("安全限制：仅允许 HTTPS 更新连接")
    }
    if (!uri.rawUserInfo.isNullOrEmpty()) {
      throw SecurityException("安全限制：更新地址不允许包含凭据信息")
    }
    val host = uri.host?.lowercase() ?: ""
    if (host !in ALLOWED_HOSTS) {
      throw SecurityException("安全限制：拒绝访问非官方更新域名（$host）")
    }
    if (uri.port != -1 && uri.port != 443) {
      throw SecurityException("安全限制：拒绝非 443 端口的更新连接")
    }
    return uri.toASCIIString()
  }

  private fun readBoundedUtf8(input: java.io.InputStream, maxBytes: Int): String {
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    var total = 0
    while (true) {
      val read = input.read(buffer)
      if (read == -1) break
      total += read
      if (total > maxBytes) {
        throw IllegalStateException("响应内容超出大小上限")
      }
      out.write(buffer, 0, read)
    }
    return out.toString(Charsets.UTF_8.name())
  }

  companion object {
    const val MODULE_NAME = "ZeroTallyAppUpdater"
    const val EVENT_PROGRESS = "ZeroTallyAppUpdaterProgress"
    const val EVENT_INSTALL_STATUS = "ZeroTallyAppUpdaterInstallStatus"
    const val PREFS_NAME = "zerotally_app_updater"
    const val UPDATE_CACHE_DIR_NAME = "app-updates"
    const val UPDATE_COMPLETE_CHANNEL_ID = "zerotally_app_updates"
    const val UPDATE_COMPLETE_NOTIFICATION_ID = 4102
    const val STATUS_PENDING_INTENT_CODE = 4101

    const val KEY_PENDING_VERSION_NAME = "pending_update_version"
    const val KEY_PENDING_FROM_VERSION_NAME = "pending_update_from_version"
    const val KEY_PENDING_FROM_VERSION_CODE = "pending_update_from_code"
    const val KEY_PENDING_RELEASE_NOTES = "pending_update_notes"
    const val KEY_PENDING_AT_MS = "pending_update_at_ms"
    const val KEY_COMPLETED_UPDATE_JSON = "completed_update_json"
    const val KEY_LAST_INSTALL_ERROR = "last_install_error"
    const val KEY_LAST_SEEN_VERSION_CODE = "last_seen_version_code"
    const val KEY_LAST_SEEN_VERSION_NAME = "last_seen_version_name"

    private const val MAX_REDIRECTS = 6
    private const val MAX_TEXT_RESPONSE_BYTES = 2 * 1024 * 1024
    private const val MAX_APK_BYTES = 256L * 1024L * 1024L
    private const val MAX_STORED_NOTES_CHARS = 4096
    private const val PROGRESS_THROTTLE_MS = 120L

    private val SHA256_PATTERN = Regex("^[0-9a-f]{64}$")
    private val APK_FILE_NAME_PATTERN = Regex("^[A-Za-z0-9._-]+\\\\.apk$")
    private val ALLOWED_HOSTS = setOf(
      "api.github.com",
      "github.com",
      "objects.githubusercontent.com",
      "release-assets.githubusercontent.com"
    )

    @Volatile
    private var activeReactContext: WeakReference<ReactApplicationContext> = WeakReference(null)

    internal fun getPrefs(context: Context) =
      context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    internal fun getInstalledPackageInfo(context: Context): PackageInfo {
      val pm = context.packageManager
      val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        PackageManager.GET_SIGNING_CERTIFICATES
      } else {
        @Suppress("DEPRECATION")
        PackageManager.GET_SIGNATURES
      }
      return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(context.packageName, flags)
      }
    }

    private fun extractSigningCertSha256s(info: PackageInfo): Set<String> {
      val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val signingInfo = info.signingInfo ?: return emptySet()
        if (signingInfo.hasMultipleSigners()) {
          signingInfo.apkContentsSigners
        } else {
          signingInfo.signingCertificateHistory
        }
      } else {
        @Suppress("DEPRECATION")
        info.signatures
      } ?: return emptySet()

      val result = HashSet<String>()
      for (sig in signatures) {
        val digest = MessageDigest.getInstance("SHA-256").digest(sig.toByteArray())
        result.add(digest.toHexLower())
      }
      return result
    }

    private fun ByteArray.toHexLower(): String {
      val chars = CharArray(this.size * 2)
      val hex = "0123456789abcdef"
      for (i in this.indices) {
        val v = this[i].toInt() and 0xFF
        chars[i * 2] = hex[v ushr 4]
        chars[i * 2 + 1] = hex[v and 0x0F]
      }
      return String(chars)
    }

    private fun ensureUpdateCacheDir(context: Context): File {
      val dir = File(context.cacheDir, UPDATE_CACHE_DIR_NAME)
      if (!dir.exists()) {
        dir.mkdirs()
      }
      return dir
    }

    private fun cleanDirectory(dir: File): Int {
      var count = 0
      val children = dir.listFiles() ?: return 0
      for (file in children) {
        if (file.isDirectory) {
          count += cleanDirectory(file)
        }
        if (file.delete()) {
          count++
        }
      }
      return count
    }

    internal fun cleanupCacheDirQuietly(context: Context) {
      try {
        val dir = File(context.cacheDir, UPDATE_CACHE_DIR_NAME)
        if (dir.exists()) {
          cleanDirectory(dir)
        }
      } catch (_: Exception) {}
    }

    internal fun refreshWidgetsQuietly(context: Context): Boolean {
      return try {
        val refreshIntent = Intent("${packageName}.ACTION_WIDGET_REFRESH").apply {
          setPackage(context.packageName)
        }
        context.sendBroadcast(refreshIntent)
        true
      } catch (_: Exception) {
        false
      }
    }

    internal fun areNotificationsEnabled(context: Context): Boolean {
      if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
        return false
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        return context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) ==
          PackageManager.PERMISSION_GRANTED
      }
      return true
    }

    internal fun postUpdateCompleteNotification(context: Context, versionName: String) {
      if (!areNotificationsEnabled(context)) {
        return
      }
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val channel = NotificationChannel(
          UPDATE_COMPLETE_CHANNEL_ID,
          "应用更新提醒",
          NotificationManager.IMPORTANCE_HIGH
        ).apply {
          description = "应用内升级完成后的快捷打开提醒"
        }
        manager.createNotificationChannel(channel)
      }

      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      } ?: return

      val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }
      val contentIntent = PendingIntent.getActivity(context, UPDATE_COMPLETE_NOTIFICATION_ID, launchIntent, piFlags)

      val title = if (versionName.isNotBlank()) "ZeroTally 已更新至 v$versionName" else "ZeroTally 更新完成"
      val notification = NotificationCompat.Builder(context, UPDATE_COMPLETE_CHANNEL_ID)
        .setSmallIcon(context.applicationInfo.icon)
        .setContentTitle(title)
        .setContentText("点击打开新版本并查看更新内容")
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setAutoCancel(true)
        .setContentIntent(contentIntent)
        .build()

      try {
        NotificationManagerCompat.from(context).notify(UPDATE_COMPLETE_NOTIFICATION_ID, notification)
      } catch (_: SecurityException) {}
    }

    internal fun emitEvent(eventName: String, payload: WritableMap) {
      val ctx = activeReactContext.get() ?: return
      if (!ctx.hasActiveReactInstance()) return
      try {
        ctx
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(eventName, payload)
      } catch (_: Exception) {}
    }

    internal fun emitInstallStatus(status: String, message: String, detail: String? = null) {
      val map = Arguments.createMap().apply {
        putString("status", status)
        putString("message", message)
        if (!detail.isNullOrBlank()) {
          putString("detail", detail)
        }
      }
      emitEvent(EVENT_INSTALL_STATUS, map)
    }
  }
}
`;
}

function buildStatusReceiverKotlinSource(packageName) {
  return `package ${packageName}

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build

/**
 * 接收 PackageInstaller 会话提交结果（android:exported="false"）：
 * - STATUS_PENDING_USER_ACTION：拉起系统安装确认页（首次授权前或国产 ROM 拦截兜底）；
 * - STATUS_SUCCESS：清理安装包缓存并通知 JS；
 * - STATUS_FAILURE*：映射可读中文错误写入 SharedPreferences 并通知 JS。
 */
class ZeroTallyAppUpdateStatusReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    val detail = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""

    when (status) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        val confirmIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        } else {
          @Suppress("DEPRECATION")
          intent.getParcelableExtra(Intent.EXTRA_INTENT)
        }
        if (confirmIntent != null) {
          confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          try {
            context.startActivity(confirmIntent)
            ZeroTallyAppUpdaterModule.emitInstallStatus(
              "pending_user_action",
              "请在系统安装界面确认更新"
            )
          } catch (e: Exception) {
            val msg = "无法拉起系统安装确认界面：" + (e.message ?: "未知错误")
            saveError(context, msg)
            ZeroTallyAppUpdaterModule.emitInstallStatus("failed", msg, detail)
          }
        } else {
          val msg = "系统未返回安装确认入口"
          saveError(context, msg)
          ZeroTallyAppUpdaterModule.emitInstallStatus("failed", msg, detail)
        }
      }

      PackageInstaller.STATUS_SUCCESS -> {
        ZeroTallyAppUpdaterModule.cleanupCacheDirQuietly(context)
        ZeroTallyAppUpdaterModule.emitInstallStatus("success", "更新安装完成")
      }

      else -> {
        val readable = when (status) {
          PackageInstaller.STATUS_FAILURE_ABORTED -> "已取消系统安装"
          PackageInstaller.STATUS_FAILURE_BLOCKED -> "系统策略阻止了本次安装"
          PackageInstaller.STATUS_FAILURE_CONFLICT -> "包名或签名冲突，无法覆盖安装"
          PackageInstaller.STATUS_FAILURE_INVALID -> "安装包无效或已损坏"
          PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "安装包与当前设备架构或系统不兼容"
          PackageInstaller.STATUS_FAILURE_STORAGE -> "设备存储空间不足，无法完成安装"
          else -> "安装失败，请稍后重试或改用浏览器下载"
        }
        clearPending(context)
        saveError(context, readable)
        ZeroTallyAppUpdaterModule.emitInstallStatus("failed", readable, detail)
      }
    }
  }

  private fun saveError(context: Context, message: String) {
    ZeroTallyAppUpdaterModule.getPrefs(context).edit()
      .putString(ZeroTallyAppUpdaterModule.KEY_LAST_INSTALL_ERROR, message)
      .apply()
  }

  private fun clearPending(context: Context) {
    ZeroTallyAppUpdaterModule.getPrefs(context).edit()
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_VERSION_NAME)
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_FROM_VERSION_NAME)
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_FROM_VERSION_CODE)
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_RELEASE_NOTES)
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_AT_MS)
      .apply()
  }
}
`;
}

function buildReplacedReceiverKotlinSource(packageName) {
  return `package ${packageName}

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONObject

/**
 * 监听自身覆盖安装完成广播（ACTION_MY_PACKAGE_REPLACED，android:exported="false"）：
 * - 刷新桌面小组件并清理更新缓存；
 * - 若由应用内升级发起：记录更新摘要，尽力自动拉起新版本，同时在已授通知权限时发高优先级完成通知
 *   作为 Android 10–15 后台启动 Activity（BAL）拦截的兜底（成功打开后 JS 会立刻取消该通知）。
 */
class ZeroTallyAppUpdateReplacedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) {
      return
    }

    ZeroTallyAppUpdaterModule.cleanupCacheDirQuietly(context)
    ZeroTallyAppUpdaterModule.refreshWidgetsQuietly(context)

    val prefs = ZeroTallyAppUpdaterModule.getPrefs(context)
    val pendingFromCode = prefs.getLong(ZeroTallyAppUpdaterModule.KEY_PENDING_FROM_VERSION_CODE, -1L)
    if (pendingFromCode <= 0L) {
      return
    }

    val currentInfo = try {
      ZeroTallyAppUpdaterModule.getInstalledPackageInfo(context)
    } catch (_: Exception) {
      return
    }
    val currentCode = PackageInfoCompat.getLongVersionCode(currentInfo)
    val currentVersionName = currentInfo.versionName ?: ""
    if (currentCode <= pendingFromCode) {
      return
    }

    val fromVersionName = prefs.getString(ZeroTallyAppUpdaterModule.KEY_PENDING_FROM_VERSION_NAME, "") ?: ""
    val releaseNotes = prefs.getString(ZeroTallyAppUpdaterModule.KEY_PENDING_RELEASE_NOTES, "") ?: ""
    val nowMs = System.currentTimeMillis()

    val summary = JSONObject().apply {
      put("previousVersionName", fromVersionName)
      put("currentVersionName", currentVersionName)
      put("releaseNotes", releaseNotes)
      put("installedAtMs", nowMs)
      put("inAppInitiated", true)
    }

    prefs.edit()
      .putString(ZeroTallyAppUpdaterModule.KEY_COMPLETED_UPDATE_JSON, summary.toString())
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_VERSION_NAME)
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_FROM_VERSION_NAME)
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_FROM_VERSION_CODE)
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_RELEASE_NOTES)
      .remove(ZeroTallyAppUpdaterModule.KEY_PENDING_AT_MS)
      .remove(ZeroTallyAppUpdaterModule.KEY_LAST_INSTALL_ERROR)
      .apply()

    // 若已授权通知权限，发送可点击直达通知兜底；若随后的自动拉起成功，应用启动后会立刻消除此通知
    ZeroTallyAppUpdaterModule.postUpdateCompleteNotification(context, currentVersionName)

    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    if (launchIntent != null) {
      try {
        context.startActivity(launchIntent)
      } catch (_: Exception) {
        // 受后台启动限制（BAL）或 ROM 策略拦截时静默降级为通知入口
      }
    }
  }
}
`;
}

function buildUpdaterPackageKotlinSource(packageName) {
  return `package ${packageName}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * 手动注册 ZeroTallyAppUpdaterModule（不依赖外部 npm 包 autolinking）。
 */
class ZeroTallyAppUpdaterPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(ZeroTallyAppUpdaterModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

/**
 * Expo Config Plugin：注入 ZeroTally Android 应用内升级原生模块（PackageInstaller + 严格 HTTPS + 签名防降级 + 装完回调）。
 */
function withAndroidAppUpdater(config) {
  const packageName = resolveAndroidPackage(config);
  const packagePathSegments = packageName.split('.');

  const withFiles = withDangerousMod(config, [
    'android',
    async (mod) => {
      const mainRoot = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main');
      const kotlinDir = path.join(mainRoot, 'java', ...packagePathSegments);

      writeFileEnsuringDir(
        path.join(kotlinDir, 'ZeroTallyAppUpdaterModule.kt'),
        buildUpdaterModuleKotlinSource(packageName)
      );
      writeFileEnsuringDir(
        path.join(kotlinDir, 'ZeroTallyAppUpdateStatusReceiver.kt'),
        buildStatusReceiverKotlinSource(packageName)
      );
      writeFileEnsuringDir(
        path.join(kotlinDir, 'ZeroTallyAppUpdateReplacedReceiver.kt'),
        buildReplacedReceiverKotlinSource(packageName)
      );
      writeFileEnsuringDir(
        path.join(kotlinDir, 'ZeroTallyAppUpdaterPackage.kt'),
        buildUpdaterPackageKotlinSource(packageName)
      );

      const proguardPath = path.join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes(PROGUARD_MARKER)) {
          const rules = `
${PROGUARD_MARKER}
-keep class ${packageName}.ZeroTallyAppUpdaterModule { *; }
-keep class ${packageName}.ZeroTallyAppUpdaterPackage { *; }
-keep class ${packageName}.ZeroTallyAppUpdateStatusReceiver { *; }
-keep class ${packageName}.ZeroTallyAppUpdateReplacedReceiver { *; }
`;
          fs.writeFileSync(proguardPath, `${current.trimEnd()}\n${rules}`, 'utf8');
        }
      }

      return mod;
    },
  ]);

  const withMainApp = withMainApplication(withFiles, (mod) => {
    const contents = mod.modResults.contents;
    if (contents.includes(MAIN_APP_MARKER)) {
      return mod;
    }
    const anchor = 'PackageList(this).packages.apply {';
    if (!contents.includes(anchor)) {
      throw new Error('未在 MainApplication.kt 中找到 PackageList(this).packages.apply { 锚点，无法注册 ZeroTallyAppUpdaterPackage');
    }
    mod.modResults.contents = contents.replace(
      anchor,
      `${anchor}\n          ${MAIN_APP_MARKER}\n          add(ZeroTallyAppUpdaterPackage())`
    );
    return mod;
  });

  return withAndroidManifest(withMainApp, (mod) => {
    const manifest = mod.modResults.manifest;
    upsertPermission(manifest, INSTALL_PERMISSION);
    upsertPermission(manifest, SILENT_UPDATE_PERMISSION);

    const appNode = manifest.application?.[0];
    if (!appNode) {
      return mod;
    }
    if (!Array.isArray(appNode.receiver)) {
      appNode.receiver = [];
    }

    upsertReceiver(appNode.receiver, {
      $: {
        'android:name': STATUS_RECEIVER_CLASS,
        'android:exported': 'false',
      },
    });

    upsertReceiver(appNode.receiver, {
      $: {
        'android:name': REPLACED_RECEIVER_CLASS,
        'android:exported': 'false',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.MY_PACKAGE_REPLACED' } }],
        },
      ],
    });

    return mod;
  });
}

module.exports = withAndroidAppUpdater;
