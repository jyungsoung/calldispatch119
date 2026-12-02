package com.drain119.calldispatch;

import android.app.Notification;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Captures incoming message notifications from Korean SMS/RCS apps
 * (Samsung Messages 채팅+ RCS, Google Messages RCS, KakaoTalk).
 * Supports both MessagingStyle (EXTRA_MESSAGES) and standard EXTRA_BIG_TEXT / EXTRA_TEXT.
 */
public class MessageNotificationListener extends NotificationListenerService {

    public static final String PREFS_NAME = "calldispatch119_notif_messages";
    public static final String KEY_MESSAGES = "captured_messages_json";
    public static final String ACTION_CAPTURED_MESSAGE = "com.drain119.calldispatch.CAPTURED_MESSAGE";
    private static final int MAX_STORED = 150;

    private static final Set<String> MESSAGING_PACKAGES = new HashSet<>(Arrays.asList(
        "com.samsung.android.messaging",
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.lge.message",
        "com.skt.prod.dialer",
        "com.kt.olleh.istore.message",
        "com.lguplus.message"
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

        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) {
            return;
        }

        Bundle extras = notification.extras;
        String defaultSender = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE));
        String source = "rcs_notif";
        long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();

        // 1. Try MessagingStyle EXTRA_MESSAGES (used by Samsung Messages 채팅+ & Google Messages)
        boolean capturedFromMessagingStyle = false;
        Parcelable[] parcelables = extras.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (parcelables != null && parcelables.length > 0) {
            for (Parcelable p : parcelables) {
                if (!(p instanceof Bundle)) continue;
                Bundle msgBundle = (Bundle) p;
                String msgText = charSeqToString(msgBundle.getCharSequence("text"));
                if (msgText.isEmpty() || msgText.length() < 3) continue;

                String msgSender = charSeqToString(msgBundle.getCharSequence("sender"));
                // Skip user's own outgoing replies inside MessagingStyle history
                if ("나".equals(msgSender) || "Me".equalsIgnoreCase(msgSender) || "You".equalsIgnoreCase(msgSender)) {
                    continue;
                }
                if (msgSender.isEmpty()) msgSender = defaultSender;
                long msgTime = msgBundle.getLong("time", postTime);
                if (msgTime <= 0) msgTime = postTime;

                emitCaptured(msgSender, msgText, msgTime, source);
                capturedFromMessagingStyle = true;
            }
        }

        // 2. Fallback to EXTRA_BIG_TEXT / EXTRA_TEXT
        if (!capturedFromMessagingStyle) {
            String bigText = charSeqToString(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
            String text = charSeqToString(extras.getCharSequence(Notification.EXTRA_TEXT));
            String body = !bigText.isEmpty() ? bigText : text;
            if (!body.isEmpty() && body.length() >= 3) {
                emitCaptured(defaultSender, body, postTime, source);
            }
        }
    }

    private String charSeqToString(CharSequence cs) {
        return cs != null ? cs.toString().trim() : "";
    }

    private void emitCaptured(String sender, String body, long timestamp, String source) {
        String id = source + "_" + timestamp + "_" + Math.abs((sender + body).hashCode());
        boolean inserted = saveCapturedMessage(
            getApplicationContext(),
            id,
            sender,
            body,
            timestamp,
            source
        );
        if (!inserted) return;

        // Post app notification if this incoming message contains a Korean address
        AddressNotificationHelper.maybeNotifyAddressMessage(
            getApplicationContext(),
            id,
            sender,
            body,
            timestamp,
            source
        );

        Intent broadcast = new Intent(ACTION_CAPTURED_MESSAGE);
        broadcast.setPackage(getPackageName());
        broadcast.putExtra("id", id);
        broadcast.putExtra("phoneNumber", sender);
        broadcast.putExtra("body", body);
        broadcast.putExtra("timestamp", timestamp);
        broadcast.putExtra("source", source);
        sendBroadcast(broadcast);
    }

    public static synchronized boolean saveCapturedMessage(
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

            // Deduplicate identical body within 60 seconds
            for (int i = 0; i < Math.min(existing.length(), 25); i++) {
                JSONObject item = existing.optJSONObject(i);
                if (item == null) continue;
                String prevBody = item.optString("body", "");
                long prevTs = item.optLong("timestamp", 0L);
                if (prevBody.equals(body) && Math.abs(timestamp - prevTs) < 60000L) {
                    return false;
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
            return true;
        } catch (Exception ignored) {
            return false;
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
