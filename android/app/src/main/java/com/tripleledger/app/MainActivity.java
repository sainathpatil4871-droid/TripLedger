package com.tripleledger.app;

import android.content.ContentResolver;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_IMAGE_DIM = 1400;
    private static final int MAX_ENCODED_BYTES = 5 * 1024 * 1024;
    private static final int MAX_TEXT_CHARS = 4000;
    private static final int MAX_DELIVERY_ATTEMPTS = 20;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile String pendingSharedReceiptJson = null;
    private int deliveryAttempts = 0;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        allowScreenshots();
        handleIncomingShareIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingShareIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        allowScreenshots();
        if (pendingSharedReceiptJson != null) {
            deliveryAttempts = 0;
            scheduleReceiptDelivery();
        }
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        super.onDestroy();
    }

    private void allowScreenshots() {
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            setRecentsScreenshotEnabled(true);
        }
    }

    private void handleIncomingShareIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        String type = intent.getType();
        if (!Intent.ACTION_SEND.equals(action) || type == null) return;

        // Prevent replay when activity resumes or rotates
        intent.setAction(Intent.ACTION_MAIN);

        if (type.startsWith("image/")) {
            Uri imageUri = getStreamUri(intent);
            String extraText = truncate(intent.getStringExtra(Intent.EXTRA_TEXT), MAX_TEXT_CHARS);
            String extraTitle = truncate(intent.getStringExtra(Intent.EXTRA_SUBJECT), 300);
            if (imageUri != null) {
                executor.execute(() -> processSharedImage(imageUri, extraTitle, extraText));
            }
        } else if ("text/plain".equals(type)) {
            String extraText = truncate(intent.getStringExtra(Intent.EXTRA_TEXT), MAX_TEXT_CHARS);
            String extraTitle = truncate(intent.getStringExtra(Intent.EXTRA_SUBJECT), 300);
            if (!extraText.isEmpty() || !extraTitle.isEmpty()) {
                try {
                    JSONObject payload = new JSONObject();
                    payload.put("id", System.currentTimeMillis() + "-android-text");
                    payload.put("source", "android");
                    payload.put("title", extraTitle);
                    payload.put("text", extraText);
                    pendingSharedReceiptJson = payload.toString();
                    deliveryAttempts = 0;
                    scheduleReceiptDelivery();
                } catch (Exception ignored) {
                    // Ignore malformed share payloads
                }
            }
        }
    }

    @SuppressWarnings("deprecation")
    private Uri getStreamUri(Intent intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        }
        return intent.getParcelableExtra(Intent.EXTRA_STREAM);
    }

    private void processSharedImage(Uri uri, String title, String text) {
        try {
            ContentResolver resolver = getContentResolver();
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream is = resolver.openInputStream(uri)) {
                if (is == null) return;
                BitmapFactory.decodeStream(is, null, bounds);
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return;

            int sampleSize = 1;
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            while (maxDim / sampleSize > MAX_IMAGE_DIM) {
                sampleSize *= 2;
            }

            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = sampleSize;
            Bitmap bitmap;
            try (InputStream is = resolver.openInputStream(uri)) {
                if (is == null) return;
                bitmap = BitmapFactory.decodeStream(is, null, decodeOpts);
            }
            if (bitmap == null) return;

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.JPEG, 82, out);
            bitmap.recycle();

            byte[] bytes = out.toByteArray();
            if (bytes.length == 0 || bytes.length > MAX_ENCODED_BYTES) return;

            String base64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
            JSONObject payload = new JSONObject();
            payload.put("id", System.currentTimeMillis() + "-android-img");
            payload.put("source", "android");
            payload.put("title", title);
            payload.put("text", text);
            payload.put("mimeType", "image/jpeg");
            payload.put("imageBase64", base64);

            pendingSharedReceiptJson = payload.toString();
            deliveryAttempts = 0;
            mainHandler.post(this::scheduleReceiptDelivery);
        } catch (Exception ignored) {
            // Ignore unreadable or revoked content URIs
        }
    }

    private void scheduleReceiptDelivery() {
        final String json = pendingSharedReceiptJson;
        if (json == null) return;
        if (getBridge() == null || getBridge().getWebView() == null) {
            retryDeliveryLater();
            return;
        }
        final WebView webView = getBridge().getWebView();
        String js =
            "(function(){var p=" + json + ";" +
            "window.__TRIPLEDGER_SHARED_RECEIPT__=p;" +
            "if(window.__TRIPLEDGER_SHARE_LISTENER_READY__){" +
            "window.dispatchEvent(new CustomEvent('tripledger:shared-receipt',{detail:p}));" +
            "return 'delivered';}" +
            "return 'queued';})();";

        webView.evaluateJavascript(js, value -> {
            if ("\"delivered\"".equals(value)) {
                pendingSharedReceiptJson = null;
            } else {
                retryDeliveryLater();
            }
        });
    }

    private void retryDeliveryLater() {
        if (pendingSharedReceiptJson == null) return;
        if (deliveryAttempts >= MAX_DELIVERY_ATTEMPTS) return;
        deliveryAttempts += 1;
        mainHandler.postDelayed(this::scheduleReceiptDelivery, 250);
    }

    private String truncate(String raw, int maxLen) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }
}
