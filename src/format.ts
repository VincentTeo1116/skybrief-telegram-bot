/**
 * Turn a Report into pretty Telegram HTML. Pure functions: easy to unit-test.
 * Every public function takes the user's `Prefs` (language, hidden sections, units, clock, compact mode).
 */
import { greeting, todayHeadline, tomorrowHeadline } from "./headlines";
import * as i18n from "./i18n";
import { t } from "./i18n";
import {
  RAIN_CODES,
  RAIN_LIKELY,
  RAIN_POSSIBLE,
  STORM_CODES,
  aqiOutlook,
  aqiPeakOn,
  bestOutside,
  dailyIndex,
  dayPeriods,
  isRainingNow,
  nextHours,
  pct,
  rainChance,
  trend,
  type Window,
} from "./insights";
import type { Lang, Prefs, Report } from "./types";
import { deg, deltaDisplay, speed, unitLetter } from "./units";
import { escapeHtml as esc } from "./util";
import { clip, stateSegment, type State, type Warning } from "./warnings";
import { placeLabel } from "./weather";

export const SECTIONS = ["details", "sun", "air", "rain", "best", "forecast", "tips"] as const;
export type Section = (typeof SECTIONS)[number];

const DIVIDER = "┈".repeat(16);

// WMO weather code -> [day emoji, night emoji]
const WMO_EMOJI: Record<number, [string, string]> = {
  0: ["☀️", "🌙"], 1: ["🌤️", "🌙"], 2: ["⛅", "☁️"], 3: ["☁️", "☁️"],
  45: ["🌫️", "🌫️"], 48: ["🌫️", "🌫️"],
  51: ["🌦️", "🌧️"], 53: ["🌦️", "🌧️"], 55: ["🌧️", "🌧️"], 56: ["🌧️", "🌧️"], 57: ["🌧️", "🌧️"],
  61: ["🌦️", "🌧️"], 63: ["🌧️", "🌧️"], 65: ["🌧️", "🌧️"], 66: ["🌧️", "🌧️"], 67: ["🌧️", "🌧️"],
  71: ["🌨️", "🌨️"], 73: ["🌨️", "🌨️"], 75: ["❄️", "❄️"], 77: ["🌨️", "🌨️"],
  80: ["🌦️", "🌧️"], 81: ["🌧️", "🌧️"], 82: ["⛈️", "⛈️"],
  85: ["🌨️", "🌨️"], 86: ["❄️", "❄️"],
  95: ["⛈️", "⛈️"], 96: ["⛈️", "⛈️"], 99: ["⛈️", "⛈️"],
};
const AQI_LIMITS: [number, string][] = [[50, "🟢"], [100, "🟡"], [150, "🟠"], [200, "🔴"], [300, "🟣"], [1e9, "🟤"]];
const UV_LIMITS = [3, 6, 8, 11, 1e9];

// ------------------------------------------------------------------ helpers
export function wmo(code: number | null | undefined, isDay: boolean, lang: Lang): [string, string] {
  const [day, night] = (code != null && WMO_EMOJI[code]) || ["🌡️", "🌡️"];
  return [i18n.wmoText(code, lang), isDay ? day : night];
}

export function aqiLevel(aqi: number): number {
  const i = AQI_LIMITS.findIndex(([limit]) => aqi <= limit);
  return i >= 0 ? i : AQI_LIMITS.length - 1;
}

export function aqiBand(aqi: number, lang: Lang): [string, string] {
  const lvl = aqiLevel(aqi);
  return [AQI_LIMITS[lvl][1], i18n.aqiLabel(lvl, lang)];
}

export function uvLabel(uv: number, lang: Lang): string {
  const i = UV_LIMITS.findIndex((limit) => uv < limit);
  return i18n.uvText(i >= 0 ? i : UV_LIMITS.length - 1, lang);
}

const hr = (iso: string, p: Prefs) => i18n.hourLabel(iso, p.lang, p.clock);
const rangeOf = (w: Window, p: Prefs) => i18n.rangeLabel(w.start, w.end, p.lang, p.clock);

