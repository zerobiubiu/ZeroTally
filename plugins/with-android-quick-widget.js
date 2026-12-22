const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const DEFAULT_PACKAGE_NAME = 'com.keepaccounts.app';
const DEFAULT_DEEP_LINK_SCHEME = 'keep-accounts';
const WIDGET_PROVIDER_CLASS_NAME = '.ZeroTallyWidgetProvider';
const WIDGET_REFRESH_RECEIVER_CLASS_NAME = '.ZeroTallyWidgetRefreshReceiver';
const PACKAGE_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)*$/;
const URI_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*$/;

function resolveAndroidPackage(config) {
  const raw = typeof config?.android?.package === 'string' ? config.android.package.trim() : '';
  const pkg = raw || DEFAULT_PACKAGE_NAME;
  if (!PACKAGE_NAME_PATTERN.test(pkg)) {
    throw new Error(`非法的 Android 包名配置：${pkg}`);
  }
  return pkg;
}

function resolveDeepLinkScheme(config) {
  const raw = config?.scheme;
  let candidate = '';
  if (Array.isArray(raw)) {
    const first = raw.find((item) => typeof item === 'string' && item.trim().length > 0);
    candidate = first ? first.trim() : '';
  } else if (typeof raw === 'string') {
    candidate = raw.trim();
  }
  const scheme = candidate || DEFAULT_DEEP_LINK_SCHEME;
  if (!URI_SCHEME_PATTERN.test(scheme)) {
    throw new Error(`非法的 Deep Link Scheme 配置：${scheme}`);
  }
  return scheme;
}

