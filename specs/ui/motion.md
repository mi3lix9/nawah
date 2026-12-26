# Motion

## The two springs

| | `snappy` | `smooth` |
|---|---|---|
| Use | presses, toggles, menus, swipe-back, anything flicked | sheets, panes, page changes, opening media |
| Stiffness / damping / mass | **987 / 53.4 / 1** | **247 / 31.4 / 1** |
| Apple duration / bounce | **0.20 s / 0.15** | **0.40 s / 0** |
| Half way / 90% / 98% there | 49 / 101 / 133 ms | 107 / 247 / 370 ms |
| Largest overshoot | 0.63% (under 2 px on 300) | none |
| Fully at rest (0.1%) | 279 ms | 586 ms |

"Feels" means Apple's perceptual duration, the number in the brief's ranges. Do not wait for "at rest": let people act at once.

For a plain tap Apple recommends no overshoot. 0.63% is not visible at these sizes, so `snappy` serves both taps and flicks.

```ts
export const snappy = { stiffness: 987, damping: 53.4, mass: 1 }
export const smooth = { stiffness: 247, damping: 31.4, mass: 1 }
```

```css
/* Web only. The duration is the time to rest, not the perceptual one. */
--spring-snappy: linear(0, 0.008 1.5%, 0.0335 3.2%, 0.0814 5.25%, 0.1615 7.9%, 0.4835 17.15%, 0.5997 20.9%, 0.6941 24.45%, 0.7725 28%, 0.8381 31.7%, 0.8923 35.7%, 0.9358 40.15%, 0.9689 45.3%, 0.9917 51.65%, 1.0043 60.5%, 1.0044 80.2%, 1);
--spring-snappy-time: 279ms;
--spring-smooth: linear(0, 0.0082 1.45%, 0.0347 3.15%, 0.0852 5.25%, 0.1767 8.25%, 0.4223 15.65%, 0.5373 19.55%, 0.6309 23.25%, 0.711 27.05%, 0.779 31.05%, 0.8373 35.45%, 0.8859 40.4%, 0.9256 46.2%, 0.9567 53.35%, 0.9793 62.85%, 0.9936 77.45%, 1);
--spring-smooth-time: 586ms;
```

## The maths

With mass 1, duration *d*, bounce *b* ≥ 0:

- stiffness = (2π / d)²: snappy (2π / 0.2)² = 986.96; smooth (2π / 0.4)² = 246.74
- damping = 4π (1 − b) / d: snappy 4π × 0.85 / 0.2 = 53.41; smooth 4π / 0.4 = 31.42
- damping ratio = 1 − b: 0.85 and 1
- overshoot = exp(−π ζ / √(1 − ζ²)): snappy 0.63%


| Check | Result |
|---|---|
| Apple's published pairs: (0.5, 0.3) ↔ (157.9, 17.6) and (100, 10) ↔ (0.63, 0.5) | match |
| Closed form against step-by-step integration | differ by less than 1e-14 |
| Closed form against One's own web spring code | differ by less than 1e-15 |
| `linear()` against the spring | off by at most 0.2% |
| Start velocity in One: units per second, positive toward larger values | 5 in, 5.00 measured |

## Today's springs

| Where | Now | Problem |
|---|---|---|
| `AttachSheet.tsx`, `Viewer.tsx`: `Values.spring(x)` with no numbers | 100 / 10 / 1 = 0.63 s, bounce 0.5 | 16% overshoot, slow |
| `SwipeReply.tsx` | 380 / 32 / 1 = 0.32 s, bounce 0.18 | Finger velocity is dropped on release |
| `features/auth/story.ts` | `useReducedMotion = () => false` on native | Ignores the phone's setting; One's own hook reads it |

## What One 3.11.1 can do

Evidence: **docs** = `apps/one/.one/docs`; **code** = read in the installed package. The native core is a compiled binary, so
native behaviour below is from the docs and **was not run on a device**.