// ---------------------------------------------------------------- sections
export type RainLevel = "now" | "likely" | "chance" | "none";

/** The 6-hour rain outlook as plain words (shared by the chat report and the mini app). `more` continues `text`. */
export function rainSummary(r: Report, p: Prefs): { level: RainLevel; text: string; more: string } {
  const lang = p.lang;
  const all = nextHours(r, 7);
  const rows = all.slice(1).length ? all.slice(1) : all;
  const peak = rows.reduce<(typeof rows)[number] | null>((best, x) => (best === null || x.prob > best.prob ? x : best), null);
  if (isRainingNow(r)) {
    return { level: "now", text: t(lang, "raining_now"), more: peak && peak.prob >= RAIN_POSSIBLE ? t(lang, "raining_more") : "" };
  }
  // words, not the percentage: the number overstates the chance (see RAIN_LIKELY)
  if (peak && peak.prob >= RAIN_LIKELY) return { level: "likely", text: t(lang, "rain_likely", { h: hr(peak.time, p) }), more: "" };
  if (peak && peak.prob >= RAIN_POSSIBLE) return { level: "chance", text: t(lang, "rain_chance", { h: hr(peak.time, p) }), more: "" };
  return { level: "none", text: t(lang, "rain_none"), more: "" };
}

function rainOutlook(r: Report, p: Prefs): string {
  const s = rainSummary(r, p);
  if (s.level === "now") return `🌧 <b>${s.text}</b>${s.more}`;
  if (s.level === "likely") return `☔ <b>${s.text}</b>`;
  if (s.level === "chance") return `🌦 ${s.text}`;
  return `✅ ${s.text}`;
}

/** The AQI outlook sentence (shared by the chat report and the mini app), or null when there is none worth showing. */
export function airOutlookInfo(r: Report, p: Prefs): { kind: "rising" | "falling" | "steady"; text: string } | null {
  const aq = r.aq;
  const o = aqiOutlook(r);
  // The outlook is the MODEL's. If a measured station reading disagrees a lot with the model's current value,
  // the model's numbers would contradict the headline ("AQI 160" then "steady around 70"), so leave it out.
  if (!o || (aq?.station && Math.abs(aq.aqi - o.base) > 15)) return null;
  return { kind: o.kind, text: t(p.lang, `aqi_${o.kind}`, { aqi: o.aqi, h: hr(o.time, p) }) };
}

/** "Today: 5–10 PM" / "No comfortable window left today" + "Tomorrow: …" (shared by the chat report and the mini app). */
export function bestLines(r: Report, p: Prefs): string[] {
  const lang = p.lang;
  const b = bestOutside(r);
  const lines: string[] = [];
  if (b.today) lines.push(t(lang, "best_today", { r: rangeOf(b.today, p) }));
  else if (b.today === null) lines.push(t(lang, "best_none_today"));
  if (!b.today) lines.push(b.tomorrow ? t(lang, "best_tomorrow", { r: rangeOf(b.tomorrow, p) }) : t(lang, "best_none_tomorrow"));
  return lines;
}

export function tips(r: Report, lang: Lang): string[] {
  const c = r.wx.current;
  const d = r.wx.daily;
  const di = dailyIndex(r);
  const out: string[] = [];
  const upcoming = nextHours(r, 7);
  if (pct(d.precipitation_probability_max[di]) >= RAIN_POSSIBLE || upcoming.some((x) => x.prob >= RAIN_POSSIBLE)) out.push("☂️ " + t(lang, "tip_umbrella"));
  if (upcoming.some((x) => x.code != null && STORM_CODES.has(x.code))) out.push("⚡ " + t(lang, "tip_storm"));
  const uv = d.uv_index_max[di] ?? 0;
  if (uv >= 8) out.push("🧴 " + t(lang, "tip_uv_vhigh"));
  else if (uv >= 6) out.push("🧴 " + t(lang, "tip_uv_high"));
  const feels = c.apparent_temperature;
  if (feels != null && feels >= 38) out.push("🥵 " + t(lang, "tip_heat_danger"));
  else if (feels != null && feels >= 34) out.push("💧 " + t(lang, "tip_heat_hot"));
  else if (feels != null && feels <= 10) out.push("🧥 " + t(lang, "tip_cold"));
  if ((c.wind_gusts_10m ?? 0) >= 50) out.push("💨 " + t(lang, "tip_gusts"));
  if (r.aq) {
    if (r.aq.aqi > 150) out.push("😷 " + t(lang, "tip_aqi_bad"));
    else if (r.aq.aqi > 100) out.push("😷 " + t(lang, "tip_aqi_sens"));
  }
  return out.length ? out : ["😎 " + t(lang, "tip_comfy")];
}

