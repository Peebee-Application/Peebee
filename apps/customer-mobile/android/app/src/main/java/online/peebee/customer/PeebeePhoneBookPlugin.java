package online.peebee.customer;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/** System chooser grants access only to the phone row selected by the user. */
@CapacitorPlugin(name = "PeebeePhoneBook")
public class PeebeePhoneBookPlugin extends Plugin {
    @PluginMethod
    public void pick(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_PICK);
            intent.setType(Phone.CONTENT_TYPE);
            startActivityForResult(call, intent, "picked");
        } catch (Exception e) {
            call.reject("Phone book unavailable");
        }
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri uri = data.getData();
        if (!"content".equals(uri.getScheme()) || !android.provider.ContactsContract.AUTHORITY.equals(uri.getAuthority())) {
            call.reject("Invalid contact selection");
            return;
        }
        try (Cursor cursor = getContext().getContentResolver().query(uri,
            new String[]{Phone.DISPLAY_NAME, Phone.NUMBER}, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) {
                call.resolve(new JSObject());
                return;
            }
            JSArray names = new JSArray();
            JSArray numbers = new JSArray();
            if (!cursor.isNull(0)) names.put(cursor.getString(0));
            if (!cursor.isNull(1)) numbers.put(cursor.getString(1));
            JSObject contact = new JSObject();
            contact.put("name", names);
            contact.put("tel", numbers);
            JSObject response = new JSObject();
            response.put("contact", contact);
            call.resolve(response);
        } catch (Exception e) {
            call.reject("Could not read selected contact");
        }
    }
}
