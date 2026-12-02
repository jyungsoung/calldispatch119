package com.drain119.calldispatch;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CallSmsBridgePlugin.class);
        captureInitialShareIntent(getIntent());
        super.onCreate(savedInstanceState);
    }

    private void captureInitialShareIntent(Intent intent) {
        if (intent == null) return;
        if (Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null && !text.trim().isEmpty()) {
                CallSmsBridgePlugin.setPendingSharedText(text.trim());
            }
        }
    }
}