/** "Rain likely" / "Showers possible" / "Rain unlikely" for a whole day (shared by the chat and the mini app). */
export function dayRainText(prob: number, lang: Lang): string {
  return t(lang, `rain_day_${rainChance(prob)}`);
}

/** Tips for a whole future day (index into wx.daily), from its daily values. */
export function dayTips(r: Report, di: number, lang: Lang): string[] {
  const d = r.wx.daily;
  const out: string[] = [];
  if (pct(d.precipitation_probability_max[di]) >= RAIN_POSSIBLE) out.push("☂️ " + t(lang, "tip_umbrella"));
  const code = d.weather_code[di];
  if (code != null && STORM_CODES.has(code)) out.push("⚡ " + t(lang, "tip_storm"));
  const uv = d.uv_index_max[di] ?? 0;
  if (uv >= 8) out.push("🧴 " + t(lang, "tip_uv_vhigh"));
  else if (uv >= 6) out.push("🧴 " + t(lang, "tip_uv_high"));
  const feels = d.apparent_temperature_max?.[di] ?? d.temperature_2m_max[di];
  if (feels != null && feels >= 38) out.push("🥵 " + t(lang, "tip_heat_danger"));
  else if (feels != null && feels >= 34) out.push("💧 " + t(lang, "tip_heat_hot"));
  const low = d.temperature_2m_min[di];
  if (low != null && low <= 10) out.push("🧥 " + t(lang, "tip_cold"));
  const peak = aqiPeakOn(r, d.time[di]);
  if (peak && peak.aqi > 150) out.push("😷 " + t(lang, "tip_aqi_bad"));
  else if (peak && peak.aqi > 100) out.push("😷 " + t(lang, "tip_aqi_sens"));
  return out.length ? out : ["😎 " + t(lang, "tip_comfy")];
}

function forecastLines(r: Report, p: Prefs): string[] {
  const d = r.wx.daily;
  const di = dailyIndex(r);
  const lines: string[] = [];
  for (let i = di + 1; i < Math.min(di + 4, d.time.length); i++) {
    const [, emoji] = wmo(d.weather_code[i], true, p.lang);
    lines.push(
      `<b>${i18n.weekday(d.time[i], p.lang, true)}</b> ${emoji} ${deg(d.temperature_2m_min[i], p)}–${deg(d.temperature_2m_max[i], p)}` +
        ` · 💧${pct(d.precipitation_probability_max[i])}%`,
    );
  }
  return lines;
}

/** "3° warmer than yesterday", or null when the difference is too small to mention or yesterday is unknown. */
export function trendInfo(r: Report, p: Prefs): { warmer: boolean; text: string } | null {
  const delta = trend(r);
  if (delta == null || Math.abs(delta) < 2) return null;
  return { warmer: delta > 0, text: t(p.lang, delta > 0 ? "trend_warmer" : "trend_cooler", { d: deltaDisplay(delta, p) }) };
}

function trendLine(r: Report, p: Prefs): string | null {
  const info = trendInfo(r, p);
  return info ? (info.warmer ? "📈 " : "📉 ") + info.text : null;
}

/** `escape` is for the station name: Telegram HTML needs it escaped, the mini app's JSON does not. */
export function sourceText(r: Report, p: Prefs, escape: (s: string) => string = esc): string {
  let src = t(p.lang, r.source === "met-no" ? "src_weather_backup" : "src_weather");
  const aq = r.aq;
  if (aq) {
    src +=
      " · " +
      (aq.station
        ? t(p.lang, "src_air_station", { name: escape(aq.station), km: (aq.km ?? 0).toFixed(0) })
        : t(p.lang, "src_air_model"));
  }
  return src;
}

