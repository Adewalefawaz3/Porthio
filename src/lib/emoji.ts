// A light emoji set (no library download): enough for everyday chat.
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export const EMOJI_SETS: { id: string; label: string; icon: string; list: string }[] = [
  { id: "smileys", label: "Smileys", icon: "😀", list:
    "😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠️ 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾 🙈 🙉 🙊" },
  { id: "people", label: "Gestures", icon: "👍", list:
    "👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 🖕 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪 🦾 🧠 👀 👁️ 👅 👄 🫶 🙋 🙆 🙅 🤷 🤦 🙇 💁 🧏 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 👮 🧑‍🎓 🧑‍💻 🧑‍🍳 🧑‍🔧 🧑‍⚕️ 🧑‍🏫 🧑‍🎤 💃 🕺 👯 🧘 🏃 🚶 👫 👬 👭 💏 💑 👪" },
  { id: "hearts", label: "Hearts", icon: "❤️", list:
    "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💯 💢 💥 💫 💦 💨 🕳️ 💬 🗨️ 💭 💤 ✨ 🌟 ⭐ 🔥 🌈 ☀️ ⚡ ❄️ 🎉 🎊" },
  { id: "nature", label: "Animals & food", icon: "🐶", list:
    "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦅 🦉 🐺 🐴 🦄 🐝 🦋 🐌 🐞 🐢 🐍 🦎 🐙 🐠 🐬 🐳 🦈 🐊 🐘 🦒 🐪 🌵 🌴 🌲 🌳 🌱 🌿 🍀 🍁 🌸 🌹 🌻 🌼 🍎 🍊 🍋 🍌 🍉 🍇 🍓 🍒 🍍 🥭 🥥 🥑 🍅 🌶️ 🌽 🥕 🧅 🥔 🍞 🧀 🥚 🍳 🍗 🍖 🍔 🍟 🍕 🌭 🥪 🌮 🍝 🍜 🍲 🍛 🍚 🍤 🍩 🍪 🎂 🍰 🍫 🍬 🍿 ☕ 🍵 🧃 🥤 🍺 🍷 🥂 🍾" },
  { id: "activity", label: "Activities", icon: "⚽", list:
    "⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥊 🥋 ⛳ 🏆 🥇 🥈 🥉 🏅 🎖️ 🎮 🕹️ 🎲 ♟️ 🎯 🎳 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🎬 🎨 🎭 🎟️ 🎫 🎪 🚗 🚕 🚌 🏍️ 🚲 ✈️ 🚀 🛳️ 🏠 🏫 🏢 🏥 🏦 ⛪ 🕌 🏟️ 🗽 🌍 🏖️ 🏝️ ⛰️ 🌋 🗺️" },
  { id: "objects", label: "Objects", icon: "💡", list:
    "📱 💻 ⌨️ 🖥️ 🖨️ 🖱️ 💾 📷 📸 🎥 📺 📻 ⏰ ⌛ 💡 🔦 🕯️ 💸 💵 💰 💳 💎 ⚖️ 🔧 🔨 ⚙️ 🔫 💣 🔪 🛡️ 💊 💉 🩺 🧬 🔬 🔭 📡 🧯 🛒 🎁 🎈 🎀 📦 📫 📮 📝 ✏️ 🖊️ 📌 📍 📎 ✂️ 📁 📅 📆 🗓️ 📊 📈 📉 📚 📖 🔖 🔒 🔓 🔑 🗝️ 🔔 🔕 📣 📢 ✅ ☑️ ❌ ❎ ➕ ➖ ❓ ❗ ‼️ ⁉️ ⚠️ 🚫 ⛔ ♻️ 🆗 🆕 🆓 🔝 🔜 ▶️ ⏸️ ⏹️ 🔁 ➡️ ⬅️ ⬆️ ⬇️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🇳🇬" },
];

const KEY = "porthio.recentEmoji";
export function recentEmoji(): string[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.slice(0, 24) : []; } catch { return []; }
}
export function rememberEmoji(e: string) {
  try { localStorage.setItem(KEY, JSON.stringify([e, ...recentEmoji().filter((x) => x !== e)].slice(0, 24))); } catch { /* private mode */ }
}
