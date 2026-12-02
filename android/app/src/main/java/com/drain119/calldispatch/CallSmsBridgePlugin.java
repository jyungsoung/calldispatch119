package com.drain119.calldispatch;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CallLog;
import android.provider.Telephony;
import android.telephony.SmsMessage;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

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
        )
    }
)
public class CallSmsBridgePlugin extends Plugin {

    private BroadcastReceiver smsReceiver;

    @Override
    public void load() {
        super.load();
        registerSmsReceiver();
    }

    @Override
    protected void handleOnDestroy() {
        unregisterSmsReceiver();
        super.handleOnDestroy();
    }

    private void registerSmsReceiver() {
        if (smsReceiver != null) {
            return;
        }
        smsReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) {
                    return;
                }
                SmsMessage[] messages = Telephony.Sms.Intents.getMessagesFromIntent(intent);
                if (messages == null || messages.length == 0) {
                    return;
                }
                String sender = "";
                StringBuilder bodyBuilder = new StringBuilder();
                long timestamp = System.currentTimeMillis();
                for (SmsMessage msg : messages) {
                    if (msg == null) continue;
                    if (sender.isEmpty() && msg.getDisplayOriginatingAddress() != null) {
                        sender = msg.getDisplayOriginatingAddress();
                    }
                    if (msg.getDisplayMessageBody() != null) {
                        bodyBuilder.append(msg.getDisplayMessageBody());
                    }
                    if (msg.getTimestampMillis() > 0) {
                        timestamp = msg.getTimestampMillis();
                    }
                }
                JSObject payload = new JSObject();
                payload.put("id", "live_" + timestamp);
                payload.put("phoneNumber", sender);
                payload.put("body", bodyBuilder.toString());
                payload.put("timestamp", timestamp);
                notifyListeners("smsReceived", payload);
            }
        };

        IntentFilter filter = new IntentFilter(Telephony.Sms.Intents.SMS_RECEIVED_ACTION);
        ContextCompat.registerReceiver(
            getContext(),
            smsReceiver,
            filter,
            ContextCompat.RECEIVER_EXPORTED
        );
    }

    private void unregisterSmsReceiver() {
        if (smsReceiver != null) {
            try {
                getContext().unregisterReceiver(smsReceiver);
            } catch (IllegalArgumentException ignored) {
                // Receiver already unregistered
            }
            smsReceiver = null;
        }
    }

    @PluginMethod
    public void getRecentCalls(PluginCall call) {
        if (getPermissionState("callLog") != PermissionState.GRANTED) {
            call.reject("READ_CALL_LOG permission not granted");
            return;
        }

        int limit = call.getInt("limit", 60);
        int daysBack = call.getInt("daysBack", 7);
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
                    String callType = mapCallType(rawType);

                    JSObject entry = new JSObject();
                    entry.put("id", idIdx >= 0 ? cursor.getString(idIdx) : String.valueOf(count));
                    entry.put("phoneNumber", phone);
                    entry.put("contactName", nameIdx >= 0 ? cursor.getString(nameIdx) : null);
                    entry.put("callType", callType);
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

    @PluginMethod
    public void getRecentSms(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("READ_SMS permission not granted");
            return;
        }

        int limit = call.getInt("limit", 60);
        int daysBack = call.getInt("daysBack", 7);
        long cutoff = System.currentTimeMillis() - (daysBack * 24L * 60L * 60L * 1000L);

        JSArray results = new JSArray();
        String[] projection = new String[] {
            Telephony.Sms._ID,
            Telephony.Sms.ADDRESS,
            Telephony.Sms.BODY,
            Telephony.Sms.DATE
        };

        String selection = Telephony.Sms.DATE + " >= ?";
        String[] selectionArgs = new String[] { String.valueOf(cutoff) };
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
                    String sender = addrIdx >= 0 ? cursor.getString(addrIdx) : "";
                    String body = bodyIdx >= 0 ? cursor.getString(bodyIdx) : "";
                    if (body == null || body.trim().isEmpty()) {
                        continue;
                    }
                    JSObject entry = new JSObject();
                    entry.put("id", idIdx >= 0 ? cursor.getString(idIdx) : String.valueOf(count));
                    entry.put("phoneNumber", sender != null ? sender : "");
                    entry.put("body", body);
                    entry.put("timestamp", dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L);
                    results.put(entry);
                    count++;
                }
            }
        } catch (SecurityException e) {
            call.reject("Permission denied reading SMS", e);
            return;
        } catch (Exception e) {
            call.reject("Failed to query SMS inbox", e);
            return;
        }

        JSObject ret = new JSObject();
        ret.put("messages", results);
        call.resolve(ret);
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
