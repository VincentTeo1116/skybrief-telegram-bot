/**
 * The friendly opening lines of the daily report: the greeting and the one-line "verdict".
 *
 * Everything here is fixed text chosen by fixed rules (no AI), so it can never invent weather. Each kind of day has
 * a few wordings and the calendar date picks one, so the report doesn't read the same every morning.
 * Edit the wording freely. Rows are [English, Bahasa Melayu, 中文]; {h} is a time, {n} a first name.
 */
import { RAIN_LIKELY, RAIN_POSSIBLE, STORM_CODES, aqiPeakOn, dailyIndex, hoursBetween, isRainingNow, nextHours, pct } from "./insights";
import type { Lang, Report } from "./types";

type Row = [string, string, string];
const IDX: Record<Lang, number> = { en: 0, ms: 1, zh: 2 };

export type Mood = "storm" | "raining" | "rain" | "airBad" | "airSensitive" | "heat" | "uv" | "hot" | "chance" | "warned" | "nice";

export const TODAY_LINES: Record<Mood, Row[]> = {
  storm: [
    ["⛈ Thunderstorms around. Stay under cover if you can.", "⛈ Ribut petir berhampiran. Berteduhlah jika boleh.", "⛈ 附近有雷暴，尽量待在室内。"],
    ["⛈ Stormy hours ahead. Avoid open areas and tall trees.", "⛈ Cuaca ribut menanti. Elakkan kawasan lapang dan pokok tinggi.", "⛈ 接下来有雷雨，请避开空旷处和大树。"],
    ["⛈ Thunder is on the way. Plan to be indoors.", "⛈ Guruh bakal datang. Rancang untuk berada di dalam.", "⛈ 雷雨将至，最好安排在室内活动。"],
  ],
  raining: [
    ["🌧 It's raining now. Don't leave without an umbrella.", "🌧 Hujan sedang turun. Jangan keluar tanpa payung.", "🌧 现在正在下雨，出门记得带伞。"],
    ["🌧 Wet out there right now. Drive carefully.", "🌧 Basah di luar sekarang. Pandu berhati-hati.", "🌧 外面正下着雨，开车请小心。"],
    ["🌧 Rain is falling. Give yourself extra travel time.", "🌧 Hujan turun. Peruntukkan masa perjalanan lebih.", "🌧 正在下雨，出行请预留多一点时间。"],
  ],
  rain: [
    ["☔ Take an umbrella. Rain is likely around {h}.", "☔ Bawa payung. Hujan berkemungkinan sekitar {h}.", "☔ 记得带伞，{h} 前后可能下雨。"],
    ["☔ Rain is expected around {h}, so pack an umbrella.", "☔ Hujan dijangka sekitar {h}, jadi bawalah payung.", "☔ 预计 {h} 前后下雨，带上雨伞吧。"],
    ["☔ Dry for now? Rain is likely around {h}.", "☔ Kering buat masa ini? Hujan mungkin turun sekitar {h}.", "☔ 现在还没下？{h} 前后很可能下雨。"],
  ],
  airBad: [
    ["😷 The air is unhealthy. Wear a mask outdoors.", "😷 Udara tidak sihat. Pakai pelitup di luar.", "😷 空气不健康，外出请戴口罩。"],
    ["😷 Poor air today. Keep windows closed where you can.", "😷 Udara kurang baik hari ini. Tutup tingkap jika boleh.", "😷 今天空气差，尽量关好门窗。"],
    ["😷 Hazy conditions. Go easy on outdoor exercise.", "😷 Keadaan berjerebu. Kurangkan senaman di luar.", "😷 空气浑浊，户外运动请适可而止。"],
  ],
  airSensitive: [
    ["😷 Air is not great for sensitive people today.", "😷 Udara kurang sesuai untuk golongan sensitif hari ini.", "😷 今天的空气对敏感人群不太友好。"],
    ["😷 If you have asthma or allergies, take it easy outside.", "😷 Jika anda ada asma atau alahan, berhati-hati di luar.", "😷 有哮喘或过敏的话，外出请多留意。"],
    ["😷 Air quality is slipping. Sensitive groups, limit time outdoors.", "😷 Kualiti udara merosot. Golongan sensitif, hadkan masa di luar.", "😷 空气质量下降，敏感人群请减少户外活动。"],
  ],
  heat: [
    ["🥵 Dangerously hot today. Drink water and stay in the shade.", "🥵 Panas berbahaya hari ini. Minum air dan berteduh.", "🥵 今天酷热危险，多喝水、待在阴凉处。"],
    ["🥵 Extreme heat. Avoid the midday sun.", "🥵 Panas melampau. Elakkan matahari tengah hari.", "🥵 极端高温，避免正午日晒。"],
    ["🥵 It will feel like an oven. Keep cool and hydrated.", "🥵 Rasanya seperti ketuhar. Kekal sejuk dan cukup air.", "🥵 体感像蒸笼，注意降温补水。"],
  ],
  uv: [
    ["🧴 Strong sun today. Sunscreen before you head out.", "🧴 Matahari terik hari ini. Sapu pelindung sebelum keluar.", "🧴 今天阳光很强，出门前涂好防晒。"],
    ["😎 Bright and fierce. Shades and sunscreen are your friends.", "😎 Cerah dan terik. Cermin mata hitam dan pelindung amat berguna.", "😎 阳光猛烈，墨镜和防晒不能少。"],
    ["🧴 UV is very high. Seek shade around midday.", "🧴 UV sangat tinggi. Cari teduhan sekitar tengah hari.", "🧴 紫外线极强，正午尽量待在阴凉处。"],
  ],
  hot: [
    ["💧 Hot and sticky. Keep a water bottle close.", "💧 Panas dan melekit. Bawa botol air.", "💧 又热又闷，水壶别离手。"],
    ["💧 A warm one. Drink plenty of water.", "💧 Hari yang panas. Minum air banyak-banyak.", "💧 天气炎热，记得多喝水。"],
    ["🌡 It will feel hotter than it looks. Stay hydrated.", "🌡 Akan terasa lebih panas daripada bacaan. Cukupkan air.", "🌡 体感比气温更热，记得补水。"],
  ],
  chance: [
    ["🌦 A shower is possible around {h}. An umbrella wouldn't hurt.", "🌦 Mungkin hujan renyai sekitar {h}. Bawa payung pun elok.", "🌦 {h} 前后或有阵雨，带把伞更安心。"],
    ["🌦 Skies may turn around {h}. Keep an umbrella handy.", "🌦 Cuaca mungkin berubah sekitar {h}. Sediakan payung.", "🌦 {h} 前后天色可能转变，备好雨伞。"],
    ["🌂 Showers possible around {h}. Keep an umbrella.", "🌂 Mungkin hujan sekitar {h}. Sediakan payung.", "🌂 {h} 前后可能有阵雨，带把伞吧。"],
  ],
  warned: [
    ["⚠️ Check the official warning above before you head out.", "⚠️ Semak amaran rasmi di atas sebelum keluar.", "⚠️ 出门前请先查看上面的官方警报。"],
  ],
  nice: [
    ["😊 Looks like a comfortable day. Enjoy it!", "😊 Nampaknya hari yang selesa. Selamat menikmati!", "😊 今天看起来很舒适，好好享受！"],
    ["🌿 Nothing dramatic in the sky today. Have a good one!", "🌿 Tiada yang luar biasa di langit hari ini. Semoga hari anda baik!", "🌿 今天天气平稳，祝您顺心！"],
    ["✨ A pleasant outlook. A good day to get things done.", "✨ Ramalan yang menyenangkan. Hari yang baik untuk beraktiviti.", "✨ 天气宜人，适合出门办事。"],
  ],
};

