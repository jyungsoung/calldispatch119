package com.drain119.calldispatch;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

/**
 * Static manifest-registered BroadcastReceiver for incoming SMS so that
 * address-message alerts fire even when the app is completely closed in background.
 */
public class SmsIncomingReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) {
            return;
        }

        SmsMessage[] messages = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (messages == null || messages.length == 0) return;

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

        String body = bodyBuilder.toString().trim();
        if (body.isEmpty()) return;

        String id = "live_sms_" + timestamp + "_" + Math.abs((sender + body).hashCode());
        MessageNotificationListener.saveCapturedMessage(
            context.getApplicationContext(),
            id,
            sender,
            body,
            timestamp,
            "sms"
        );

        AddressNotificationHelper.maybeNotifyAddressMessage(
            context.getApplicationContext(),
            id,
            sender,
            body,
            timestamp,
            "sms"
        );

        Intent localBroadcast = new Intent(MessageNotificationListener.ACTION_CAPTURED_MESSAGE);
        localBroadcast.setPackage(context.getPackageName());
        localBroadcast.putExtra("id", id);
        localBroadcast.putExtra("phoneNumber", sender);
        localBroadcast.putExtra("body", body);
        localBroadcast.putExtra("timestamp", timestamp);
        localBroadcast.putExtra("source", "sms");
        context.sendBroadcast(localBroadcast);
    }
}
