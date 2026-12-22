// Emoji for any platform (web, phone): a small set that is always there, search in it, recents, insert at the caret.
// Pure. The panel shows every emoji: emojiSet.ts.
import { Option, Schema } from "effect"
import type { Selection } from "./markdown.ts"
import { tClient } from "./messages.ts"

// The full set, for the panel.
export * from "./emojiSet.ts"

export interface Emoji {
  readonly char: string
  /** Lower-case words to search by; the first is its name. */
  readonly words: ReadonlyArray<string>
}

export interface EmojiCategory {
  readonly id: string
  readonly label: string
  /** One emoji that stands for the tab. */
  readonly icon: string
  readonly emojis: ReadonlyArray<Emoji>
}

/** "😀 grinning smile happy|😃 …" → Emoji[]. */
const list = (s: string): ReadonlyArray<Emoji> =>
  s.split("|").map((e) => {
    const [char, ...words] = e.trim().split(" ")
    return { char: char!, words }
  })

// Labels are getters: the list is built at import, before the locale is set.
export const EMOJI_CATEGORIES: ReadonlyArray<EmojiCategory> = [
  {
    id: "smileys",
    get label() {
      return tClient("emoji.smileys")
    },
    icon: "😀",
    emojis: list(
      "😀 grinning smile happy|😃 smiley happy|😄 smile happy|😁 grin beaming|😆 laughing satisfied|😅 sweat smile|🤣 rofl rolling laughing|😂 joy tears laughing|🙂 slightly smiling|🙃 upside down|😉 wink|😊 blush smiling|😇 innocent halo angel|🥰 smiling hearts love|😍 heart eyes love|🤩 star struck|😘 kiss blowing|😗 kissing|😚 kissing closed eyes|😙 kissing smiling|😋 yum delicious|😛 tongue|😜 wink tongue crazy|🤪 zany crazy|😝 squinting tongue|🤑 money mouth|🤗 hug hugging|🤭 hand over mouth oops|🤫 shush quiet|🤔 thinking hmm|🤐 zipper mouth|🤨 raised eyebrow|😐 neutral|😑 expressionless|😶 no mouth|😏 smirk|😒 unamused|🙄 eye roll|😬 grimace|😌 relieved|😔 pensive|😪 sleepy|🤤 drooling|😴 sleeping|😷 mask sick|🤒 thermometer sick|🤕 bandage hurt|🤢 nauseated sick|🤮 vomit|🤧 sneeze|🥵 hot|🥶 cold freezing|🥴 woozy|😵 dizzy|🤯 mind blown exploding|🤠 cowboy|🥳 party partying celebrate|😎 sunglasses cool|🤓 nerd|🧐 monocle|😕 confused|😟 worried|🙁 frowning|😮 open mouth wow|😯 hushed|😲 astonished|😳 flushed|🥺 pleading puppy|😦 frowning open|😧 anguished|😨 fearful|😰 anxious sweat|😥 sad relieved|😢 cry sad tear|😭 sob crying|😱 scream|😖 confounded|😣 persevering|😞 disappointed|😓 downcast sweat|😩 weary|😫 tired|🥱 yawn|😤 triumph huff|😡 pout angry|😠 angry|🤬 cursing|😈 smiling devil|👿 imp devil|💀 skull dead|💩 poop|🤡 clown|👻 ghost|👽 alien|🤖 robot bot|😺 cat smiley|😻 cat heart eyes|🙈 see no evil monkey|🙉 hear no evil|🙊 speak no evil|👋 wave hello bye|🤚 raised back hand|✋ raised hand stop|🖖 vulcan|👌 ok perfect|🤌 pinched fingers|✌️ victory peace|🤞 fingers crossed luck|🤟 love you|🤘 rock horns|🤙 call me|👈 point left|👉 point right|👆 point up|👇 point down|☝️ index up|👍 thumbs up yes like|👎 thumbs down no dislike|✊ fist raised|👊 punch fist bump|👏 clap applause|🙌 raised hands hooray|👐 open hands|🤲 palms up|🤝 handshake deal|🙏 pray please thanks|✍️ writing|💪 muscle strong flex|🧠 brain|👀 eyes look|👁️ eye|👶 baby|🧒 child|👦 boy|👧 girl|🧑 person|👨 man|👩 woman|🧓 older person|🧔 beard|👮 police|🧑‍💻 technologist coder developer|🧑‍🎨 artist|🧑‍🚀 astronaut|🧑‍🍳 cook chef|🙋 raising hand|🙆 ok gesture|🙅 no gesture|🤷 shrug|🤦 facepalm|🙇 bow|💃 dancer dance|🕺 man dancing|🏃 running run|🚶 walking",
    ),
  },
  {
    id: "nature",
    get label() {
      return tClient("emoji.nature")
    },
    icon: "🐻",
    emojis: list(
      "🐶 dog puppy|🐱 cat kitten|🐭 mouse|🐹 hamster|🐰 rabbit bunny|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🐔 chicken|🐧 penguin|🐦 bird|🐤 chick|🦆 duck|🦅 eagle|🦉 owl|🦇 bat|🐺 wolf|🐴 horse|🦄 unicorn|🐝 bee honeybee|🐛 bug|🦋 butterfly|🐌 snail|🐞 ladybug|🐢 turtle|🐍 snake|🦎 lizard|🐙 octopus|🦀 crab|🐠 tropical fish|🐟 fish|🐬 dolphin|🐳 whale|🦈 shark|🐊 crocodile|🐘 elephant|🦒 giraffe|🐪 camel|🐎 racehorse|🐕 dog|🐈 cat|🐿️ chipmunk squirrel|🦔 hedgehog|🌵 cactus|🎄 christmas tree|🌲 evergreen tree|🌳 tree|🌴 palm tree|🌱 seedling plant|🌿 herb|☘️ shamrock|🍀 four leaf clover luck|🍁 maple leaf|🍂 fallen leaf autumn|🌾 rice|🌷 tulip|🌹 rose|🥀 wilted flower|🌺 hibiscus|🌸 cherry blossom|🌼 blossom|🌻 sunflower|🌞 sun face|🌝 full moon face|🌛 moon|🌙 crescent moon|⭐ star|🌟 glowing star|✨ sparkles|⚡ zap lightning|🔥 fire lit hot|🌈 rainbow|☀️ sun sunny|⛅ partly cloudy|☁️ cloud|🌧️ rain|⛈️ thunderstorm|❄️ snowflake snow|☃️ snowman|💨 wind dash|💧 droplet water|🌊 wave ocean|🌍 earth globe world",
    ),
  },
  {
    id: "food",
    get label() {
      return tClient("emoji.food")
    },
    icon: "🍔",
    emojis: list(
      "🍏 green apple|🍎 apple red|🍐 pear|🍊 orange tangerine|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🫐 blueberries|🍒 cherries|🍑 peach|🥭 mango|🍍 pineapple|🥥 coconut|🥝 kiwi|🍅 tomato|🥑 avocado|🍆 eggplant|🥔 potato|🥕 carrot|🌽 corn|🌶️ hot pepper chili|🥒 cucumber|🥦 broccoli|🧄 garlic|🧅 onion|🍄 mushroom|🥜 peanuts|🍞 bread|🥐 croissant|🥖 baguette|🥨 pretzel|🧀 cheese|🥚 egg|🍳 cooking fried egg|🥞 pancakes|🧇 waffle|🥓 bacon|🍗 poultry leg chicken|🍖 meat|🌭 hot dog|🍔 hamburger burger|🍟 fries|🍕 pizza|🥪 sandwich|🌮 taco|🌯 burrito|🥙 falafel stuffed flatbread shawarma|🧆 falafel|🥗 salad|🍝 spaghetti pasta|🍜 ramen noodles|🍲 stew|🍛 curry|🍣 sushi|🍱 bento|🥟 dumpling|🍤 shrimp|🍚 rice|🍦 ice cream|🍩 doughnut donut|🍪 cookie|🎂 birthday cake|🍰 cake shortcake|🧁 cupcake|🍫 chocolate|🍬 candy|🍭 lollipop|🍯 honey|🥛 milk|☕ coffee tea hot|🍵 tea|🧃 juice box|🥤 soda cup|🧋 bubble tea boba|🍶 sake|🍺 beer|🍻 beers cheers|🥂 champagne toast|🍷 wine|🍸 cocktail|🍹 tropical drink|🧉 mate|🧊 ice|🥄 spoon|🍴 fork knife|🍽️ plate",
    ),
  },
  {
    id: "activity",
    get label() {
      return tClient("emoji.activity")
    },
    icon: "⚽",
    emojis: list(
      "⚽ soccer football|🏀 basketball|🏈 american football|⚾ baseball|🎾 tennis|🏐 volleyball|🏉 rugby|🎱 billiards 8ball|🏓 ping pong|🏸 badminton|🏒 hockey|🥅 goal|⛳ golf|🏹 bow arrow|🎣 fishing|🥊 boxing|🥋 martial arts|⛸️ ice skate|🎿 ski|🏂 snowboard|🏋️ weightlifting gym|🤸 cartwheel|🧘 yoga meditation|🏄 surfing|🏊 swimming|🚴 biking cycling|🏆 trophy win|🥇 gold medal first|🥈 silver medal|🥉 bronze medal|🏅 medal|🎖️ military medal|🎗️ ribbon|🎫 ticket|🎟️ admission tickets|🎪 circus|🎭 theater|🎨 art palette|🎬 clapper movie|🎤 microphone sing|🎧 headphones music|🎼 score|🎹 piano keyboard|🥁 drum|🎷 saxophone|🎺 trumpet|🎸 guitar|🎻 violin|🎲 dice game|♟️ chess|🎯 bullseye target dart|🎳 bowling|🎮 video game controller|🕹️ joystick|🧩 puzzle|🎉 tada party celebrate|🎊 confetti|🎈 balloon|🎁 gift present|🎀 ribbon bow|🎃 jack o lantern halloween|🎆 fireworks|🎇 sparkler",
    ),
  },
  {
    id: "travel",
    get label() {
      return tClient("emoji.travel")
    },
    icon: "🚗",
    emojis: list(
      "🚗 car automobile|🚕 taxi|🚙 suv|🚌 bus|🚎 trolleybus|🏎️ race car|🚓 police car|🚑 ambulance|🚒 fire engine|🚐 minibus|🛻 pickup truck|🚚 truck delivery|🚜 tractor|🛵 scooter|🏍️ motorcycle|🚲 bicycle bike|🛴 kick scooter|🚨 siren alert|🚥 traffic light|🛑 stop sign|🚧 construction|⚓ anchor|⛵ sailboat|🚤 speedboat|🛳️ ship cruise|🚢 ship|✈️ airplane plane flight|🛫 departure|🛬 arrival|🚁 helicopter|🚀 rocket launch ship|🛸 ufo|🚂 train locomotive|🚆 train|🚇 metro subway|🚉 station|🗺️ map|🧭 compass|🏔️ mountain snow|⛰️ mountain|🌋 volcano|🏕️ camping|🏖️ beach|🏜️ desert|🏝️ island|🏟️ stadium|🏛️ classical building|🏗️ construction building|🏠 house home|🏡 house garden|🏢 office building|🏥 hospital|🏦 bank|🏨 hotel|🏪 store shop|🏫 school|🏰 castle|🕌 mosque|🕋 kaaba|⛪ church|🗼 tower|🗽 statue of liberty|🌆 city dusk|🌃 night city|🌅 sunrise|🌄 sunrise mountains|🌉 bridge night|🎢 roller coaster|🎡 ferris wheel",
    ),
  },
  {
    id: "objects",
    get label() {
      return tClient("emoji.objects")
    },
    icon: "💡",
    emojis: list(
      "⌚ watch|📱 phone mobile|💻 laptop computer|⌨️ keyboard|🖥️ desktop computer|🖨️ printer|🖱️ mouse|💾 floppy save|💿 disc cd|📷 camera|📸 camera flash photo|🎥 movie camera|📺 tv television|📻 radio|🎙️ studio microphone podcast|⏰ alarm clock|⏳ hourglass waiting|🔋 battery|🔌 plug|💡 bulb idea light|🔦 flashlight|🕯️ candle|💸 money wings|💵 dollar|💰 money bag|💳 credit card|💎 gem diamond|⚖️ scales balance|🔧 wrench|🔨 hammer|🛠️ tools|⚙️ gear settings|🔩 nut bolt|🧱 brick|🧲 magnet|🔫 water pistol|💣 bomb|🔪 knife|🛡️ shield|🔮 crystal ball|💊 pill|💉 syringe|🧬 dna|🔬 microscope|🔭 telescope|🧹 broom|🧺 basket|🧻 toilet paper|🚪 door|🛏️ bed|🛋️ couch|🪑 chair|🧸 teddy bear|🖼️ picture frame|🛍️ shopping bags|🛒 cart shopping|🎒 backpack|👓 glasses|🕶️ sunglasses|👔 shirt tie|👕 tshirt|👖 jeans|👗 dress|👟 sneaker shoe|👑 crown king|🎩 top hat|💄 lipstick|💍 ring|✉️ envelope|📧 email|📨 incoming envelope|📦 package box|📫 mailbox|📝 memo note|📄 page document|📃 page curl|📑 bookmark tabs|📊 bar chart|📈 chart up trending|📉 chart down|🗒️ notepad|🗓️ calendar spiral|📅 calendar date|📆 tear off calendar|📁 folder|📂 open folder|📌 pushpin pin|📍 round pushpin location|📎 paperclip|✂️ scissors|🖊️ pen|✏️ pencil|🔍 search magnifying|🔒 lock locked|🔓 unlock|🔑 key|🗝️ old key|📚 books|📖 book open|🔖 bookmark|🏷️ label tag|📢 loudspeaker|📣 megaphone|🔔 bell notification|🔕 bell off mute",
    ),
  },
  {
    id: "symbols",
    get label() {
      return tClient("emoji.symbols")
    },
    icon: "❤️",
    emojis: list(
      "❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid heart arrow|💝 heart ribbon|💯 100 hundred perfect|💢 anger|💥 boom collision|💫 dizzy star|💦 sweat drops|💬 speech balloon comment|💭 thought balloon|🗯️ anger bubble|💤 zzz sleep|✅ check mark done yes|☑️ ballot check|✔️ check|❌ cross x no|❎ cross mark button|➕ plus add|➖ minus|➗ divide|✖️ multiply|❓ question|❔ white question|❗ exclamation|❕ white exclamation|‼️ double exclamation|⁉️ interrobang|⚠️ warning|🚫 prohibited no|⛔ no entry|♻️ recycle|🔱 trident|⚜️ fleur de lis|🔰 beginner|⭕ circle|🟢 green circle|🟡 yellow circle|🔴 red circle|🔵 blue circle|🟣 purple circle|⚫ black circle|⚪ white circle|🟩 green square|🟥 red square|🟦 blue square|🔶 orange diamond|🔷 blue diamond|▶️ play|⏸️ pause|⏹️ stop|⏺️ record|⏭️ next track|⏮️ previous track|🔁 repeat|🔀 shuffle|🔼 up|🔽 down|⬆️ up arrow|⬇️ down arrow|⬅️ left arrow|➡️ right arrow|↩️ return|🔄 counterclockwise refresh|🆗 ok button|🆕 new|🆒 cool|🆓 free|🆙 up button|🔝 top|🔜 soon|ℹ️ information info|#️⃣ hash number|🔢 numbers|🔤 abc|©️ copyright|®️ registered|™️ trademark|☪️ star crescent|☮️ peace|☯️ yin yang|♾️ infinity|🏳️ white flag|🏴 black flag|🏁 checkered flag finish|🚩 red flag|🏳️‍🌈 rainbow flag",
    ),
  },
]