function buildWidgetProviderKotlinSource(packageName, deepLinkScheme, refreshAction) {
  return `package ${packageName}

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.net.Uri
import android.os.Build
import android.widget.RemoteViews
import org.json.JSONObject
import java.io.File
import java.text.DecimalFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * ZeroTally Android 桌面小组件（4x2）：
 * - 只读访问本地 SQLite（keep_accounts.db），按应用内退款设置汇总当月收支；
 * - 使用 org.json.JSONObject 严格解析隐私配置，开启默认隐藏金额或应用启动锁时一律脱敏显示；
 * - 点击「+ 记一笔」通过 Deep Link 直达 ${deepLinkScheme}://record，点击卡片进入明细首页，
 *   点击刷新由内部非导出接收器（ZeroTallyWidgetRefreshReceiver）安全触发重读。
 */
class ZeroTallyWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    for (widgetId in appWidgetIds) {
      updateWidget(context, appWidgetManager, widgetId)
    }
  }

  private data class WidgetSummary(
    val monthLabel: String,
    val expenseText: String,
    val incomeText: String
  )

  companion object {
    const val ACTION_REFRESH = "${refreshAction}"
    private const val DEEP_LINK_HOME = "${deepLinkScheme}://"
    private const val DEEP_LINK_RECORD = "${deepLinkScheme}://record"

    internal fun updateAllWidgets(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(
        ComponentName(context, ZeroTallyWidgetProvider::class.java)
      )
      for (widgetId in ids) {
        updateWidget(context, manager, widgetId)
      }
    }

    internal fun updateWidget(
      context: Context,
      appWidgetManager: AppWidgetManager,
      appWidgetId: Int
    ) {
      val views = RemoteViews(context.packageName, R.layout.widget_zerotally_summary)
      val summary = readMonthlySummary(context)

      views.setTextViewText(R.id.widget_title, "ZeroTally · " + summary.monthLabel)
      views.setTextViewText(R.id.widget_expense_value, summary.expenseText)
      views.setTextViewText(R.id.widget_income_value, summary.incomeText)

      val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }

      // 点击主体打开应用首页
      val openHomeIntent = Intent(Intent.ACTION_VIEW, Uri.parse(DEEP_LINK_HOME)).apply {
        setPackage(context.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val openHomePending = PendingIntent.getActivity(context, 1001, openHomeIntent, pendingFlags)
      views.setOnClickPendingIntent(R.id.widget_root, openHomePending)

      // 点击「+ 记一笔」直达记账页
      val recordIntent = Intent(Intent.ACTION_VIEW, Uri.parse(DEEP_LINK_RECORD)).apply {
        setPackage(context.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val recordPending = PendingIntent.getActivity(context, 1002, recordIntent, pendingFlags)
      views.setOnClickPendingIntent(R.id.widget_record_btn, recordPending)

      // 点击刷新按钮通过内部非导出接收器触发重读，避免对外暴露自定义广播
      val refreshIntent = Intent(context, ZeroTallyWidgetRefreshReceiver::class.java).apply {
        action = ACTION_REFRESH
        setPackage(context.packageName)
      }
      val refreshPending = PendingIntent.getBroadcast(context, 1003, refreshIntent, pendingFlags)
      views.setOnClickPendingIntent(R.id.widget_refresh_btn, refreshPending)

      appWidgetManager.updateAppWidget(appWidgetId, views)
    }

    private fun readMonthlySummary(context: Context): WidgetSummary {
      val now = Date()
      val monthKey = SimpleDateFormat("yyyy-MM", Locale.US).format(now)
      val monthLabel = SimpleDateFormat("M月概览", Locale.CHINA).format(now)

      val candidateFiles = listOf(
        File(File(context.filesDir, "SQLite"), "keep_accounts.db"),
        context.getDatabasePath("keep_accounts.db")
      )
      val dbFile = candidateFiles.firstOrNull { it.exists() && it.isFile }
        ?: return WidgetSummary(monthLabel, "¥0.00", "¥0.00")

      var db: SQLiteDatabase? = null
      return try {
        db = SQLiteDatabase.openDatabase(dbFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY)

        var hideAmounts = false
        db.rawQuery(
          "SELECT value FROM app_settings WHERE key = ?",
          arrayOf("privacy_security_config_v1")
        ).use { cursor ->
          if (cursor.moveToFirst()) {
            val raw = cursor.getString(0)?.trim().orEmpty()
            if (raw.isNotEmpty()) {
              hideAmounts = try {
                val config = JSONObject(raw)
                config.optBoolean("hideAmountsByDefault", false) ||
                  config.optBoolean("appLockEnabled", false)
              } catch (_: Throwable) {
                // 隐私配置 JSON 损坏时采取保守脱敏策略，防止误泄露金额
                true
              }
            }
          }
        }

        if (hideAmounts) {
          return WidgetSummary(monthLabel, "••••", "••••")
        }

        var baseCurrency = "CNY"
        db.rawQuery(
          "SELECT value FROM app_settings WHERE key = ?",
          arrayOf("base_currency")
        ).use { cursor ->
          if (cursor.moveToFirst()) {
            val raw = cursor.getString(0)?.trim().orEmpty()
            if (raw.isNotEmpty()) {
              baseCurrency = raw.uppercase()
            }
          }
        }

        val startDate = "$monthKey-01"
        val endDate = "$monthKey-31"
        var expenseCents = 0L
        var incomeCents = 0L

        db.rawQuery(
          """
          SELECT
            COALESCE(SUM(expense_cents), 0) AS total_expense,
            COALESCE(SUM(income_cents), 0) AS total_income
          FROM ledger_transactions
          WHERE occurred_on >= ? AND occurred_on <= ?
          """.trimIndent(),
          arrayOf(startDate, endDate)
        ).use { cursor ->
          if (cursor.moveToFirst()) {
            expenseCents = cursor.getLong(0)
            incomeCents = cursor.getLong(1)
          }
        }

        WidgetSummary(
          monthLabel = monthLabel,
          expenseText = formatCents(expenseCents, baseCurrency),
          incomeText = formatCents(incomeCents, baseCurrency)
        )
      } catch (_: Throwable) {
        WidgetSummary(monthLabel, "¥0.00", "¥0.00")
      } finally {
        try {
          db?.close()
        } catch (_: Throwable) {
        }
      }
    }

    private data class CurrencyDisplay(val symbol: String, val decimals: Int)

    private fun currencyDisplay(code: String): CurrencyDisplay = when (code) {
      "USD" -> CurrencyDisplay("$", 2)
      "HKD" -> CurrencyDisplay("HK$", 2)
      "EUR" -> CurrencyDisplay("€", 2)
      "GBP" -> CurrencyDisplay("£", 2)
      "JPY" -> CurrencyDisplay("JP¥", 0)
      "KRW" -> CurrencyDisplay("₩", 0)
      "AUD" -> CurrencyDisplay("A$", 2)
      "CAD" -> CurrencyDisplay("C$", 2)
      "SGD" -> CurrencyDisplay("S$", 2)
      "MYR" -> CurrencyDisplay("RM", 2)
      "THB" -> CurrencyDisplay("฿", 2)
      "CHF" -> CurrencyDisplay("CHF", 2)
      "NZD" -> CurrencyDisplay("NZ$", 2)
      "TWD" -> CurrencyDisplay("NT$", 2)
      "MOP" -> CurrencyDisplay("MOP$", 2)
      else -> CurrencyDisplay("¥", 2)
    }

    private fun formatCents(cents: Long, currency: String): String {
      val display = currencyDisplay(currency)
      val formatter = DecimalFormat(if (display.decimals == 0) "#,##0" else "#,##0.00")
      val negative = cents < 0L
      val major = if (display.decimals == 0) {
        kotlin.math.abs(cents).toDouble()
      } else {
        kotlin.math.abs(cents) / 100.0
      }
      return (if (negative) "-" else "") + display.symbol + formatter.format(major)
    }
  }
}
`;
}