export const TOMORROW_LINES: Record<Exclude<Mood, "raining" | "warned">, Row[]> = {
  storm: [
    ["⛈ Thunderstorms expected tomorrow. Plan indoor options.", "⛈ Ribut petir dijangka esok. Sediakan pelan dalam bangunan.", "⛈ 明天预计有雷暴，安排些室内活动吧。"],
    ["⛈ A stormy day is coming. Leave early if you travel.", "⛈ Hari yang bergelora bakal tiba. Bertolak awal jika bergerak.", "⛈ 明天有雷雨，出行请早点动身。"],
  ],
  rain: [
    ["☔ Pack an umbrella tonight: rain is likely tomorrow.", "☔ Sediakan payung malam ini: esok mungkin hujan.", "☔ 今晚就把伞备好，明天很可能下雨。"],
    ["☔ A wet day looks likely tomorrow.", "☔ Esok nampaknya hari yang basah.", "☔ 明天多半是个雨天。"],
  ],
  airBad: [
    ["😷 Poor air expected tomorrow. Have a mask ready.", "😷 Udara tidak sihat dijangka esok. Sediakan pelitup.", "😷 明天空气预计不佳，备好口罩。"],
    ["😷 Hazy outlook for tomorrow. Keep outdoor plans light.", "😷 Esok dijangka berjerebu. Ringankan aktiviti luar.", "😷 明天空气浑浊，户外安排别太多。"],
  ],
  airSensitive: [
    ["😷 Sensitive groups may want to limit time outside tomorrow.", "😷 Golongan sensitif mungkin perlu hadkan masa di luar esok.", "😷 明天敏感人群宜减少外出。"],
    ["😷 Air may bother sensitive people tomorrow.", "😷 Udara mungkin mengganggu golongan sensitif esok.", "😷 明天的空气可能让敏感人群不适。"],
  ],
  heat: [
    ["🥵 Dangerous heat tomorrow. Plan around the midday sun.", "🥵 Panas berbahaya esok. Elakkan aktiviti tengah hari.", "🥵 明天酷热危险，避开正午外出。"],
    ["🥵 Tomorrow will be scorching. Stock up on water.", "🥵 Esok akan sangat panas. Sediakan air secukupnya.", "🥵 明天非常炎热，多备些水。"],
  ],
  uv: [
    ["🧴 Strong sun tomorrow. Keep sunscreen by the door.", "🧴 Matahari terik esok. Letakkan pelindung dekat pintu.", "🧴 明天阳光强烈，防晒放在门口别忘了。"],
    ["😎 A bright, sharp-sun day tomorrow.", "😎 Esok hari yang cerah dan terik.", "😎 明天阳光灿烂而猛烈。"],
  ],
  hot: [
    ["💧 Another warm one tomorrow. Stay hydrated.", "💧 Esok panas lagi. Minum air secukupnya.", "💧 明天依然炎热，记得补水。"],
    ["💧 Warm and humid tomorrow. Dress light.", "💧 Esok panas dan lembap. Pakai pakaian nipis.", "💧 明天闷热，穿清爽些。"],
  ],
  chance: [
    ["🌦 Showers are possible tomorrow.", "🌦 Esok mungkin ada hujan renyai.", "🌦 明天可能有阵雨。"],
    ["🌂 Keep an umbrella handy tomorrow.", "🌂 Sediakan payung untuk esok.", "🌂 明天记得备把伞。"],
  ],
  nice: [
    ["😊 Tomorrow looks comfortable. Rest well!", "😊 Esok nampak selesa. Rehat secukupnya!", "😊 明天天气舒适，今晚好好休息！"],
    ["🌿 A calm day ahead tomorrow.", "🌿 Esok hari yang tenang.", "🌿 明天是平静的一天。"],
  ],
};

