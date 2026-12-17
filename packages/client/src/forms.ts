// Form input rules shared by web and phone: what a field keeps as you type, and when it is valid.

/** A room name as typed: lowercase, spaces become dashes, only a–z, 0–9 and dashes, at most 40. */
export const roomNameInput = (value: string) =>
  value
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 40)

export const isRoomName = (name: string) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(name)

/** A Bot handle as typed: lowercase letters, digits and _, at most 30. */
export const botHandleInput = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 30)

export const isBotHandle = (handle: string) => /^[a-z0-9_]{3,30}$/.test(handle)

export const BOT_FORM_ERROR = "Pick a computer and project, a handle of 3–30 characters and a name."
