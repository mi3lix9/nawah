/**
 * The device's own colour emoji font by name: on some computers a text font also has 😀, in black and white, and wins.
 * Native text already picks the colour one.
 */
export const EMOJI_FONTS = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif'
export const emojiFont = process.env.ONE_PLATFORM === "web" ? { fontFamily: EMOJI_FONTS } : {}