function footer(r: Report, p: Prefs): string {
  return `<i>🕒 ${t(p.lang, "observed", { t: i18n.clock(r.wx.current.time, p.lang, p.clock) })}\n${sourceText(r, p)}</i>`;
}

// ------------------------------------------------------------------ views
/** `warnings` = official warnings that apply to this user's state (already filtered); shown at the top. */
export function weatherMessage(r: Report, p: Prefs, ribbon?: string, warnings: Warning[] = []): string {
  return p.compact ? compactMessage(r, p, ribbon, warnings) : fullMessage(r, p, ribbon, warnings);
}

/** A quote block (Telegram draws a coloured bar beside it); `folded` ones start collapsed with a tap to expand. */
const quoteBlock = (lines: string[], folded = false) => `<blockquote${folded ? " expandable" : ""}>${lines.join("\n")}</blockquote>`;

const greetingLine = (r: Report, p: Prefs) => {
  const g = greeting(r.wx.current.time, p.lang, p.name, esc);
  return `${g.emoji} <b>${g.text}</b>`;
};

/** One line under a daily report: when, and where the weather came from (the backup source is always named). */
function shortFooter(r: Report, p: Prefs): string {
  const src = t(p.lang, r.source === "met-no" ? "src_weather_backup" : "src_weather");
  return `<i>🕒 ${t(p.lang, "observed", { t: i18n.clock(r.wx.current.time, p.lang, p.clock) })} · ${src}</i>`;
}

/**
 * Today's report, kept short: greeting, any official warning, a one-line verdict, the temperature, and the three
 * things people act on (rain, air, best time). Everything else is folded away under "More details".
 * (Telegram does not allow a quote inside a quote, so each block stands on its own.)
 */