| Need | iOS | Android | Web | Evidence |
|---|---|---|---|---|
| Springs without JavaScript per frame | Yes | Yes | **No**: `requestAnimationFrame` on the main thread | docs `runtime.md`; code `values.web.js` |
| Interrupt a spring, position kept | Yes | Yes | Yes | code (web), docs |
| Velocity kept when retargeting | Only if you pass it | Only if you pass it | Only if you pass it; default 0 | code (web); native not tested |
| 1:1 finger tracking | Yes | Yes | Yes | docs `gestures-and-animation.md` |
| Release velocity | `event.velocity` | `event.velocity` | `event.velocity` | types; unit not documented |
| Shared element, free form (`view-transition-name`) | Yes | **Not documented** | The browser's own | docs `styling.md` |
| Shared element from one source (`One.Zoom`) | iOS 18+ | **Does nothing** | Drawn by One, springs, interruptible | docs `platform-support.md`; code `zoom/layer.js` |
| Haptics | Yes | Yes, fewer distinct feels | **Nothing** | docs `haptics.md` |
| Fold area on screen | iOS 27.1+ | Yes | **None** | docs `adaptive-layout.md` |
| Hinge angle and state | iOS 27.1+ | Yes | **Always null** | docs `adaptive-layout.md` |
| Reduce Motion, readable | Yes | Yes | Yes | docs `app-state.md` |
| Reduce Motion, applied to springs | **No** (not documented) | **No** (not documented) | **No** | code (web) |

## What it cannot do, and the way round

1. **It does not carry velocity over by itself.** Every spring must be told:
   `x.setSource(Values.spring(to, { ...snappy, velocity: x.velocity() }))` when retargeting, `velocity: e.velocity.x` on release.
   `x.velocity()` is 0 after a drag, because the finger set the value directly, so use the event there.
   Put this in one helper and allow no bare `Values.spring`.
2. **On the web a gesture bound with `outputs` cannot grab a moving spring.** Samples are ignored while a spring runs (`sampleGesture` in
   `values.web.js`). Call `x.stopAnimation()` in `onBegin`, remember `x.get()`, and set `start + translation` in `onChange`.
   That runs JavaScript per move. Native not tested.
3. **No documented free-form shared elements on Android**, and `One.Zoom` does nothing there. Measure both boxes and animate
   `translate` and `scale` with values in an overlay, or use a fade.
4. **View transitions cannot be scrubbed or grabbed.** The documented controls are `skipTransition()` and three promises.
   Swipe-to-close media needs values and gestures.
5. **CSS `linear()` is not documented for native.** Use it on the web only, and `Values.spring` in shared code. `Values.timing` takes only a cubic Bézier.
6. **CSS transitions cannot take a finger's velocity** anywhere. Use them for hover, colour and fades.
7. **Web springs stutter when the main thread is busy.** For motion that starts with heavy work, use a CSS transition on `transform` or `opacity` with the `linear()` above.
8. **No haptics on the web**, so never make a haptic the only signal. On Android `light` and `soft` feel the same, as do `medium` and `rigid`.
9. **A foldable in the browser looks like a plain window.** Chrome has experimental APIs for it
   ([viewport segments](https://developer.mozilla.org/en-US/docs/Web/API/Viewport_segments_API), [device posture](https://developer.mozilla.org/en-US/docs/Web/API/Device_Posture_API)); One does not wrap them.
   Without them the web gets the size key only.
10. **Lay out from `useWindowSegments`, not the hinge angle.** It needs a full-window `UI.ReservedRegions.Provider`. On Android the margins are always 0, so add our own space beside the fold.

## Reduce Motion

Apple: tighten springs, replace slides with fades, no animated blur. The motion helper should check `useReducedMotion()` once:
moves become a 120 ms fade (our choice) and finger tracking stays 1:1. The rule in `app.css` covers CSS animations only: `Values` springs on the web still run,
and it does not match `::view-transition-*`.

WCAG 2.2 puts this in 2.3.3, level AAA, so AA does not require it. Adopt it anyway.

## To prove on a device before building on it

- Velocity handover, and grabbing a spring mid-flight, on Android and iOS
- The unit of `event.velocity` (expected: points per second)
- `document.startViewTransition` on Android
- `useWindowSegments` on a foldable emulator