const GREETINGS: Record<"morning" | "afternoon" | "evening", { emoji: string; named: Row; plain: Row }> = {
  morning: { emoji: "☀️", named: ["Good morning, {n}!", "Selamat pagi, {n}!", "早安，{n}！"], plain: ["Good morning!", "Selamat pagi!", "早安！"] },
  afternoon: { emoji: "🌤️", named: ["Good afternoon, {n}!", "Selamat tengah hari, {n}!", "下午好，{n}！"], plain: ["Good afternoon!", "Selamat tengah hari!", "下午好！"] },
  evening: { emoji: "🌙", named: ["Good evening, {n}!", "Selamat petang, {n}!", "晚上好，{n}！"], plain: ["Good evening!", "Selamat petang!", "晚上好！"] },
};

const MAX_NAME = 32;

/** "☀️ Good morning, Vincent!" by the clock of the place. `escape` protects the name for Telegram HTML. */
export function greeting(localIso: string, lang: Lang, name: string | undefined, escape: (s: string) => string): { emoji: string; text: string } {
  const hour = Number(localIso.slice(11, 13));
  const g = GREETINGS[hour >= 4 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "evening"];
  const first = [...(name ?? "").trim()].slice(0, MAX_NAME).join(""); // by characters, so an emoji is never cut in half
  const text = first ? g.named[IDX[lang] ?? 0].replace("{n}", () => escape(first)) : g.plain[IDX[lang] ?? 0];
  return { emoji: g.emoji, text };
}

