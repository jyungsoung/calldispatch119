package com.drain119.calldispatch;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import java.util.regex.Pattern;

/**
 * Detects Korean addresses in newly arrived SMS/LMS/채팅+ messages and posts a
 * high-priority Android notification that opens the app directly into the
 * Order Registration screen with sender & address pre-filled.
 */
public class AddressNotificationHelper {

    public static final String CHANNEL_ID = "new_address_sms_v1";
    public static final String PREFS_NAME = "calldispatch119_alert_prefs";
    public static final String KEY_ALERT_ENABLED = "address_alert_enabled";
    private static final String KEY_LAST_BODY = "last_notified_body";
    private static final String KEY_LAST_TS = "last_notified_ts";

    public static final String EXTRA_SMS_ID = "extra_register_sms_id";
    public static final String EXTRA_SENDER = "extra_register_sender";
    public static final String EXTRA_BODY = "extra_register_body";
    public static final String EXTRA_TIMESTAMP = "extra_register_timestamp";
    public static final String EXTRA_SOURCE = "extra_register_source";

    private static final Pattern NOISE_PATTERN = Pattern.compile(
        "(인증번호|본인확인|승인금액|체크카드|신용카드|일시불|할부|출금\\s*\\d|입금\\s*\\d|잔액\\s*\\d|\\[광고]|\\(광고\\)|무료수신거부|무료거부|운송장|배송완료|택배가\\s*도착|쿠팡|CJ대한통운|로젠택배|한진택배|우체국택배)"
    );

    private static final Pattern PROVINCE_PATTERN = Pattern.compile(
        "(서울(특별시|시)?|부산(광역시|시)?|대구(광역시|시)?|인천(광역시|시)?|광주(광역시|시)?|대전(광역시|시)?|울산(광역시|시)?|세종(특별자치시|시)?|경기(도)?|강원(특별자치도|도)?|충북|충청북도|충남|충청남도|전북|전라북도|전남|전라남도|경북|경상북도|경남|경상남도|제주(특별자치도|도)?)"
    );

    private static final Pattern ROAD_PATTERN = Pattern.compile("[가-힣0-9]+(로|길|대로)\\s*\\d+");
    private static final Pattern GU_DONG_PATTERN = Pattern.compile("[가-힣]{1,6}(시|군|구)\\s+[가-힣0-9]{1,8}(동|읍|면|리|가)");
    private static final Pattern DONG_NUM_PATTERN = Pattern.compile("[가-힣]+(동|읍|면|리)\\s*\\d+(-\\d+)?");
    private static final Pattern DONG_APT_PATTERN = Pattern.compile("[가-힣]+(동|읍|면|리)\\s+[가-힣A-Za-z0-9\\s-]{2,24}\\d+\\s*(동|호|층)");
    private static final Pattern APT_UNIT_PATTERN = Pattern.compile("[가-힣A-Za-z]{2,15}\\s+\\d{1,4}\\s*동\\s*\\d{1,4}\\s*호");
    private static final Pattern APT_DASH_PATTERN = Pattern.compile("[가-힣A-Za-z]{2,15}\\s+\\d{2,4}-\\d{3,4}(\\s|$|호)");
    private static final Pattern BLDG_UNIT_PATTERN = Pattern.compile("[가-힣]+(아파트|APT|빌라|오피스텔|타워|빌딩|맨션|주택|상가|단지|마을).*\\d+\\s*(동|호|층)", Pattern.CASE_INSENSITIVE);

    public static boolean isAlertEnabled(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_ALERT_ENABLED, true);
    }

    public static void setAlertEnabled(Context context, boolean enabled) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_ALERT_ENABLED, enabled).apply();
    }

    public static boolean isLikelyKoreanAddress(String rawBody) {
        if (rawBody == null) return false;
        String text = rawBody.trim();
        if (text.length() < 5) return false;
        if (NOISE_PATTERN.matcher(text).find()) return false;

        return PROVINCE_PATTERN.matcher(text).find()
            || ROAD_PATTERN.matcher(text).find()
            || GU_DONG_PATTERN.matcher(text).find()
            || DONG_NUM_PATTERN.matcher(text).find()
            || DONG_APT_PATTERN.matcher(text).find()
            || APT_UNIT_PATTERN.matcher(text).find()
            || APT_DASH_PATTERN.matcher(text).find()
            || BLDG_UNIT_PATTERN.matcher(text).find();
    }

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing != null) return;

            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "새 주소 문자 도착 알림",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("고객·거래처로부터 주소가 담긴 문자가 도착하면 바로 등록할 수 있도록 알립니다.");
            channel.enableVibration(true);
            nm.createNotificationChannel(channel);
        }
    }

    public static boolean hasPostNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED;
    }

    public static synchronized void maybeNotifyAddressMessage(
        Context context,
        String id,
        String sender,
        String body,
        long timestamp,
        String source
    ) {
        if (!isAlertEnabled(context)) return;
        if (!isLikelyKoreanAddress(body)) return;

        String trimmedBody = body.trim();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String lastBody = prefs.getString(KEY_LAST_BODY, "");
        long lastTs = prefs.getLong(KEY_LAST_TS, 0L);

        // Deduplicate if both SMS receiver & NotificationListener fire for the same message
        if (trimmedBody.equals(lastBody) && Math.abs(timestamp - lastTs) < 60000L) {
            return;
        }
        prefs.edit()
            .putString(KEY_LAST_BODY, trimmedBody)
            .putLong(KEY_LAST_TS, timestamp)
            .apply();

        showAddressNotification(context, id, sender, trimmedBody, timestamp, source);
    }

    public static void showAddressNotification(
        Context context,
        String id,
        String sender,
        String body,
        long timestamp,
        String source
    ) {
        if (!hasPostNotificationPermission(context)) {
            return;
        }
        ensureChannel(context);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setAction("com.drain119.calldispatch.OPEN_REGISTER_SMS");
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(EXTRA_SMS_ID, id != null ? id : "notif_" + timestamp);
        openIntent.putExtra(EXTRA_SENDER, sender != null ? sender : "");
        openIntent.putExtra(EXTRA_BODY, body != null ? body : "");
        openIntent.putExtra(EXTRA_TIMESTAMP, timestamp);
        openIntent.putExtra(EXTRA_SOURCE, source != null ? source : "rcs_notif");

        int notifId = (int) ((timestamp / 1000L) % 100000) + Math.abs((body != null ? body.hashCode() : 1) % 997);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String displaySender = (sender != null && !sender.trim().isEmpty()) ? sender.trim() : "신규 문자";
        String title = "새 주소 문자 도착 · " + displaySender;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .addAction(0, "바로 오더 등록", pendingIntent);

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build());
        } catch (SecurityException ignored) {
        }
    }
}
