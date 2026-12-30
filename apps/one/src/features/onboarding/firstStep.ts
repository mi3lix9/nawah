// What a new person's chat offers over the message bar. Pure, so its rule can be tested.
export interface FirstFacts {
  /** They signed up on this device. */
  readonly fresh: boolean
  /** They wrote something here. */
  readonly said: boolean
  /** On a phone: they just sent something from it. Whoever signed up elsewhere is asked too, once. */
  readonly sent: boolean
  /** Something is typed: nothing may stand between it and Send. */
  readonly typing: boolean
  /** A Group with nobody else in it, that they may invite people to. */
  readonly alone: boolean
  /** This device can get notifications from this server, and nobody answered yet. */
  readonly canAsk: boolean
}
export type FirstStep = "invite" | "hi" | "notify" | null

export const firstStep = (f: FirstFacts): FirstStep =>
  f.typing
    ? null
    : !f.fresh
      ? f.sent && f.canAsk
        ? "notify"
        : null
      : f.alone
        ? "invite"
        : !f.said
          ? "hi"
          : f.canAsk
            ? "notify"
            : null
