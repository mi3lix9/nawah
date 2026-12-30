package dev.peach.core;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.HashMap;
import java.util.Map;

/**
 * What Google brings this phone, also with the app closed (specs/bot-summaries/PUSH.md, Phones). It takes the place of
 * One's own PeachPushService, which names every notification after its message: ten messages of a chat would stand as
 * ten. This one names it after the chat, so a newer one replaces the older, and leaves the rest to One: showing it,
 * asking the open app, the press, clearing it.
 *
 * In One's package, for PeachNotifications is only open to that. If a newer One changes it, the build fails here.
 */
public final class NawahPushService extends FirebaseMessagingService {
  @Override public void onNewToken(String token) {
    PeachNotifications.pushToken(token);
  }

  @Override public void onMessageReceived(RemoteMessage message) {
    Map<String, String> data = new HashMap<>(message.getData());
    String title = data.remove("title");
    String tag = data.get("tag");
    if (title == null || tag == null || !wanted(data.get("to"))) return;
    PeachNotifications.push(new OneColorIcon(this), tag, title, data.remove("body"), data.remove("channelId"), data);
  }

  /** Somebody has notifications on here, and it is for them. The app writes who (src/app/push.ts, `pushTo`) in
   *  One.Storage. A relay can't say whose it is. */
  private boolean wanted(String to) {
    SharedPreferences storage = getSharedPreferences("one.storage", MODE_PRIVATE);
    String here = storage.getString("nawah.pushTo", null);
    return here != null && (to == null || to.equals(here));
  }

  /** One takes the app's icon for the status bar, where only its shape shows: a plain disc. */
  private static final class OneColorIcon extends ContextWrapper {
    private final ApplicationInfo info;

    OneColorIcon(Context base) {
      super(base.getApplicationContext());
      info = new ApplicationInfo(super.getApplicationInfo());
      int icon = getResources().getIdentifier("one_icon_monochrome", "drawable", getPackageName());
      if (icon != 0) info.icon = icon;
    }

    @Override public Context getApplicationContext() { return this; }

    @Override public ApplicationInfo getApplicationInfo() { return info; }
  }
}
