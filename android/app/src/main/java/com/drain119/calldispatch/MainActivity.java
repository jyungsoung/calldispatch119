package com.drain119.calldispatch;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CallSmsBridgePlugin.class);
        AddressNotificationHelper.ensureChannel(this);
        captureLaunchIntent(getIntent());
        super.onCreate(savedInstanceState);
        configureSystemBarsAndInsets();
    }

    private void configureSystemBarsAndInsets() {
        View decorView = getWindow().getDecorView();
        decorView.setBackgroundColor(Color.WHITE);

        WindowInsetsControllerCompat controller =
            new WindowInsetsControllerCompat(getWindow(), decorView);
        controller.setAppearanceLightStatusBars(true);
        controller.setAppearanceLightNavigationBars(true);

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
    }

    private void captureLaunchIntent(Intent intent) {
        if (intent == null) return;
        if (Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null && !text.trim().isEmpty()) {
                CallSmsBridgePlugin.setPendingSharedText(text.trim());
            }
            return;
        }
        String notifBody = intent.getStringExtra(AddressNotificationHelper.EXTRA_BODY);
        if (notifBody != null && !notifBody.trim().isEmpty()) {
            CallSmsBridgePlugin.setPendingNotificationSms(
                intent.getStringExtra(AddressNotificationHelper.EXTRA_SMS_ID),
                intent.getStringExtra(AddressNotificationHelper.EXTRA_SENDER),
                notifBody.trim(),
                intent.getLongExtra(AddressNotificationHelper.EXTRA_TIMESTAMP, System.currentTimeMillis()),
                intent.getStringExtra(AddressNotificationHelper.EXTRA_SOURCE)
            );
        }
    }
}
