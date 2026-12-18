// Who draws a screen's top bar. One's Android toolbar holds only a text title, Back and text actions, so on Android (as
// on the web) chats, rooms, Bot chats, threads and a Group's rooms draw the web's own top bar (photo, status line, icon
// actions) and hide the native one; Back there pops the native stack. iOS's native header carries them (NativeHeader).
export const ownTopBar = process.env.ONE_PLATFORM === "web" || process.env.ONE_PLATFORM === "android"

/** Android: a screen without the native header pads itself clear of the status bar and the navigation bar. */
export const insets =
  process.env.ONE_PLATFORM === "android"
    ? { paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }
    : undefined
