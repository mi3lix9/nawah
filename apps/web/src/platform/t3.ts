/**
 * T3 desktop loads this build as a custom frontend. Its preload script sets
 * `window.desktopBridge`, and the page is served from `t3code://app`.
 */
export const isT3Desktop = (
  w: { readonly location: { readonly origin: string; readonly protocol: string } } & object = window,
): boolean => "desktopBridge" in w || w.location.origin === "t3code://app" || w.location.protocol === "t3code:"
