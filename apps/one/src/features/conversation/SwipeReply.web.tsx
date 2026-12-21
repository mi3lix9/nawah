// The web replies with a double click or the menu (MessageRow); the swipe is native's (SwipeReply.tsx).
export const useSwipeReply = (_enabled: boolean, _actions: ReadonlyArray<unknown>, _onDoubleTap?: () => void) => ({
  ref: undefined,
  motion: undefined,
  arrow: null,
  raised: false,
})
