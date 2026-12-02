package com.drain119.calldispatch;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CallLog;
import android.provider.Settings;
import android.provider.Telephony;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@CapacitorPlugin(
    name = "CallSmsBridge",
    permissions = {
        @Permission(
            alias = "callLog",
            strings = { Manifest.permission.READ_CALL_LOG }
        ),
        @Permission(
            alias = "sms",
            strings = {
                Manifest.permission.READ_SMS,
                Manifest.permission.RECEIVE_SMS
            }
        ),
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class CallSmsBridgePlugin extends Plugin {

    private BroadcastReceiver notifMessageReceiver;
    private static volatile String pendingSharedText = null;
    private static volatile JSObject pendingNotificationSms = null;

    private static class CollectedMessage {
        String id;
        String phoneNumber;
        String body;
        long timestamp;
        String source; // "sms" | "mms" | "rcs_db" | "rcs_notif"
    }

    public static void setPendingSharedText(String text) {
        pendingSharedText = text;
    }

    public static void setPendingNotificationSms(
        String id,
        String sender,
        String body,
        long timestamp,
        String source
    ) {
        JSObject obj = new JSObject();
        obj.put("id", id != null ? id : "notif_" + timestamp);
        obj.put("phoneNumber", sender != null ? sender : "");
        obj.put("body", body != null ? body : "");
        obj.put("timestamp", timestamp);
        obj.put("source", source != null ? source : "rcs_notif");
        pendingNotificationSms = obj;
    }

    @Override
    public void load() {
        super.load();
        registerNotifMessageReceiver();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIncomingIntent(intent);
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        if (Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
            String shared = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (shared != null && !shared.trim().isEmpty()) {
                pendingSharedText = shared.trim();
                JSObject payload = new JSObject();
                payload.put("text", pendingSharedText);
                notifyListeners("sharedTextReceived", payload, true);
            }
            return;
        }

        String notifBody = intent.getStringExtra(AddressNotificationHelper.EXTRA_BODY);
        if (notifBody != null && !notifBody.trim().isEmpty()) {
            String id = intent.getStringExtra(AddressNotificationHelper.EXTRA_SMS_ID);
            String sender = intent.getStringExtra(AddressNotificationHelper.EXTRA_SENDER);
            long ts = intent.getLongExtra(AddressNotificationHelper.EXTRA_TIMESTAMP, System.currentTimeMillis());
            String source = intent.getStringExtra(AddressNotificationHelper.EXTRA_SOURCE);
            setPendingNotificationSms(id, sender, notifBody.trim(), ts, source);
            JSObject enriched = enrichNotificationPayload(pendingNotificationSms);
            pendingNotificationSms = null;
            notifyListeners("notificationSmsTapped", enriched, true);
        }
    }

    private JSObject enrichNotificationPayload(JSObject raw) {
        JSObject out = new JSObject();
        String id = raw.getString("id", "notif_" + System.currentTimeMillis());
        String phoneOrSender = raw.getString("phoneNumber", "").trim();
        String body = raw.getString("body", "");
        long ts = raw.optLong("timestamp", System.currentTimeMillis());
        String source = raw.getString("source", "rcs_notif");

        String resolvedPhone = phoneOrSender;
        String senderName = "";
        if (!phoneOrSender.isEmpty() && phoneOrSender.replaceAll("\\D", "").length() < 7) {
            senderName = phoneOrSender;
            Map<String, String> nameMap = buildContactNameToPhoneMap();
            String mapped = nameMap.get(phoneOrSender);
            if (mapped != null && !mapped.isEmpty()) {
                resolvedPhone = mapped;
            }
        }

        out.put("id", id);
        out.put("phoneNumber", resolvedPhone);
        out.put("senderName", senderName);
        out.put("body", body);
        out.put("timestamp", ts);
        out.put("source", source);
        return out;
    }

    @PluginMethod
    public void consumePendingSharedText(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("text", pendingSharedText != null ? pendingSharedText : "");
        pendingSharedText = null;
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingNotificationSms(PluginCall call) {
        JSObject ret = new JSObject();
        if (pendingNotificationSms != null) {
            ret.put("sms", enrichNotificationPayload(pendingNotificationSms));
            pendingNotificationSms = null;
        } else {
            ret.put("sms", null);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getAddressAlertSettings(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("enabled", AddressNotificationHelper.isAlertEnabled(getContext()));
        ret.put("postPermissionGranted", AddressNotificationHelper.hasPostNotificationPermission(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void setAddressAlertEnabled(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        AddressNotificationHelper.setAlertEnabled(getContext(), enabled);
        JSObject ret = new JSObject();
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void sendTestAddressNotification(PluginCall call) {
        if (!AddressNotificationHelper.hasPostNotificationPermission(getContext())) {
            call.reject("POST_NOTIFICATIONS permission not granted");
            return;
        }
        long now = System.currentTimeMillis();
        AddressNotificationHelper.showAddressNotification(
            getContext(),
            "test_notif_" + now,
            "테스트 고객 (010-1234-5678)",
            "송파구 신천동 1차 장미아파트 8동 908호\n싱크대 하수구 역류 점검 요청",
            now,
            "sms"
        );
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        unregisterReceivers();
        super.handleOnDestroy();
    }

    private void registerNotifMessageReceiver() {
        if (notifMessageReceiver != null) return;
        notifMessageReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!MessageNotificationListener.ACTION_CAPTURED_MESSAGE.equals(intent.getAction())) {
                    return;
                }
                JSObject raw = new JSObject();
                raw.put("id", intent.getStringExtra("id"));
                raw.put("phoneNumber", intent.getStringExtra("phoneNumber"));
                raw.put("body", intent.getStringExtra("body"));
                raw.put("timestamp", intent.getLongExtra("timestamp", System.currentTimeMillis()));
                raw.put("source", intent.getStringExtra("source"));
                notifyListeners("smsReceived", enrichNotificationPayload(raw));
            }
        };

        IntentFilter filter = new IntentFilter(MessageNotificationListener.ACTION_CAPTURED_MESSAGE);
        ContextCompat.registerReceiver(
            getContext(),
            notifMessageReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    private void unregisterReceivers() {
        if (notifMessageReceiver != null) {
            try {
                getContext().unregisterReceiver(notifMessageReceiver);
            } catch (IllegalArgumentException ignored) {
            }
            notifMessageReceiver = null;
        }
    }

    private boolean isNotificationListenerEnabled() {
        try {
            String flat = Settings.Secure.getString(
                getContext().getContentResolver(),
                "enabled_notification_listeners"
            );
            if (flat == null || flat.isEmpty()) return false;
            ComponentName cn = new ComponentName(getContext(), MessageNotificationListener.class);
            String fullName = cn.flattenToString();
            String shortName = cn.flattenToShortString();
            return flat.contains(fullName) || flat.contains(shortName);
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void checkNotificationAccess(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", isNotificationListenerEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open notification access settings", e);
        }
    }

    @PluginMethod
    public void getRecentCalls(PluginCall call) {
        if (getPermissionState("callLog") != PermissionState.GRANTED) {
            call.reject("READ_CALL_LOG permission not granted");
            return;
        }

        int limit = call.getInt("limit", 100);
        int daysBack = call.getInt("daysBack", 14);
        long cutoff = System.currentTimeMillis() - (daysBack * 24L * 60L * 60L * 1000L);

        JSArray results = new JSArray();
        String[] projection = new String[] {
            CallLog.Calls._ID,
            CallLog.Calls.NUMBER,
            CallLog.Calls.CACHED_NAME,
            CallLog.Calls.TYPE,
            CallLog.Calls.DATE,
            CallLog.Calls.DURATION
        };

        String selection = CallLog.Calls.DATE + " >= ?";
        String[] selectionArgs = new String[] { String.valueOf(cutoff) };
        String sortOrder = CallLog.Calls.DATE + " DESC";

        try (Cursor cursor = getContext().getContentResolver().query(
            CallLog.Calls.CONTENT_URI,
            projection,
            selection,
            selectionArgs,
            sortOrder
        )) {
            if (cursor != null) {
                int idIdx = cursor.getColumnIndex(CallLog.Calls._ID);
                int numIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER);
                int nameIdx = cursor.getColumnIndex(CallLog.Calls.CACHED_NAME);
                int typeIdx = cursor.getColumnIndex(CallLog.Calls.TYPE);
                int dateIdx = cursor.getColumnIndex(CallLog.Calls.DATE);
                int durIdx = cursor.getColumnIndex(CallLog.Calls.DURATION);

                int count = 0;
                while (cursor.moveToNext() && count < limit) {
                    String phone = numIdx >= 0 ? cursor.getString(numIdx) : "";
                    if (phone == null || phone.trim().isEmpty()) {
                        continue;
                    }
                    int rawType = typeIdx >= 0 ? cursor.getInt(typeIdx) : CallLog.Calls.INCOMING_TYPE;

                    JSObject entry = new JSObject();
                    entry.put("id", idIdx >= 0 ? cursor.getString(idIdx) : String.valueOf(count));
                    entry.put("phoneNumber", phone);
                    entry.put("contactName", nameIdx >= 0 ? cursor.getString(nameIdx) : null);
                    entry.put("callType", mapCallType(rawType));
                    entry.put("timestamp", dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L);
                    entry.put("durationSeconds", durIdx >= 0 ? cursor.getInt(durIdx) : 0);
                    results.put(entry);
                    count++;
                }
            }
        } catch (SecurityException e) {
            call.reject("Permission denied reading call log", e);
            return;
        } catch (Exception e) {
            call.reject("Failed to query call log", e);
            return;
        }

        JSObject ret = new JSObject();
        ret.put("calls", results);
        call.resolve(ret);
    }

    private String mapCallType(int rawType) {
        switch (rawType) {
            case CallLog.Calls.OUTGOING_TYPE:
                return "outgoing";
            case CallLog.Calls.MISSED_TYPE:
                return "missed";
            case CallLog.Calls.REJECTED_TYPE:
                return "rejected";
            case CallLog.Calls.INCOMING_TYPE:
            default:
                return "incoming";
        }
    }

    /**
     * Reads incoming messages from:
     * 1. Telephony.Sms.Inbox (SMS + Google Messages RCS)
     * 2. Telephony.Mms.Inbox (Korean LMS long text messages & MMS)
     * 3. Samsung RCS provider (content://im/chat) when accessible on Galaxy devices
     * 4. Captured notifications (Samsung 채팅+ RCS & KakaoTalk notifications)
     */
    @PluginMethod
    public void getRecentSms(PluginCall call) {
        boolean smsGranted = getPermissionState("sms") == PermissionState.GRANTED;
        boolean notifGranted = isNotificationListenerEnabled();

        if (!smsGranted && !notifGranted) {
            call.reject("READ_SMS permission not granted");
            return;
        }

        int limit = call.getInt("limit", 120);
        int daysBack = call.getInt("daysBack", 14);
        long cutoffMs = System.currentTimeMillis() - (daysBack * 24L * 60L * 60L * 1000L);

        List<CollectedMessage> allMessages = new ArrayList<>();
        int smsCount = 0;
        int mmsCount = 0;
        int rcsDbCount = 0;
        int notifCount = 0;

        if (smsGranted) {
            List<CollectedMessage> smsItems = readSmsInbox(limit, cutoffMs);
            smsCount = smsItems.size();
            allMessages.addAll(smsItems);

            List<CollectedMessage> mmsItems = readMmsInbox(limit, cutoffMs);
            mmsCount = mmsItems.size();
            allMessages.addAll(mmsItems);

            List<CollectedMessage> rcsDbItems = readSamsungRcsInbox(limit, cutoffMs);
            rcsDbCount = rcsDbItems.size();
            allMessages.addAll(rcsDbItems);
        }

        List<CollectedMessage> notifItems = readNotificationMessages(cutoffMs);
        notifCount = notifItems.size();
        allMessages.addAll(notifItems);

        // Build name -> phone map from recent CallLog to resolve notification sender names
        Map<String, String> nameToPhone = buildContactNameToPhoneMap();

        Collections.sort(allMessages, new Comparator<CollectedMessage>() {
            @Override
            public int compare(CollectedMessage a, CollectedMessage b) {
                return Long.compare(b.timestamp, a.timestamp);
            }
        });

        JSArray results = new JSArray();
        Set<String> seenKeys = new HashSet<>();
        int emitted = 0;
        for (CollectedMessage m : allMessages) {
            if (emitted >= limit) break;
            if (m.body == null || m.body.trim().isEmpty()) continue;

            String bucket = String.valueOf(m.timestamp / 60000L);
            String dedupKey = m.body.trim() + "|" + bucket;
            if (seenKeys.contains(dedupKey)) {
                continue;
            }
            seenKeys.add(dedupKey);

            String phoneOrSender = m.phoneNumber != null ? m.phoneNumber.trim() : "";
            String resolvedPhone = phoneOrSender;
            String senderName = "";
            // If phoneOrSender is a saved contact name (no digits), resolve phone from CallLog
            if (!phoneOrSender.isEmpty() && phoneOrSender.replaceAll("\\D", "").length() < 7) {
                senderName = phoneOrSender;
                String mapped = nameToPhone.get(phoneOrSender);
                if (mapped != null && !mapped.isEmpty()) {
                    resolvedPhone = mapped;
                }
            }

            JSObject entry = new JSObject();
            entry.put("id", m.id);
            entry.put("phoneNumber", resolvedPhone);
            entry.put("senderName", senderName);
            entry.put("body", m.body.trim());
            entry.put("timestamp", m.timestamp);
            entry.put("source", m.source);
            results.put(entry);
            emitted++;
        }

        JSObject ret = new JSObject();
        ret.put("messages", results);
        ret.put("smsCount", smsCount);
        ret.put("mmsCount", mmsCount);
        ret.put("rcsDbCount", rcsDbCount);
        ret.put("notificationCount", notifCount);
        ret.put("notificationAccessGranted", notifGranted);
        call.resolve(ret);
    }

    private Map<String, String> buildContactNameToPhoneMap() {
        Map<String, String> map = new HashMap<>();
        if (getPermissionState("callLog") != PermissionState.GRANTED) {
            return map;
        }
        try (Cursor cursor = getContext().getContentResolver().query(
            CallLog.Calls.CONTENT_URI,
            new String[] { CallLog.Calls.CACHED_NAME, CallLog.Calls.NUMBER },
            CallLog.Calls.CACHED_NAME + " IS NOT NULL",
            null,
            CallLog.Calls.DATE + " DESC"
        )) {
            if (cursor != null) {
                int nameIdx = cursor.getColumnIndex(CallLog.Calls.CACHED_NAME);
                int numIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER);
                int count = 0;
                while (cursor.moveToNext() && count < 300) {
                    String name = nameIdx >= 0 ? cursor.getString(nameIdx) : null;
                    String num = numIdx >= 0 ? cursor.getString(numIdx) : null;
                    if (name != null && !name.trim().isEmpty() && num != null && !num.trim().isEmpty()) {
                        if (!map.containsKey(name.trim())) {
                            map.put(name.trim(), num.trim());
                        }
                    }
                    count++;
                }
            }
        } catch (Exception ignored) {
        }
        return map;
    }

    private List<CollectedMessage> readSmsInbox(int limit, long cutoffMs) {
        List<CollectedMessage> list = new ArrayList<>();
        String[] projection = new String[] {
            Telephony.Sms._ID,
            Telephony.Sms.ADDRESS,
            Telephony.Sms.BODY,
            Telephony.Sms.DATE
        };
        String selection = Telephony.Sms.DATE + " >= ?";
        String[] selectionArgs = new String[] { String.valueOf(cutoffMs) };
        String sortOrder = Telephony.Sms.DATE + " DESC";

        try (Cursor cursor = getContext().getContentResolver().query(
            Telephony.Sms.Inbox.CONTENT_URI,
            projection,
            selection,
            selectionArgs,
            sortOrder
        )) {
            if (cursor != null) {
                int idIdx = cursor.getColumnIndex(Telephony.Sms._ID);
                int addrIdx = cursor.getColumnIndex(Telephony.Sms.ADDRESS);
                int bodyIdx = cursor.getColumnIndex(Telephony.Sms.BODY);
                int dateIdx = cursor.getColumnIndex(Telephony.Sms.DATE);

                int count = 0;
                while (cursor.moveToNext() && count < limit) {
                    String body = bodyIdx >= 0 ? cursor.getString(bodyIdx) : "";
                    if (body == null || body.trim().isEmpty()) continue;

                    CollectedMessage msg = new CollectedMessage();
                    msg.id = "sms_" + (idIdx >= 0 ? cursor.getString(idIdx) : count);
                    msg.phoneNumber = addrIdx >= 0 ? cursor.getString(addrIdx) : "";
                    msg.body = body;
                    msg.timestamp = dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L;
                    msg.source = "sms";
                    list.add(msg);
                    count++;
                }
            }
        } catch (Exception ignored) {
        }
        return list;
    }

    private List<CollectedMessage> readMmsInbox(int limit, long cutoffMs) {
        List<CollectedMessage> list = new ArrayList<>();
        long cutoffSec = cutoffMs / 1000L;

        String[] projection = new String[] {
            Telephony.Mms._ID,
            Telephony.Mms.DATE,
            Telephony.Mms.SUBJECT
        };
        String selection = Telephony.Mms.DATE + " >= ?";
        String[] selectionArgs = new String[] { String.valueOf(cutoffSec) };
        String sortOrder = Telephony.Mms.DATE + " DESC";

        try (Cursor cursor = getContext().getContentResolver().query(
            Telephony.Mms.Inbox.CONTENT_URI,
            projection,
            selection,
            selectionArgs,
            sortOrder
        )) {
            if (cursor != null) {
                int idIdx = cursor.getColumnIndex(Telephony.Mms._ID);
                int dateIdx = cursor.getColumnIndex(Telephony.Mms.DATE);
                int subIdx = cursor.getColumnIndex(Telephony.Mms.SUBJECT);

                int count = 0;
                while (cursor.moveToNext() && count < limit) {
                    String mmsId = idIdx >= 0 ? cursor.getString(idIdx) : null;
                    if (mmsId == null) continue;

                    long rawDate = dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L;
                    long tsMs = rawDate < 100000000000L ? rawDate * 1000L : rawDate;

                    String textBody = readMmsTextBody(mmsId);
                    String subject = subIdx >= 0 ? cursor.getString(subIdx) : "";
                    if ((textBody == null || textBody.trim().isEmpty()) && subject != null) {
                        textBody = subject;
                    }
                    if (textBody == null || textBody.trim().isEmpty()) {
                        continue;
                    }

                    String sender = readMmsSenderAddress(mmsId);

                    CollectedMessage msg = new CollectedMessage();
                    msg.id = "mms_" + mmsId;
                    msg.phoneNumber = sender;
                    msg.body = textBody.trim();
                    msg.timestamp = tsMs;
                    msg.source = "mms";
                    list.add(msg);
                    count++;
                }
            }
        } catch (Exception ignored) {
        }
        return list;
    }

    /**
     * Attempts to read past Samsung Messages 채팅+ (RCS) messages from content://im/chat.
     * Safely resolves sender phone via remote_uri OR content://im/participant (by chat_id),
     * and skips outgoing messages (direction == 1).
     */
    private List<CollectedMessage> readSamsungRcsInbox(int limit, long cutoffMs) {
        List<CollectedMessage> list = new ArrayList<>();
        Map<String, String> chatIdToPhone = readSamsungRcsParticipants();

        Uri rcsUri = Uri.parse("content://im/chat");
        try (Cursor cursor = getContext().getContentResolver().query(
            rcsUri,
            null,
            null,
            null,
            "_id DESC"
        )) {
            if (cursor == null) return list;

            int idIdx = findColumn(cursor, "_id");
            int chatIdIdx = findColumn(cursor, "chat_id", "session_id", "thread_id");
            int bodyIdx = findColumn(cursor, "body", "text", "message");
            int addrIdx = findColumn(cursor, "remote_uri", "address", "sender", "participants");
            int dateIdx = findColumn(cursor, "date", "sent_timestamp", "inserted_timestamp", "timestamp");
            int dirIdx = findColumn(cursor, "direction");

            if (bodyIdx < 0) return list;

            int count = 0;
            while (cursor.moveToNext() && count < limit) {
                // On Samsung im/chat: direction 0 = incoming, 1 = outgoing
                if (dirIdx >= 0) {
                    int dir = cursor.getInt(dirIdx);
                    if (dir != 0) continue;
                }

                String body = cursor.getString(bodyIdx);
                if (body == null || body.trim().isEmpty()) continue;

                long rawDate = dateIdx >= 0 ? cursor.getLong(dateIdx) : System.currentTimeMillis();
                long tsMs = rawDate < 100000000000L ? rawDate * 1000L : rawDate;
                if (tsMs < cutoffMs) continue;

                String rawAddr = addrIdx >= 0 ? cursor.getString(addrIdx) : "";
                String cleanAddr = cleanRcsUri(rawAddr);
                if (cleanAddr.isEmpty() && chatIdIdx >= 0) {
                    String chatId = cursor.getString(chatIdIdx);
                    if (chatId != null && chatIdToPhone.containsKey(chatId)) {
                        cleanAddr = chatIdToPhone.get(chatId);
                    }
                }

                CollectedMessage msg = new CollectedMessage();
                msg.id = "rcs_db_" + (idIdx >= 0 ? cursor.getString(idIdx) : count);
                msg.phoneNumber = cleanAddr;
                msg.body = body.trim();
                msg.timestamp = tsMs;
                msg.source = "rcs_db";
                list.add(msg);
                count++;
            }
        } catch (Exception ignored) {
            // Samsung One UI may restrict content://im/chat on some firmware versions
        }
        return list;
    }

    private Map<String, String> readSamsungRcsParticipants() {
        Map<String, String> map = new HashMap<>();
        String[] uris = new String[] {
            "content://im/participant",
            "content://im/session"
        };
        for (String uriStr : uris) {
            try (Cursor cursor = getContext().getContentResolver().query(
                Uri.parse(uriStr),
                null,
                null,
                null,
                null
            )) {
                if (cursor == null) continue;
                int chatIdIdx = findColumn(cursor, "chat_id", "_id", "session_id");
                int uriIdx = findColumn(cursor, "uri", "remote_uri", "address", "participants");
                if (chatIdIdx < 0 || uriIdx < 0) continue;

                int count = 0;
                while (cursor.moveToNext() && count < 500) {
                    String cid = cursor.getString(chatIdIdx);
                    String rawUri = cursor.getString(uriIdx);
                    String phone = cleanRcsUri(rawUri);
                    if (cid != null && !phone.isEmpty() && !map.containsKey(cid)) {
                        map.put(cid, phone);
                    }
                    count++;
                }
            } catch (Exception ignored) {
            }
        }
        return map;
    }

    private int findColumn(Cursor cursor, String... names) {
        for (String name : names) {
            int idx = cursor.getColumnIndex(name);
            if (idx >= 0) return idx;
        }
        return -1;
    }

    private String cleanRcsUri(String raw) {
        if (raw == null) return "";
        String cleaned = raw.trim();
        if (cleaned.startsWith("tel:")) cleaned = cleaned.substring(4);
        if (cleaned.startsWith("sip:")) cleaned = cleaned.substring(4);
        int atIdx = cleaned.indexOf('@');
        if (atIdx > 0) cleaned = cleaned.substring(0, atIdx);
        int semiIdx = cleaned.indexOf(';');
        if (semiIdx > 0) cleaned = cleaned.substring(0, semiIdx);
        return cleaned.trim();
    }

    private String readMmsTextBody(String mmsId) {
        StringBuilder sb = new StringBuilder();
        Uri partUri = Uri.parse("content://mms/part");
        String selection = "mid = ?";
        String[] selectionArgs = new String[] { mmsId };

        try (Cursor cursor = getContext().getContentResolver().query(
            partUri,
            new String[] { "_id", "ct", "_data", "text" },
            selection,
            selectionArgs,
            null
        )) {
            if (cursor != null) {
                int idIdx = cursor.getColumnIndex("_id");
                int ctIdx = cursor.getColumnIndex("ct");
                int dataIdx = cursor.getColumnIndex("_data");
                int textIdx = cursor.getColumnIndex("text");

                while (cursor.moveToNext()) {
                    String ct = ctIdx >= 0 ? cursor.getString(ctIdx) : "";
                    if (!"text/plain".equals(ct)) continue;

                    String dataPath = dataIdx >= 0 ? cursor.getString(dataIdx) : null;
                    String partText = "";
                    if (dataPath != null) {
                        String partId = idIdx >= 0 ? cursor.getString(idIdx) : null;
                        if (partId != null) {
                            partText = readMmsPartStream(partId);
                        }
                    } else if (textIdx >= 0) {
                        partText = cursor.getString(textIdx);
                    }

                    if (partText != null && !partText.isEmpty()) {
                        if (sb.length() > 0) sb.append("\n");
                        sb.append(partText);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return sb.toString();
    }

    private String readMmsPartStream(String partId) {
        Uri uri = Uri.parse("content://mms/part/" + partId);
        StringBuilder sb = new StringBuilder();
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            if (is != null) {
                BufferedReader reader = new BufferedReader(
                    new InputStreamReader(is, StandardCharsets.UTF_8)
                );
                String line;
                while ((line = reader.readLine()) != null) {
                    if (sb.length() > 0) sb.append("\n");
                    sb.append(line);
                }
            }
        } catch (Exception ignored) {
        }
        return sb.toString();
    }

    private String readMmsSenderAddress(String mmsId) {
        Uri addrUri = Uri.parse("content://mms/" + mmsId + "/addr");
        try (Cursor cursor = getContext().getContentResolver().query(
            addrUri,
            new String[] { "address", "type" },
            "type = 137",
            null,
            null
        )) {
            if (cursor != null && cursor.moveToFirst()) {
                int addrIdx = cursor.getColumnIndex("address");
                String addr = addrIdx >= 0 ? cursor.getString(addrIdx) : "";
                if (addr != null && !"insert-address-token".equals(addr)) {
                    return addr;
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private List<CollectedMessage> readNotificationMessages(long cutoffMs) {
        List<CollectedMessage> list = new ArrayList<>();
        JSONArray arr = MessageNotificationListener.loadCapturedMessages(getContext());
        for (int i = 0; i < arr.length(); i++) {
            JSONObject obj = arr.optJSONObject(i);
            if (obj == null) continue;
            long ts = obj.optLong("timestamp", 0L);
            if (ts < cutoffMs) continue;
            String src = obj.optString("source", "rcs_notif");
            if ("kakao_notif".equals(src)) continue;

            CollectedMessage msg = new CollectedMessage();
            msg.id = obj.optString("id", "notif_" + i);
            msg.phoneNumber = obj.optString("phoneNumber", "");
            msg.body = obj.optString("body", "");
            msg.timestamp = ts;
            msg.source = src;
            list.add(msg);
        }
        return list;
    }

    @PluginMethod
    public void shareToKakaoTalk(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.isEmpty()) {
            call.reject("Text is required");
            return;
        }

        Intent kakaoIntent = new Intent(Intent.ACTION_SEND);
        kakaoIntent.setType("text/plain");
        kakaoIntent.putExtra(Intent.EXTRA_TEXT, text);
        kakaoIntent.setPackage("com.kakao.talk");
        kakaoIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        JSObject ret = new JSObject();
        if (kakaoIntent.resolveActivity(getContext().getPackageManager()) != null) {
            getContext().startActivity(kakaoIntent);
            ret.put("launchedKakao", true);
            call.resolve(ret);
            return;
        }

        Intent chooser = Intent.createChooser(
            new Intent(Intent.ACTION_SEND)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, text),
            "카톡 오더 공유"
        );
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(chooser);
        ret.put("launchedKakao", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void dialPhone(PluginCall call) {
        String phone = call.getString("phoneNumber", "");
        if (phone == null || phone.trim().isEmpty()) {
            call.reject("Phone number is required");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone.trim()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openMapNavigation(PluginCall call) {
        String address = call.getString("address", "");
        String app = call.getString("app", "naver");
        if (address == null || address.trim().isEmpty()) {
            call.reject("Address is required");
            return;
        }

        String encoded = Uri.encode(address.trim());
        Uri targetUri;
        if ("kakao".equals(app)) {
            targetUri = Uri.parse("kakaomap://search?q=" + encoded);
        } else if ("tmap".equals(app)) {
            targetUri = Uri.parse("tmap://search?name=" + encoded);
        } else if ("naver".equals(app)) {
            targetUri = Uri.parse(
                "nmap://search?query=" + encoded + "&appname=" + getContext().getPackageName()
            );
        } else {
            targetUri = Uri.parse("geo:0,0?q=" + encoded);
        }

        Intent mapIntent = new Intent(Intent.ACTION_VIEW, targetUri);
        mapIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (mapIntent.resolveActivity(getContext().getPackageManager()) != null) {
            getContext().startActivity(mapIntent);
            call.resolve();
            return;
        }

        Intent geoIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + encoded));
        geoIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (geoIntent.resolveActivity(getContext().getPackageManager()) != null) {
            getContext().startActivity(geoIntent);
            call.resolve();
            return;
        }

        Intent webIntent = new Intent(
            Intent.ACTION_VIEW,
            Uri.parse("https://map.naver.com/v5/search/" + encoded)
        );
        webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(webIntent);
        call.resolve();
    }
}
