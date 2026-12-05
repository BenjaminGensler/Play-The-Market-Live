package com.benjamingensler.playthemarket;

import android.app.Activity;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Play the Market for Fire TV.
 *
 * The app is a full-screen web view that opens the game's TV screen
 * (host.html on GitHub Pages). Players join from their phones with the
 * room code it shows. The game address is set in app/build.gradle (GAME_URL).
 */
public class MainActivity extends Activity {
    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Keep the TV awake while the game is on screen
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        setContentView(web);
        hideSystemBars();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);          // the game is JavaScript
        s.setDomStorageEnabled(true);          // remembers settings between visits
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);

        web.setBackgroundColor(0xFF0C0E0D);    // game black while loading
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false; // stay inside the app
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                // Only the main page matters: show a simple retry screen if it cannot load
                if (request.isForMainFrame()) showOffline();
            }
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(BuildConfig.GAME_URL);
    }

    private void showOffline() {
        String html = "<html><body style='background:#0c0e0d;color:#f2f4f1;font-family:sans-serif;display:flex;"
                + "flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0'>"
                + "<h1 style='font-size:48px;margin:0'>Can't reach the game</h1>"
                + "<p style='font-size:24px;color:#9aa39e'>Check that the Fire TV is connected to the internet.</p>"
                + "<button autofocus onclick=\"location.href='" + BuildConfig.GAME_URL + "'\" "
                + "style='font-size:28px;padding:16px 32px;border-radius:12px;border:0;background:#2fbf71'>Try again</button>"
                + "</body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    private void hideSystemBars() {
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        // The remote's Back button steps back inside the game before leaving the app
        if (keyCode == KeyEvent.KEYCODE_BACK && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
