package com.drain119.calldispatch;

import android.app.Notification;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Captures incoming message notifications from Korean SMS/RCS apps
 * (especially Samsung Messages 채팅+ RCS and Google Messages RCS)
 * so addresses sent over RCS are collected automatically even when
 * the carrier/OEM does not write RCS messages into Telephony.Sms.
 */
public class MessageNotificationListener extends NotificationListenerService {

    public static final String PREFS_NAME = "calldispatch119_notif_messages";
    public static final String KEY_MESSAGES = "captured_messages_json";
    public static final String ACTION_CAPTURED_MESSAGE = "com.drain119.calldispatch.CAPTURED_MESSAGE";
    private static final int MAX_STORED = 120;

    private static final Set<String> MESSAGING_PACKAGES = new HashSet<>(Arrays.asList(
        "com.samsung.android.messaging",
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.lge.message",
        "com.skt.prod.dialer",
        "com.kt.olleh.istore.message",
        "com.lguplus.message",
        "com.kakao.talk"
    ));

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || !MESSAGING_PACKAGES.contains(pkg)) {
            return;
        }

        Notification notification = sbn.getNotification();
        if (notification == null || notification.extras == null) {
            return;
        }

        // Ignore ongoing/group summary notifications without real message text
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) {
            return;
        }

        Bundle extras = notification.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence bigTextCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);

        String sender = titleCs != null ? titleCs.toString().trim() : "";
        String body = bigTextCs != null && bigTextCs.length() > 0
            ? bigTextCs.toString().trim()
            : (textCs != null ? textCs.toString().trim() : "");

        if (body.isEmpty() || body.length() < 4) {
            return;
        }

        long timestamp = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
        String source = "com.kakao.talk".equals(pkg) ? "kakao_notif" : "rcs_notif";
        String id = source + "_" + timestamp + "_" + Math.abs((sender + body).hashCode());

        saveCapturedMessage(getApplicationContext(), id, sender, body, timestamp, source);

        Intent broadcast = new Intent(ACTION_CAPTURED_MESSAGE);
        broadcast.setPackage(getPackageName());
        broadcast.putExtra("id", id);
        broadcast.putExtra("phoneNumber", sender);
        broadcast.putExtra("body", body);
        broadcast.putExtra("timestamp", timestamp);
        broadcast.putExtra("source", source);
        sendBroadcast(broadcast);
    }

    public static synchronized void saveCapturedMessage(
        Context context,
        String id,
        String sender,
        String body,
        long timestamp,
        String source
    ) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_MESSAGES, "[]");
            JSONArray existing = new JSONArray(raw);

            // Deduplicate identical sender+body within 15 seconds
            for (int i = 0; i < Math.min(existing.length(), 15); i++) {
                JSONObject item = existing.optJSONObject(i);
                if (item == null) continue;
                String prevBody = item.optString("body", "");
                long prevTs = item.optLong("timestamp", 0L);
                if (prevBody.equals(body) && Math.abs(timestamp - prevTs) < 15000L) {
                    return;
                }
            }

            JSONObject entry = new JSONObject();
            entry.put("id", id);
            entry.put("phoneNumber", sender);
            entry.put("body", body);
            entry.put("timestamp", timestamp);
            entry.put("source", source);

            JSONArray updated = new JSONArray();
            updated.put(entry);
            for (int i = 0; i < existing.length() && updated.length() < MAX_STORED; i++) {
                updated.put(existing.get(i));
            }

            prefs.edit().putString(KEY_MESSAGES, updated.toString()).apply();
        } catch (Exception ignored) {
            // Keep listener resilient
        }
    }

    public static synchronized JSONArray loadCapturedMessages(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_MESSAGES, "[]");
            return new JSONArray(raw);
        } catch (Exception e) {
            return new JSONArray();
        }
    }
}
