package online.peebee.customer;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.auth.api.signin.GoogleSignInStatusCodes;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String GOOGLE_WEB_CLIENT_ID =
        "800078968934-7va1llsnhh3rdegsk6k65sq59iligtsg.apps.googleusercontent.com";
    // Established dark outer shell (--customer-chrome-base: rgb(20, 20, 20)).
    private static final int SHELL_COLOR = Color.parseColor("#141414");

    private WebView popupWebView;
    private GoogleSignInClient googleSignInClient;
    private ActivityResultLauncher<Intent> googleSignInLauncher;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PeebeePhoneBookPlugin.class);
        registerPlugin(PeebeeLearnBillingPlugin.class);
        super.onCreate(savedInstanceState);
        applyDarkShellSystemBars();

        GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestEmail()
            .requestProfile()
            .requestIdToken(GOOGLE_WEB_CLIENT_ID)
            .build();
        googleSignInClient = GoogleSignIn.getClient(this, gso);

        googleSignInLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(result.getData());
                try {
                    GoogleSignInAccount account = task.getResult(ApiException.class);
                    String idToken = account != null ? account.getIdToken() : null;
                    if (idToken != null && !idToken.isEmpty()) {
                        closePopupWebView();
                        completeGoogleSignInInWebView(idToken);
                        return;
                    }
                } catch (ApiException e) {
                    if (e.getStatusCode() == GoogleSignInStatusCodes.SIGN_IN_CANCELLED) {
                        closePopupWebView();
                        return;
                    }
                    // Status 10 (DEVELOPER_ERROR) or 12500: Android OAuth Client SHA-1 not added yet.
                    // Fall back to the preloaded popup WebView so sign-in still works.
                }
                if (popupWebView != null) {
                    popupWebView.setVisibility(View.VISIBLE);
                }
            }
        );

        WebView mainWebView = getBridge().getWebView();
        mainWebView.setBackgroundColor(SHELL_COLOR);
        WebSettings settings = mainWebView.getSettings();
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);

        // Strip "; wv" from User-Agent so Google Identity Services allows embedded OAuth popups
        String ua = settings.getUserAgentString();
        if (ua != null) {
            final String cleanUa = ua.replace("; wv", "");
            settings.setUserAgentString(cleanUa);
        }

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(mainWebView, true);

        final String cleanUserAgent = settings.getUserAgentString();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (popupWebView != null) {
                    if (popupWebView.canGoBack()) {
                        popupWebView.goBack();
                    } else {
                        closePopupWebView();
                    }
                    return;
                }
                if (mainWebView.canGoBack()) {
                    mainWebView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });

        mainWebView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public android.graphics.Bitmap getDefaultVideoPoster() {
                // Transparent 1x1 pixel so empty <video> elements don't show Android WebView's giant play icon
                return android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888);
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                closePopupWebView();

                popupWebView = new WebView(MainActivity.this);
                popupWebView.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                ));
                // Start invisible while Native Android Google Sign-In picker launches first
                popupWebView.setVisibility(View.INVISIBLE);

                WebSettings popupSettings = popupWebView.getSettings();
                popupSettings.setJavaScriptEnabled(true);
                popupSettings.setDomStorageEnabled(true);
                popupSettings.setSupportMultipleWindows(false);
                popupSettings.setJavaScriptCanOpenWindowsAutomatically(true);
                if (cleanUserAgent != null) {
                    popupSettings.setUserAgentString(cleanUserAgent);
                }

                cookieManager.setAcceptThirdPartyCookies(popupWebView, true);

                final boolean[] googleFlowTriggered = { false };

                popupWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        Uri uri = request != null ? request.getUrl() : null;
                        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) {
                            closePopupWebView();
                            return true;
                        }
                        String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
                        if ("accounts.google.com".equals(host) || host.endsWith(".accounts.google.com")) {
                            if (!googleFlowTriggered[0]) {
                                googleFlowTriggered[0] = true;
                                googleSignInClient.signOut().addOnCompleteListener(task -> {
                                    try {
                                        googleSignInLauncher.launch(googleSignInClient.getSignInIntent());
                                    } catch (Exception e) {
                                        if (popupWebView != null) {
                                            popupWebView.setVisibility(View.VISIBLE);
                                        }
                                    }
                                });
                            }
                            return false;
                        }
                        // Non-OAuth external link (e.g., payment checkout or support link):
                        // open in the system browser instead of an unrestricted popup WebView.
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, uri));
                        } catch (Exception ignored) {
                            // No browser available
                        }
                        closePopupWebView();
                        return true;
                    }

                    @Override
                    public void onPageFinished(WebView v, String url) {
                        super.onPageFinished(v, url);
                        cookieManager.flush();
                    }
                });

                // Use plain WebChromeClient here — BridgeWebChromeClient registers ActivityResultLaunchers
                // in its constructor, which throws IllegalStateException when called after onCreate/onStart!
                popupWebView.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public void onCloseWindow(WebView window) {
                        cookieManager.flush();
                        closePopupWebView();
                    }
                });

                ViewGroup rootLayout = findViewById(android.R.id.content);
                rootLayout.addView(popupWebView);

                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popupWebView);
                resultMsg.sendToTarget();

                return true;
            }

            @Override
            public void onCloseWindow(WebView window) {
                cookieManager.flush();
                closePopupWebView();
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        applyDarkShellSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyDarkShellSystemBars();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyDarkShellSystemBars() {
        Window window = getWindow();
        if (window == null) return;

        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(
            WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION
        );

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(SHELL_COLOR);
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(SHELL_COLOR);
        }

        window.setStatusBarColor(SHELL_COLOR);
        window.setNavigationBarColor(SHELL_COLOR);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decorView);
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);
    }

    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    private void completeGoogleSignInInWebView(String idToken) {
        WebView mainWebView = getBridge().getWebView();
        if (mainWebView == null) return;
        String escapedToken = JSONObject.quote(idToken);
        String js = "(async function() {"
            + "try {"
            + "  const res = await fetch('https://api.peebee.online/v1/auth/google', {"
            + "    method: 'POST',"
            + "    headers: { 'Content-Type': 'application/json' },"
            + "    body: JSON.stringify({ idToken: " + escapedToken + ", role: 'customer' })"
            + "  });"
            + "  const data = await res.json();"
            + "  if (!res.ok) throw new Error(data.error || 'Google sign-in failed');"
            + "  localStorage.setItem('peebee_customer_token', data.token);"
            + "  localStorage.setItem('peebee_customer_user', JSON.stringify(data.user));"
            + "  window.location.replace('/');"
            + "} catch (e) {"
            + "  alert(e && e.message ? e.message : 'Google sign-in failed');"
            + "}"
            + "})();";
        mainWebView.post(() -> mainWebView.evaluateJavascript(js, null));
    }

    private void closePopupWebView() {
        if (popupWebView != null) {
            ViewGroup parent = (ViewGroup) popupWebView.getParent();
            if (parent != null) {
                parent.removeView(popupWebView);
            }
            popupWebView.destroy();
            popupWebView = null;
        }
    }
}