function buildWidgetRefreshReceiverKotlinSource(packageName) {
  return `package ${packageName}

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * 内部非导出小组件刷新广播接收器（Manifest 声明 android:exported="false"）：
 * 仅响应应用自身签发的 PendingIntent 刷新指令，防止第三方应用恶意发送自定义广播造成 DoS。
 */
class ZeroTallyWidgetRefreshReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == ZeroTallyWidgetProvider.ACTION_REFRESH) {
      ZeroTallyWidgetProvider.updateAllWidgets(context)
    }
  }
}
`;
}

const WIDGET_BG_DRAWABLE_XML = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#014D36" />
    <corners android:radius="20dp" />
</shape>
`;

const WIDGET_BTN_BG_DRAWABLE_XML = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FFFFFF" />
    <corners android:radius="999dp" />
</shape>
`;

const WIDGET_LAYOUT_XML = `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/widget_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@drawable/widget_zerotally_bg"
    android:orientation="vertical"
    android:padding="16dp">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:gravity="center_vertical"
        android:orientation="horizontal">

        <TextView
            android:id="@+id/widget_title"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:ellipsize="end"
            android:maxLines="1"
            android:text="ZeroTally · 本月概览"
            android:textColor="#B7E4D3"
            android:textSize="12sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/widget_refresh_btn"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginEnd="8dp"
            android:paddingHorizontal="6dp"
            android:paddingVertical="4dp"
            android:text="刷新"
            android:textColor="#B7E4D3"
            android:textSize="11sp" />

        <TextView
            android:id="@+id/widget_record_btn"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:background="@drawable/widget_zerotally_btn_bg"
            android:paddingHorizontal="12dp"
            android:paddingVertical="5dp"
            android:text="+ 记一笔"
            android:textColor="#017853"
            android:textSize="12sp"
            android:textStyle="bold" />
    </LinearLayout>

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_marginTop="12dp"
        android:layout_weight="1"
        android:gravity="bottom"
        android:orientation="horizontal">

        <LinearLayout
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:orientation="vertical">

            <TextView
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="本月支出"
                android:textColor="#B7E4D3"
                android:textSize="11sp" />

            <TextView
                android:id="@+id/widget_expense_value"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:layout_marginTop="2dp"
                android:ellipsize="end"
                android:maxLines="1"
                android:text="¥0.00"
                android:textColor="#FFFFFF"
                android:textSize="20sp"
                android:textStyle="bold" />
        </LinearLayout>

        <LinearLayout
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:orientation="vertical">

            <TextView
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="本月收入"
                android:textColor="#B7E4D3"
                android:textSize="11sp" />

            <TextView
                android:id="@+id/widget_income_value"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:layout_marginTop="2dp"
                android:ellipsize="end"
                android:maxLines="1"
                android:text="¥0.00"
                android:textColor="#FFFFFF"
                android:textSize="20sp"
                android:textStyle="bold" />
        </LinearLayout>
    </LinearLayout>
</LinearLayout>
`;