function fullMessage(r: Report, p: Prefs, ribbon: string | undefined, warnings: Warning[]): string {
  const lang = p.lang;
  const hidden = p.hidden;
  const c = r.wx.current;
  const d = r.wx.daily;
  const di = dailyIndex(r);
  const [desc, emoji] = wmo(c.weather_code, (c.is_day ?? 1) === 1, lang);

  const head: string[] = [];
  if (ribbon) head.push(ribbon, "");
  head.push(greetingLine(r, p), `📍 <b>${esc(placeLabel(r.place))}</b> · <i>${i18n.dateShort(c.time, lang)}</i>`);
  const blocks: string[] = [head.join("\n")];

  const wblock = warningBlock(warnings, p, c.time);
  if (wblock) blocks.push(quoteBlock([wblock]));

  blocks.push(`<b>${todayHeadline(r, lang, warnings.length > 0, (iso) => hr(iso, p))}</b>`);
  blocks.push(`${emoji} <b>${deg(c.temperature_2m, p)}${unitLetter(p)}</b>  ${desc} · ${t(lang, "feels")} ${deg(c.apparent_temperature, p)}`);

  const key: string[] = [];
  if (!hidden.has("rain")) key.push(rainOutlook(r, p));
  if (!hidden.has("air")) {
    if (!r.aq) key.push(`🫁 ${t(lang, "air_title")}: ${t(lang, "air_unavail")}`);
    else {
      const [dot, label] = aqiBand(r.aq.aqi, lang);
      key.push(`${dot} <b>AQI ${r.aq.aqi}</b> · ${label}`);
    }
  }
  if (!hidden.has("best")) key.push(`🏃 <b>${t(lang, "sec_best")}</b> · ${bestLines(r, p).join(" · ")}`);
  if (key.length) blocks.push(quoteBlock(key));

  const more: string[] = [`▲ ${deg(d.temperature_2m_max[di], p)} ▼ ${deg(d.temperature_2m_min[di], p)}`];
  const tr = trendLine(r, p);
  if (tr) more.push(tr);
  const uv = d.uv_index_max[di];
  if (!hidden.has("sun") && uv != null) more.push(`🕶 ${t(lang, "uv")} <b>${uv.toFixed(0)}</b> ${uvLabel(uv, lang)}`);
  if (!hidden.has("forecast")) more.push(`📅 <b>${t(lang, "forecast_title")}</b>`, ...forecastLines(r, p));
  if (!hidden.has("details")) {
    const dir = c.wind_direction_10m != null ? i18n.compassDir(c.wind_direction_10m, lang) : "";
    more.push(
      `💧 ${t(lang, "humidity")} <b>${Math.round(c.relative_humidity_2m)}%</b>`,
      `💨 ${t(lang, "wind")} <b>${speed(c.wind_speed_10m, p)} ${dir}</b>`,
      `☁️ ${t(lang, "cloud")} <b>${Math.round(c.cloud_cover)}%</b> · 🧭 <b>${Math.round(c.pressure_msl)} hPa</b>`,
    );
  }
  if (!hidden.has("sun")) more.push(`🌅 ${i18n.clock(d.sunrise[di], lang, p.clock)} · 🌇 ${i18n.clock(d.sunset[di], lang, p.clock)}`);
  if (!hidden.has("air")) {
    const o = airOutlookInfo(r, p);
    if (o) more.push(`${o.kind === "rising" ? "📈" : o.kind === "falling" ? "📉" : "➡️"} ${o.text}`);
    if (r.aq) {
      const extras: string[] = [];
      if (r.aq.pm25 != null) extras.push(`PM2.5 ${r.aq.pm25.toFixed(0)} µg/m³`);
      if (r.aq.pm10 != null) extras.push(`PM10 ${r.aq.pm10.toFixed(0)} µg/m³`);
      if (r.aq.dominant) extras.push(t(lang, "pollutant", { p: esc(r.aq.dominant) }));
      if (extras.length) more.push(extras.join(" · "));
      more.push(
        r.aq.station ? t(lang, "src_air_station", { name: esc(r.aq.station), km: (r.aq.km ?? 0).toFixed(0) }) : t(lang, "src_air_model"),
      );
    }
  }
  if (!hidden.has("tips")) more.push(`💡 <b>${t(lang, "tips_title")}</b>`, ...tips(r, lang).map((x) => `• ${x}`));
  if (!hidden.has("best")) more.push(`<i>🏃 ${t(lang, "best_hint")}</i>`);
  blocks.push(quoteBlock([`<b>${t(lang, "more_details")}</b>`, ...more], true));

  return blocks.join("\n\n") + "\n\n" + shortFooter(r, p);
}

/** The short version: a handful of lines that fit on one phone screen. Still honours hidden sections. */
function compactMessage(r: Report, p: Prefs, ribbon: string | undefined, warnings: Warning[], greet = true): string {
  const lang = p.lang;
  const hidden = p.hidden;
  const c = r.wx.current;
  const d = r.wx.daily;
  const di = dailyIndex(r);
  const [desc, emoji] = wmo(c.weather_code, (c.is_day ?? 1) === 1, lang);

  const lines: string[] = [];
  if (ribbon) lines.push(ribbon, "");
  if (greet) lines.push(greetingLine(r, p));
  lines.push(
    `📍 <b>${esc(placeLabel(r.place))}</b> · <i>${i18n.dateLong(c.time, lang)}</i>`,
    `${emoji} <b>${deg(c.temperature_2m, p)}${unitLetter(p)}</b> · ${desc}`,
    `${t(lang, "feels")} ${deg(c.apparent_temperature, p)} · ▲ ${deg(d.temperature_2m_max[di], p)} ▼ ${deg(d.temperature_2m_min[di], p)}`,
  );
  if (warnings.length) {
    const first = `⚠️ <b>${esc(wTitle(warnings[0], lang))}</b> (${t(lang, "warn_until", { t: wLabel(warnings[0].to!, p, c.time) })})`;
    lines.push(first + (warnings.length > 1 ? ` +${warnings.length - 1}` : ""));
  }
  const parts: string[] = [];
  if (!hidden.has("details")) {
    const dir = c.wind_direction_10m != null ? i18n.compassDir(c.wind_direction_10m, lang) : "";
    parts.push(`💧 ${Math.round(c.relative_humidity_2m)}%`, `💨 ${speed(c.wind_speed_10m, p)} ${dir}`.trim());
  }
  if (!hidden.has("air") && r.aq) {
    const [e] = aqiBand(r.aq.aqi, lang);
    parts.push(`${e} AQI ${r.aq.aqi}`);
  }
  if (parts.length) lines.push(parts.join(" · "));
  if (!hidden.has("rain")) lines.push(rainOutlook(r, p));
  if (!hidden.has("tips")) lines.push(tips(r, lang).slice(0, 2).join(" · "));
  lines.push(`<i>🕒 ${i18n.clock(c.time, lang, p.clock)}${r.source === "met-no" ? " · MET Norway" : ""}</i>`);
  return lines.join("\n");
}

