package dev.peach.core;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.lang.reflect.Method;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What Google brings this phone, also with the app closed (specs/bot-summaries/PUSH.md, Phones). It takes the place of
 * One's own PeachPushService, which names every notification after its message: ten messages of a chat would stand as
 * ten. This one names it after the chat, so a newer one replaces the older, and leaves the rest to One: showing it,
 * asking the open app, the press, clearing it.
 *
 * In One's package, for PeachNotifications is only open to that. Look at it again with every new One: `deliver` is found
 * by its name, so a change there shows only on a phone.
 */
public final class NawahPushService extends FirebaseMessagingService {
  @Override public void onNewToken(String token) {
    PeachNotifications.pushToken(token);
  }

  @Override public void onMessageReceived(RemoteMessage message) {
    Map<String, String> data = message.getData();
    if (!data.containsKey("title") || !data.containsKey("tag") || !wanted(data.get("to"))) return;
    try {
      JSONObject request = new JSONObject()
          .put("identifier", data.get("tag"))
          .put("trigger", new JSONObject().put("type", "push"))
          .put("content", new JSONObject().put("title", data.get("title")).put("body", data.get("body"))
              .put("subtitle", "").put("data", new JSONObject(data)).put("sound", true));
      // What PeachNotifications.push does with a request of its own, which says "null" where a subtitle would be.
      Method deliver = PeachNotifications.class.getDeclaredMethod("deliver", Context.class, JSONObject.class, String.class);
      deliver.setAccessible(true);
      Context context = new OneColorIcon(this);
      new Handler(Looper.getMainLooper()).post(() -> {
        try {
          deliver.invoke(null, context, request, data.get("channelId"));
        } catch (ReflectiveOperationException failure) {
          Log.e("Nawah", "A notification wasn't shown", failure);
        }
      });
    } catch (JSONException | ReflectiveOperationException failure) {
      Log.e("Nawah", "A notification wasn't shown", failure);
    }
  }

  /** Somebody has notifications on here, and it is for them. The app writes who (src/app/push.ts, `pushTo`) in
   *  One.Storage. A relay can't say whose it is. */
  private boolean wanted(String to) {
    SharedPreferences storage = getSharedPreferences("one.storage", MODE_PRIVATE);
    String here = storage.getString("nawah.pushTo", null);
    return here != null && (to == null || to.equals(here));
  }

  /** One takes the app's icon for the status bar, where only its shape shows: a plain disc. This is the mark alone. */
  private static final class OneColorIcon extends ContextWrapper {
    private final ApplicationInfo info;

    OneColorIcon(Context base) {
      super(base.getApplicationContext());
      info = new ApplicationInfo(super.getApplicationInfo());
      int icon = getResources().getIdentifier("nawah_push", "drawable", getPackageName());
      if (icon != 0) info.icon = icon;
    }

    @Override public Context getApplicationContext() { return this; }

    @Override public ApplicationInfo getApplicationInfo() { return info; }
  }
}
