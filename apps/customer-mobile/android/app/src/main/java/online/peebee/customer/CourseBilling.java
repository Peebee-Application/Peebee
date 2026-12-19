package online.peebee.customer;

import com.android.billingclient.api.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

@CapacitorPlugin(name="CourseBilling")
public class CourseBilling extends Plugin {
    private BillingClient client;
    private PluginCall active;
    private String product;

    @PluginMethod
    public void purchase(PluginCall call) {
        getActivity().runOnUiThread(() -> begin(call));
    }

    private void begin(PluginCall call) {
        if (active != null) { call.reject("Billing already open"); return; }
        active = call;
        product = call.getString("product");
        if (client == null) {
            client = BillingClient.newBuilder(getContext())
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .setListener((result, purchases) -> {
                    if (active == null) return;
                    if (!ok(result) || purchases == null || !deliver(purchases)) fail();
                }).build();
        }
        if (client.isReady()) restore();
        else client.startConnection(new BillingClientStateListener() {
            public void onBillingSetupFinished(BillingResult result) {
                if (ok(result)) restore(); else fail();
            }
            public void onBillingServiceDisconnected() { fail(); }
        });
    }

    private boolean ok(BillingResult result) {
        return result.getResponseCode() == BillingClient.BillingResponseCode.OK;
    }

    private void restore() {
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP).build(), (result, purchases) -> {
                if (!ok(result)) { fail(); return; }
                if (active == null || deliver(purchases)) return;
                if (active.getBoolean("restore", false)) { fail(); return; }
                query();
            });
    }

    private boolean deliver(List<Purchase> purchases) {
        for (Purchase p : purchases) {
            if (!p.getProducts().contains(product)) continue;
            JSObject value = new JSObject();
            value.put("token", p.getPurchaseToken());
            value.put("pending", p.getPurchaseState() == Purchase.PurchaseState.PENDING);
            active.resolve(value);
            active = null;
            return true;
        }
        return false;
    }

    private void query() {
        QueryProductDetailsParams.Product item = QueryProductDetailsParams.Product.newBuilder()
            .setProductId(product).setProductType(BillingClient.ProductType.INAPP).build();
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder()
            .setProductList(java.util.Collections.singletonList(item)).build(), (result, details) -> {
                if (!ok(result) || details.getProductDetailsList().size() != 1) { fail(); return; }
                getActivity().runOnUiThread(() -> {
                    if (active == null) return;
                    BillingFlowParams.ProductDetailsParams line = BillingFlowParams.ProductDetailsParams.newBuilder()
                        .setProductDetails(details.getProductDetailsList().get(0)).build();
                    BillingFlowParams flow = BillingFlowParams.newBuilder()
                        .setObfuscatedAccountId(active.getString("account"))
                        .setProductDetailsParamsList(java.util.Collections.singletonList(line)).build();
                    if (!ok(client.launchBillingFlow(getActivity(), flow))) fail();
                });
            });
    }

    private void fail() {
        if (active != null) active.reject("No purchase returned. Try restoring your purchase.");
        active = null;
    }

    @Override protected void handleOnDestroy() {
        if (client != null) client.endConnection();
        super.handleOnDestroy();
    }
}