export function hourlyMessage(r: Report, p: Prefs): string {
  const lang = p.lang;
  const out = [`⏱ <b>${t(lang, "hourly_title")}</b> · ${esc(placeLabel(r.place))}`, ""];
  for (const row of nextHours(r, 12)) {
    const hour = Number(row.time.slice(11, 13));
    const [, emoji] = wmo(row.code, hour >= 6 && hour < 19, lang);
    const filled = Math.round(row.prob / 20);
    const bar = "▰".repeat(filled) + "▱".repeat(5 - filled);
    out.push(`<code>${hr(row.time, p).padStart(5)}</code> ${emoji} <b>${deg(row.temp, p)}</b>  ${bar} ${row.prob}%`);
  }
  out.push("", `<i>${t(lang, "bars_note")}</i>`, "", footer(r, p));
  return out.join("\n");
}

/** Tomorrow (also the evening report): greeting, verdict, the day's range, key facts, parts of the day, the rest folded. */
export function tomorrowMessage(r: Report, p: Prefs): string {
  const lang = p.lang;
  const hidden = p.hidden;
  const d = r.wx.daily;
  const di = dailyIndex(r) + 1;
  if (di >= d.time.length) return t(lang, "err_wx");
  const date = d.time[di];
  const [desc, emoji] = wmo(d.weather_code[di], true, lang);

  const blocks: string[] = [
    [greetingLine(r, p), `🌅 <b>${t(lang, "tomorrow")}</b> · <i>${i18n.dateShort(date, lang)}</i>`, `📍 ${esc(placeLabel(r.place))}`].join("\n"),
    `<b>${tomorrowHeadline(r, di, lang)}</b>`,
    `${emoji} <b>${deg(d.temperature_2m_min[di], p)}–${deg(d.temperature_2m_max[di], p)}${unitLetter(p)}</b>  ${desc}`,
  ];

  const key: string[] = [];
  if (!hidden.has("rain")) {
    const mm = d.precipitation_sum?.[di];
    key.push(
      `💧 ${dayRainText(pct(d.precipitation_probability_max[di]), lang)}` +
        (mm != null && mm >= 1 ? t(lang, "rain_total", { mm: mm.toFixed(0) }) : ""),
    );
  }
  if (!hidden.has("air")) {
    const peak = aqiPeakOn(r, date);
    if (peak) {
      const [e, label] = aqiBand(peak.aqi, lang);
      key.push(`${e} <b>AQI</b> ${t(lang, "aqi_tomorrow", { aqi: peak.aqi, h: hr(peak.time, p) })} · ${label}`);
    }
  }
  if (!hidden.has("best")) {
    const b = bestOutside(r).tomorrow;
    key.push(`🏃 <b>${t(lang, "sec_best")}</b> · ${b ? t(lang, "best_tomorrow", { r: rangeOf(b, p) }) : t(lang, "best_none_tomorrow")}`);
  }
  if (key.length) blocks.push(quoteBlock(key));

  const more: string[] = [];
  const uv = d.uv_index_max[di];
  if (!hidden.has("sun") && uv != null) more.push(`🕶 ${t(lang, "uv")} <b>${uv.toFixed(0)}</b> ${uvLabel(uv, lang)}`);
  if (!hidden.has("forecast")) {
    for (const x of dayPeriods(r, date)) {
      const [, e] = wmo(x.code, x.key !== "evening", lang); // evening gets the night icon (moon) when clear
      more.push(`<b>${t(lang, `p_${x.key}`)}</b> ${e} ${Number.isNaN(x.temp) ? "–" : deg(x.temp, p)} · 💧${x.prob}%`);
    }
  }
  if (!hidden.has("details")) {
    const w = d.wind_speed_10m_max?.[di];
    if (w != null) more.push(`💨 ${t(lang, "wind_up_to", { w: speed(w, p) })}`);
  }
  if (!hidden.has("sun")) more.push(`🌅 ${i18n.clock(d.sunrise[di], lang, p.clock)} · 🌇 ${i18n.clock(d.sunset[di], lang, p.clock)}`);
  if (!hidden.has("tips")) more.push(`💡 <b>${t(lang, "tips_title")}</b>`, ...dayTips(r, di, lang).map((x) => `• ${x}`));
  if (!hidden.has("best")) more.push(`<i>🏃 ${t(lang, "best_hint")}</i>`);
  if (!hidden.has("air") && r.aq) {
    more.push(r.aq.station ? t(lang, "src_air_station", { name: esc(r.aq.station), km: (r.aq.km ?? 0).toFixed(0) }) : t(lang, "src_air_model"));
  }
  if (more.length) blocks.push(quoteBlock([`<b>${t(lang, "more_details")}</b>`, ...more], true));

  return blocks.join("\n\n") + "\n\n" + shortFooter(r, p);
}