const WIDGET_INFO_XML = `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:initialLayout="@layout/widget_zerotally_summary"
    android:minWidth="250dp"
    android:minHeight="110dp"
    android:resizeMode="horizontal"
    android:targetCellWidth="4"
    android:targetCellHeight="2"
    android:updatePeriodMillis="1800000"
    android:widgetCategory="home_screen" />
`;

function writeFileEnsuringDir(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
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

/**
 * Expo Config Plugin：零三方重型依赖注入 ZeroTally Android 桌面小组件（Widget）。
 * - 包名、刷新 Action 与 Deep Link Scheme 均从 Expo 配置动态生成；
 * - 主小组件仅导出标准 APPWIDGET_UPDATE，自定义刷新广播由内部非导出接收器单独承载。
 */
function withAndroidQuickWidget(config) {
  const packageName = resolveAndroidPackage(config);
  const deepLinkScheme = resolveDeepLinkScheme(config);
  const refreshAction = `${packageName}.ACTION_WIDGET_REFRESH`;
  const packagePathSegments = packageName.split('.');

  const withFiles = withDangerousMod(config, [
    'android',
    async (mod) => {
      const mainRoot = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main');
      const kotlinDir = path.join(mainRoot, 'java', ...packagePathSegments);

      writeFileEnsuringDir(
        path.join(kotlinDir, 'ZeroTallyWidgetProvider.kt'),
        buildWidgetProviderKotlinSource(packageName, deepLinkScheme, refreshAction)
      );
      writeFileEnsuringDir(
        path.join(kotlinDir, 'ZeroTallyWidgetRefreshReceiver.kt'),
        buildWidgetRefreshReceiverKotlinSource(packageName)
      );
      writeFileEnsuringDir(
        path.join(mainRoot, 'res', 'drawable', 'widget_zerotally_bg.xml'),
        WIDGET_BG_DRAWABLE_XML
      );
      writeFileEnsuringDir(
        path.join(mainRoot, 'res', 'drawable', 'widget_zerotally_btn_bg.xml'),
        WIDGET_BTN_BG_DRAWABLE_XML
      );
      writeFileEnsuringDir(
        path.join(mainRoot, 'res', 'layout', 'widget_zerotally_summary.xml'),
        WIDGET_LAYOUT_XML
      );
      writeFileEnsuringDir(
        path.join(mainRoot, 'res', 'xml', 'zerotally_widget_info.xml'),
        WIDGET_INFO_XML
      );
      return mod;
    },
  ]);

  return withAndroidManifest(withFiles, (mod) => {
    const appNode = mod.modResults.manifest.application?.[0];
    if (!appNode) {
      return mod;
    }
    if (!Array.isArray(appNode.receiver)) {
      appNode.receiver = [];
    }

    // 主小组件 Provider 仅暴露系统标准 APPWIDGET_UPDATE，不再暴露自定义刷新广播
    upsertReceiver(appNode.receiver, {
      $: {
        'android:name': WIDGET_PROVIDER_CLASS_NAME,
        'android:exported': 'true',
        'android:label': 'ZeroTally 记账小组件',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }],
        },
      ],
      'meta-data': [
        {
          $: {
            'android:name': 'android.appwidget.provider',
            'android:resource': '@xml/zerotally_widget_info',
          },
        },
      ],
    });

    // 自定义刷新广播交由非导出内部接收器承载，杜绝第三方 App 恶意刷广播 DoS
    upsertReceiver(appNode.receiver, {
      $: {
        'android:name': WIDGET_REFRESH_RECEIVER_CLASS_NAME,
        'android:exported': 'false',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': refreshAction } }],
        },
      ],
    });

    return mod;
  });
}

module.exports = withAndroidQuickWidget;
