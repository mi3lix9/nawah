import { UIApplication } from "one/ios/UIKit"

/** Apple stops bringing this app anything, also without internet, until it registers again: iOS shows a notification by
 *  itself, so nothing here could hold one back. */
export const unregister = (): void =>
  void UIApplication.shared.then((app) => app.unregisterForRemoteNotifications()).catch(() => {})