/** Seven days starting today. Weekends are marked. */
export function weekMessage(r: Report, p: Prefs): string {
  const lang = p.lang;
  const d = r.wx.daily;
  const di = dailyIndex(r);
  const lines = [`🗓 <b>${t(lang, "week_title")}</b> · ${esc(placeLabel(r.place))}`, ""];
  let rainiest = { i: -1, prob: -1 };
  for (let i = di; i < Math.min(di + 7, d.time.length); i++) {
    const date = d.time[i];
    const label = i === di ? t(lang, "today") : i18n.weekday(date, lang, true);
    const [, emoji] = wmo(d.weather_code[i], true, lang);
    const prob = pct(d.precipitation_probability_max[i]);
    const mm = d.precipitation_sum?.[i];
    if (prob > rainiest.prob) rainiest = { i, prob };
    lines.push(
      `<b>${label}</b>${i18n.isWeekend(date) ? " 🎉" : ""} ${emoji} ${deg(d.temperature_2m_min[i], p)}–${deg(d.temperature_2m_max[i], p)}` +
        ` · 💧${prob}%${mm != null && mm >= 1 ? ` · ${mm.toFixed(0)} mm` : ""}`,
    );
  }
  if (rainiest.i >= 0 && rainiest.prob >= 50) {
    lines.push("", `🌂 ${t(lang, "week_rainiest", { d: i18n.weekday(d.time[rainiest.i], lang), p: rainiest.prob })}`);
  }
  lines.push("", footer(r, p));
  return lines.join("\n");
}

// ----------------------------------------------------------------- alerts & inline
export function rainAlertMessage(r: Report, p: Prefs, a: { time: string; prob: number }): string {
  return t(p.lang, "alert_rain", { place: esc(placeLabel(r.place)), h: hr(a.time, p) });
}

export function aqiAlertMessage(r: Report, p: Prefs): string {
  const aq = r.aq!;
  const [, label] = aqiBand(aq.aqi, p.lang);
  const advice = "😷 " + t(p.lang, aq.aqi > 150 ? "tip_aqi_bad" : "tip_aqi_sens");
  return t(p.lang, "alert_aqi", { place: esc(placeLabel(r.place)), aqi: aq.aqi, label, advice });
}

/** A weather card for Telegram inline mode (always the compact layout). */
export function inlineCard(r: Report, p: Prefs): { title: string; description: string; text: string } {
  const c = r.wx.current;
  const [desc, emoji] = wmo(c.weather_code, (c.is_day ?? 1) === 1, p.lang);
  return {
    title: placeLabel(r.place),
    description: `${emoji} ${deg(c.temperature_2m, p)}${unitLetter(p)} · ${desc}${r.aq ? ` · AQI ${r.aq.aqi}` : ""}`,
    // no greeting: the card is shared with other people
    text: compactMessage(r, { ...p, compact: true }, undefined, [], false),
  };
}