/** Which wording today: the same all day, different the next. */
function pick(rows: Row[], date: string, lang: Lang): string {
  const day = Math.abs(Math.round(hoursBetween("1970-01-01T00:00", `${date}T00:00`) / 24));
  return rows[day % rows.length][IDX[lang] ?? 0];
}

/**
 * What matters most right now, most serious first. Looks at the data only, never at which report sections a person
 * has hidden: hiding the rain section must not turn a rainy day into "a comfortable day".
 */
export function todayMood(r: Report, warned: boolean): { mood: Mood; at: string | null } {
  const c = r.wx.current;
  const hour = Number(c.time.slice(11, 13));
  const rows = nextHours(r, 7);
  const ahead = rows.slice(1).length ? rows.slice(1) : rows;
  const peak = ahead.reduce<(typeof ahead)[number] | null>((best, x) => (best === null || x.prob > best.prob ? x : best), null);
  const aqi = r.aq?.aqi ?? 0;
  const feels = c.apparent_temperature;
  const uv = r.wx.daily.uv_index_max[dailyIndex(r)] ?? 0;

  if ((c.weather_code != null && STORM_CODES.has(c.weather_code)) || rows.some((x) => x.code != null && STORM_CODES.has(x.code))) return { mood: "storm", at: null };
  if (isRainingNow(r)) return { mood: "raining", at: null };
  if (peak && peak.prob >= RAIN_LIKELY) return { mood: "rain", at: peak.time };
  if (aqi > 150) return { mood: "airBad", at: null };
  if (feels != null && feels >= 38) return { mood: "heat", at: null };
  if (aqi > 100) return { mood: "airSensitive", at: null };
  // "showers possible" comes before the sun and heat lines: strong UV is nearly every day here, an umbrella is a choice
  if (peak && peak.prob >= RAIN_POSSIBLE) return { mood: "chance", at: peak.time };
  if (uv >= 8 && hour < 15) return { mood: "uv", at: null };
  if (feels != null && feels >= 34) return { mood: "hot", at: null };
  return { mood: warned ? "warned" : "nice", at: null }; // never "enjoy your day" under an official warning
}

export function todayHeadline(r: Report, lang: Lang, warned: boolean, hourText: (iso: string) => string): string {
  const { mood, at } = todayMood(r, warned);
  return pick(TODAY_LINES[mood], r.wx.current.time.slice(0, 10), lang).replace("{h}", () => (at ? hourText(at) : ""));
}

/** The same idea for a whole future day, from its daily values. `di` = index into wx.daily. */
export function tomorrowMood(r: Report, di: number): keyof typeof TOMORROW_LINES {
  const d = r.wx.daily;
  const code = d.weather_code[di];
  const prob = pct(d.precipitation_probability_max[di]);
  const aqi = aqiPeakOn(r, d.time[di])?.aqi ?? 0;
  const feels = d.apparent_temperature_max?.[di] ?? d.temperature_2m_max[di];
  const uv = d.uv_index_max[di] ?? 0;

  if (code != null && STORM_CODES.has(code)) return "storm";
  if (prob >= RAIN_LIKELY) return "rain";
  if (aqi > 150) return "airBad";
  if (feels != null && feels >= 38) return "heat";
  if (aqi > 100) return "airSensitive";
  if (prob >= RAIN_POSSIBLE) return "chance";
  if (uv >= 8) return "uv";
  if (feels != null && feels >= 34) return "hot";
  return "nice";
}

export function tomorrowHeadline(r: Report, di: number, lang: Lang): string {
  return pick(TOMORROW_LINES[tomorrowMood(r, di)], r.wx.daily.time[di], lang);
}
