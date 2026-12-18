# Lottie animations

Files from LottieFiles were downloaded as plain Lottie `.json` for `lottie-react-native`. Each source page says
"Free to use under the Lottie Simple License": https://lottiefiles.com/page/license. They keep that license and are
**not** under the repository's MIT license; anything that copies or changes them carries the same terms. Files marked
"made for Nawah" are original and MIT like the rest of the repository.

## shell

| File | Bytes | Animation | Author | Source |
|---|---|---|---|---|
| shell-empty-chats.json | 63410 | chat | Edward Lance Lorilla | https://lottiefiles.com/animations/chat-vzQ4Vm5OsL |

## chat

| File | Bytes | Animation | Author | Source |
|---|---|---|---|---|
| chat-say-hi.json | 12478 | Two bubbles pop in, the reply one typing; recolored at runtime (`bubble-me`, `bubble-other`, `dot` layers) | made for Nawah | hand-written shape layers, no source file |

An empty Bot chat reuses `../onboarding/s3-bot.json` (credited in `../onboarding/CREDITS.md`).

## settings

Settings, Group sheets and the New screen. Recolored at runtime to the theme with `colorFilters` (see
`src/features/settings/empty.tsx`); the files are unchanged apart from minified whitespace.

| File | Bytes | Used for | Animation | Author | Source |
|---|---|---|---|---|---|
| settings-empty-bots.json | 20170 | My Bots, empty | Little power robot | Md. Fazle Hasan | https://lottiefiles.com/free-animation/little-power-robot-BtnSKUJQgN |
| settings-empty-computers.json | 8379 | My computers, empty | Laptop Animation | SM Rony | https://lottiefiles.com/free-animation/laptop-animation-aa5NyTDsNZ |
| settings-no-results.json | 41409 | New: no one found | No Search Results | Jalin Burton | https://lottiefiles.com/free-animation/no-search-results-4SG8MGy2p4 |

The join and new-Bot celebrations reuse the onboarding files (`assets/onboarding/celebrate-*.json`, `s3-bot.json`);
their credits are in `assets/onboarding/CREDITS.md`.
