// One has no live region of its own on a phone: VoiceOver is told directly.
import { UIAccessibility, UIAccessibility_Notification } from "one/ios/UIKit"

export const speak = (words: string) =>
  void UIAccessibility.post(UIAccessibility_Notification.announcement, words).catch(() => {})