export function welcomeMessage(lang: Lang, firstName: string, placeLabelText: string, dailyTime: string): string {
  const fallback = { en: "there", ms: "kawan", zh: "朋友" }[lang];
  return t(lang, "welcome", { name: firstName ? esc(firstName) : fallback, place: esc(placeLabelText), time: dailyTime });
}

// re-exported for tests / callers that need them
export { RAIN_CODES, STORM_CODES };

// ------------------------------------------------------------ official warnings
export const wTitle = (w: Warning, lang: Lang) => (lang === "ms" ? w.titleBm : w.titleEn);
export const wText = (w: Warning, lang: Lang) => (lang === "ms" ? w.textBm : w.textEn);
export const wInstruction = (w: Warning, lang: Lang) => (lang === "ms" ? w.instructionBm : w.instructionEn);

/** "10:00 AM", or "Thu 10:00 AM" when it isn't today. `nowLocal` is the local "YYYY-MM-DDTHH:MM". */
export function wLabel(iso: string, p: Prefs, nowLocal: string): string {
  const time = i18n.clock(iso, p.lang, p.clock);
  return iso.slice(0, 10) === nowLocal.slice(0, 10) ? time : `${i18n.weekday(iso, p.lang, true)} ${time}`;
}

/** The short block at the top of a report. Null when nothing applies. */
export function warningBlock(items: Warning[], p: Prefs, nowLocal: string): string | null {
  if (!items.length) return null;
  const lines = items.slice(0, 3).map((w) => `• <b>${esc(wTitle(w, p.lang))}</b> · ${t(p.lang, "warn_until", { t: wLabel(w.to!, p, nowLocal) })}`);
  if (items.length > 3) lines.push(`• +${items.length - 3}`);
  return [`⚠️ <b>${t(p.lang, "warn_block_title")}</b>`, ...lines, `<i>${t(p.lang, "warn_more")}</i>`].join("\n");
}

/** One warning in full, for a push message or the /warnings list. */
export function warningMessage(w: Warning, state: State, p: Prefs, nowLocal: string, header = true): string {
  const lang = p.lang;
  const lines: string[] = [];
  if (header) lines.push(`⚠️ <b>${t(lang, "warn_alert_title")}</b> · MetMalaysia`);
  lines.push(`<b>${esc(wTitle(w, lang))}</b>`, `🕒 ${t(lang, "warn_valid", { a: wLabel(w.from!, p, nowLocal), b: wLabel(w.to!, p, nowLocal) })}`);
  const seg = stateSegment(w, state, lang === "ms");
  if (seg) lines.push(`📍 ${esc(seg)}`);
  const body = clip(wText(w, lang), seg ? 380 : 560);
  if (body && body !== seg) lines.push("", esc(body));
  const ins = wInstruction(w, lang);
  if (ins) lines.push("", `<i>${esc(clip(ins, 240))}</i>`);
  lines.push("", `<i>${t(lang, "warn_source")}${lang === "zh" ? " " + t(lang, "warn_orig") : ""}</i>`);
  return lines.join("\n");
}

/** The /warnings answer. `elsewhere` = warnings active in other states (mentioned in a single line). */
export function warningsListMessage(items: Warning[], state: State, elsewhere: number, p: Prefs, nowLocal: string): string {
  const lang = p.lang;
  const stateLabel = esc(state);
  const parts: string[] = [];
  if (!items.length) parts.push(t(lang, "warn_none", { s: stateLabel }));
  else {
    items.slice(0, 3).forEach((w, i) => parts.push(warningMessage(w, state, p, nowLocal, i === 0)));
    if (items.length > 3) parts.push(`+${items.length - 3}`);
  }
  if (elsewhere > 0) parts.push(`<i>${t(lang, "warn_elsewhere", { n: elsewhere })}</i>`);
  return parts.join(`\n${DIVIDER}\n`);
}