export const ALL_EMOJIS: ReadonlyArray<Emoji> = EMOJI_CATEGORIES.flatMap((c) => c.emojis)

/** Emojis whose words start with every word of the query: "red hea" finds ❤️. At most 64. */
export const searchEmoji = (query: string): ReadonlyArray<Emoji> => {
  const parts = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return []
  return ALL_EMOJIS.filter((e) => parts.every((p) => e.words.some((w) => w.startsWith(p)))).slice(0, 64)
}

/** How many recent emojis the panel keeps. */
export const RECENT_MAX = 24

/** `char` first, without repeats, at most `RECENT_MAX`. */
export const pushRecent = (recent: ReadonlyArray<string>, char: string): ReadonlyArray<string> =>
  [char, ...recent.filter((c) => c !== char)].slice(0, RECENT_MAX)

/** Puts `insert` in place of the selection; the caret lands right after it. */
export const insertAt = (
  text: string,
  sel: Selection | null,
  insert: string,
): { readonly text: string; readonly sel: Selection } => {
  const start = Math.max(0, Math.min(sel?.start ?? text.length, text.length))
  const end = Math.max(start, Math.min(sel?.end ?? text.length, text.length))
  const caret = start + insert.length
  return { text: text.slice(0, start) + insert + text.slice(end), sel: { start: caret, end: caret } }
}

/** Saved recents (local or device storage): newest first, no repeats, capped; none when missing or malformed. */
export const parseRecent = (raw: string | null): ReadonlyArray<string> =>
  raw === null
    ? []
    : [
        ...new Set(
          Option.getOrElse(
            Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)))(raw),
            () => [],
          ),
        ),
      ].slice(0, RECENT_MAX)
