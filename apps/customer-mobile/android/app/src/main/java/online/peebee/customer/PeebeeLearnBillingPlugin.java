package online.peebee.customer;

import com.android.billingclient.api.*;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Collections;
import java.util.List;

/** Only the Play checkout and receipt discovery. The API, not this bridge,
 * verifies, consumes, acknowledges, and grants the non-renewing pass. */
@CapacitorPlugin(name = "PeebeeLearnBilling")
public class PeebeeLearnBillingPlugin extends Plugin {
    private BillingClient client;
    private boolean connecting;
    private boolean launching;

    private void ready(PluginCall call, Runnable action) {
        getActivity().runOnUiThread(() -> {
            if (client == null) {
                client = BillingClient.newBuilder(getContext())
                    .setListener((result, purchases) -> {
                        launching = false;
                        // Never emit tokens, account identifiers or Play error details.
                        JSObject event = new JSObject();
                        event.put("changed", true);
                        notifyListeners("purchaseChanged", event);
                    })
                    .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                    .enableAutoServiceReconnection()
                    .build();
            }
            if (client.isReady()) { action.run(); return; }
            if (connecting) { call.reject("Google Play is connecting. Try again."); return; }
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                @Override public void onBillingSetupFinished(BillingResult result) {
                    connecting = false;
                    if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) action.run();
                    else call.reject("Google Play is not available.");
                }
                @Override public void onBillingServiceDisconnected() {
                    connecting = false;
                    launching = false;
                }
            });
        });
    }

    private boolean valid(PluginCall call) {
        String sku = call.getString("productId", "");
        String account = call.getString("accountBinding", "");
        if (!sku.matches("[a-z0-9][a-z0-9._-]{0,119}") || !account.matches("[a-f0-9]{64}")) {
            call.reject("Invalid Learn purchase configuration.");
            return false;
        }
        return true;
    }

    private interface ProductAction {
        void run(ProductDetails details, ProductDetails.OneTimePurchaseOfferDetails offer);
    }

    private void queryProduct(PluginCall call, ProductAction action) {
        String sku = call.getString("productId", "");
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
            .setProductList(Collections.singletonList(QueryProductDetailsParams.Product.newBuilder()
                .setProductId(sku).setProductType(BillingClient.ProductType.INAPP).build())).build();
        client.queryProductDetailsAsync(params, (result, data) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK ||
                data.getProductDetailsList().size() != 1) { call.reject("Learn pass is not available on Google Play."); return; }
            ProductDetails item = data.getProductDetailsList().get(0);
            List<ProductDetails.OneTimePurchaseOfferDetails> offers = item.getOneTimePurchaseOfferDetailsList();
            // A single configured buy offer only: do not pick arbitrarily among offers.
            if (offers == null && item.getOneTimePurchaseOfferDetails() != null)
                offers = Collections.singletonList(item.getOneTimePurchaseOfferDetails());
            if (!sku.equals(item.getProductId()) || offers == null || offers.size() != 1) {
                call.reject("Learn pass needs a single configured Play offer."); return;
            }
            ProductDetails.OneTimePurchaseOfferDetails offer = offers.get(0);
            if (offer.getRentalDetails() != null || offer.getPreorderDetails() != null ||
                offer.getPriceAmountMicros() <= 0 || offer.getFormattedPrice() == null || offer.getFormattedPrice().isEmpty()) {
                call.reject("Google Play price is not available."); return;
            }
            action.run(item, offer);
        });
    }

    @PluginMethod public void quote(PluginCall call) {
        if (!valid(call)) return;
        ready(call, () -> queryProduct(call, (item, offer) -> {
            JSObject result = new JSObject();
            result.put("formattedPrice", offer.getFormattedPrice());
            result.put("priceMicros", Long.toString(offer.getPriceAmountMicros()));
            result.put("currency", offer.getPriceCurrencyCode());
            call.resolve(result);
        }));
    }

    @PluginMethod public void purchase(PluginCall call) {
        if (!valid(call)) return;
        if (!Boolean.TRUE.equals(call.getBoolean("confirm", false))) { call.reject("Review the purchase first."); return; }
        ready(call, () -> {
            if (launching) { call.reject("A Google Play checkout is already open."); return; }
            queryProduct(call, (item, offer) -> getActivity().runOnUiThread(() -> {
                if (launching) { call.reject("A Google Play checkout is already open."); return; }
                if (!offer.getFormattedPrice().equals(call.getString("formattedPrice")) ||
                    !Long.toString(offer.getPriceAmountMicros()).equals(call.getString("priceMicros")) ||
                    !offer.getPriceCurrencyCode().equals(call.getString("currency"))) {
                    call.reject("The Google Play price changed. Review the new price first.");
                    return;
                }
                BillingFlowParams.ProductDetailsParams.Builder details =
                    BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(item);
                String token = offer.getOfferToken();
                if (token != null && !token.isEmpty()) details.setOfferToken(token);
                launching = true;
                BillingResult result;
                try { result = client.launchBillingFlow(getActivity(), BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(Collections.singletonList(details.build()))
                    .setObfuscatedAccountId(call.getString("accountBinding")).build()); } catch (RuntimeException e) {
                    launching = false; call.reject("Google Play checkout unavailable."); return;
                }
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    launching = false;
                    call.reject("Google Play checkout unavailable. Check existing purchases before retrying.");
                    return;
                }
                call.resolve(new JSObject());
            }));
        });
    }

    @PluginMethod public void receipts(PluginCall call) {
        if (!valid(call)) return;
        String sku = call.getString("productId");
        String account = call.getString("accountBinding");
        ready(call, () -> client.queryPurchasesAsync(QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP).build(), (result, purchases) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                call.reject("Unable to check Google Play purchases."); return;
            }
            JSArray receipts = new JSArray();
            for (Purchase receipt : purchases) {
                AccountIdentifiers ids = receipt.getAccountIdentifiers();
                if (ids == null || !account.equals(ids.getObfuscatedAccountId()) ||
                    receipt.getProducts().size() != 1 || !receipt.getProducts().contains(sku) ||
                    receipt.getQuantity() != 1) continue;
                int state = receipt.getPurchaseState();
                if (state != Purchase.PurchaseState.PENDING && state != Purchase.PurchaseState.PURCHASED) continue;
                JSObject row = new JSObject();
                row.put("state", state == Purchase.PurchaseState.PURCHASED ? "purchased" : "pending");
                // A pending purchase never needs to expose a token to the WebView.
                if (state == Purchase.PurchaseState.PURCHASED) row.put("purchaseToken", receipt.getPurchaseToken());
                receipts.put(row);
            }
            JSObject response = new JSObject();
            response.put("receipts", receipts);
            call.resolve(response);
        }));
    }

    @Override protected void handleOnDestroy() {
        if (client != null) client.endConnection();
        client = null;
        launching = false;
        connecting = false;
        super.handleOnDestroy();
    }
}
