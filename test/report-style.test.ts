/** The report's layout: greeting, headline rules, valid Telegram HTML, and the three-row buttons. */
import { describe, expect, it } from "vitest";
import { SECTIONS, inlineCard, tomorrowMessage, weatherMessage } from "../src/format";
import { TODAY_LINES, TOMORROW_LINES, greeting, todayHeadline, todayMood, tomorrowMood } from "../src/headlines";
import { reportKeyboard, settingsView, VIEWS } from "../src/keyboards";
import type { Lang, Report } from "../src/types";
import { prefsOf } from "../src/units";
import { escapeHtml } from "../src/util";
import type { Warning } from "../src/warnings";
import { MODEL_AQ, P, STATION_AQ, makeReport, makeUser } from "./fixtures";

const LANGS: Lang[] = ["en", "ms", "zh"];
const calm = () => makeReport(MODEL_AQ, { prob: 5, uv: 3, feels: 29 });
const withAqi = (aqi: number, o = {}) => makeReport({ ...MODEL_AQ, aqi }, { prob: 5, uv: 3, feels: 29, ...o });
const WARNING: Warning = {
  id: "w", issued: "2026-11-03T06:00", from: "2026-11-03T06:00", to: "2026-11-03T12:00", kind: "land",
  titleEn: "Thunderstorms <Warning> & more", titleBm: "Amaran Ribut Petir", textEn: "x", textBm: "x", instructionEn: "", instructionBm: "",
};

/**
 * What Telegram would reject: an unknown tag, tags closed in the wrong order, a quote inside a quote, or a stray
 * "<" / "&". The real Telegram is not available to the tests, so this is the guard.
 */
function telegramHtmlProblems(html: string): string[] {
  const problems: string[] = [];
  const stack: string[] = [];
  const tags = html.match(/<[^>]*>/g) ?? [];
  for (const tag of tags) {
    const m = /^<(\/)?(b|i|u|s|code|blockquote)( expandable)?>$/.exec(tag);
    if (!m) {
      problems.push(`unknown tag ${tag}`);
      continue;
    }
    const [, closing, name] = m;
    if (!closing) {
      if (name === "blockquote" && stack.includes("blockquote")) problems.push("quote inside a quote");
      stack.push(name);
    } else if (stack.pop() !== name) problems.push(`wrong closing order at ${tag}`);
  }
  if (stack.length) problems.push(`left open: ${stack.join(",")}`);
  const outside = html.replace(/<[^>]*>/g, "");
  if (outside.includes("<") || outside.includes(">")) problems.push("raw angle bracket");
  if (/&(?!amp;|lt;|gt;|quot;)/.test(outside)) problems.push("raw ampersand");
  return problems;
}

describe("greeting", () => {
  const at = (hour: string, lang: Lang = "en", name = "Vincent") => greeting(`2026-11-03T${hour}:00`, lang, name, escapeHtml);

  it("follows the clock of the place", () => {
    expect(at("04")).toEqual({ emoji: "☀️", text: "Good morning, Vincent!" });
    expect(at("11").text).toBe("Good morning, Vincent!");
    expect(at("12").text).toBe("Good afternoon, Vincent!");
    expect(at("18").text).toBe("Good evening, Vincent!");
    expect(at("02").text).toBe("Good evening, Vincent!"); // the small hours are still "evening", not "morning"
    expect(at("08", "zh").text).toBe("早安，Vincent！");
    expect(at("19", "ms").text).toBe("Selamat petang, Vincent!");
  });

  it("works without a name, and never lets a name break the message", () => {
    expect(at("08", "en", "").text).toBe("Good morning!");
    expect(at("08", "en", "   ").text).toBe("Good morning!");
    expect(at("08", "en", "<b>Bob</b> & $& {h}").text).toBe("Good morning, &lt;b&gt;Bob&lt;/b&gt; &amp; $&amp; {h}!");
    const long = at("08", "en", "😀".repeat(60)).text;
    expect([...long].filter((ch) => ch === "😀")).toHaveLength(32); // shortened by characters, no half emoji
  });
});

describe("headline: what matters most", () => {
  const mood = (r: Report, warned = false) => todayMood(r, warned).mood;

  it("picks the most serious thing first", () => {
    expect(mood(calm())).toBe("nice");
    expect(mood(makeReport(MODEL_AQ, { code: 95, precip: 3, prob: 90 }))).toBe("storm");
    expect(mood(makeReport(MODEL_AQ, { code: 63, precip: 1.2, prob: 90 }))).toBe("raining");
    expect(mood(makeReport(MODEL_AQ, { rainAt: 3 }))).toBe("rain");
    expect(mood(withAqi(170))).toBe("airBad");
    expect(mood(makeReport(MODEL_AQ, { prob: 5, feels: 39 }))).toBe("heat");
    expect(mood(withAqi(120))).toBe("airSensitive");
    expect(mood(makeReport(MODEL_AQ, { prob: 5, uv: 9, feels: 29 }))).toBe("uv");
    expect(mood(makeReport(MODEL_AQ, { prob: 5, uv: 3, feels: 35 }))).toBe("hot");
    expect(mood(makeReport(MODEL_AQ, { prob: 60, uv: 3, feels: 29 }))).toBe("chance");
    expect(mood(makeReport(MODEL_AQ, { prob: 49, uv: 3, feels: 29 }))).toBe("nice"); // under 50%: no rain talk
    expect(mood(makeReport(MODEL_AQ, { prob: 60, uv: 9, feels: 35 }))).toBe("chance"); // an umbrella outranks the everyday sun and heat lines
    // rain beats bad air; bad air beats heat
    expect(mood(makeReport({ ...MODEL_AQ, aqi: 200 }, { rainAt: 2, feels: 40 }))).toBe("rain");
    expect(mood(withAqi(200, { feels: 40 }))).toBe("airBad");
  });

  it("does not warn about the sun once the afternoon is over", () => {
    const late = makeReport(MODEL_AQ, { prob: 5, uv: 9, feels: 29 });
    late.wx.current.time = "2026-11-03T17:10";
    expect(mood(late)).toBe("nice");
  });

  it("never says 'enjoy your day' while an official warning is active", () => {
    expect(mood(calm(), true)).toBe("warned");
    expect(mood(makeReport(MODEL_AQ, { rainAt: 3 }), true)).toBe("rain"); // a real hazard keeps its own line
    expect(weatherMessage(calm(), P(), undefined, [WARNING])).toContain("Check the official warning above");
  });

  it("is not changed by hiding sections: a rainy day never reads as a comfortable one", () => {
    const rainy = makeReport(MODEL_AQ, { rainAt: 3 });
    const text = weatherMessage(rainy, P("en", { hidden: new Set(SECTIONS) }));
    expect(text).toMatch(/umbrella|Rain is likely|Rain is expected/i);
    expect(text).not.toMatch(/comfortable day|Nothing dramatic|pleasant outlook/);
  });

  it("names the time of the rain in the person's clock", () => {
    const r = makeReport(MODEL_AQ, { rainAt: 3 });
    expect(todayHeadline(r, "en", false, () => "11 AM")).toContain("11 AM");
    expect(weatherMessage(r, P("en", { clock: "24" }))).toContain("11:00");
  });

  it("keeps the same wording all day and changes it the next day", () => {
    const lines = ["2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"].map((date) => {
      const r = calm();
      r.wx.current.time = `${date}T08:15`;
      r.wx.daily.time = r.wx.daily.time.map((_, i) => new Date(Date.parse(`${date}T00:00Z`) + (i - 1) * 86_400_000).toISOString().slice(0, 10));
      return todayHeadline(r, "en", false, () => "");
    });
    expect(new Set(lines.slice(0, 3)).size).toBe(3);
    expect(lines[3]).toBe(lines[0]);
    expect(todayHeadline(calm(), "en", false, () => "")).toBe(todayHeadline(calm(), "en", false, () => ""));
  });

  it("every wording exists in all three languages and keeps its time placeholder", () => {
    const all = [...Object.entries(TODAY_LINES), ...Object.entries(TOMORROW_LINES)];
    for (const [name, rows] of all) {
      for (const row of rows) {
        expect(row.every((s) => s.trim().length > 4), name).toBe(true);
        expect(telegramHtmlProblems(row.join(" ")), name).toEqual([]);
        expect(new Set(row.map((s) => s.includes("{h}"))).size, `${name}: {h} in some languages only`).toBe(1);
      }
    }
  });

  it("tomorrow's verdict uses tomorrow's numbers", () => {
    expect(tomorrowMood(calm(), 2)).toBe("heat"); // the fixture's daily feels-like peak is 38
    const mild = calm();
    mild.wx.daily.apparent_temperature_max = mild.wx.daily.apparent_temperature_max!.map(() => 31);
    expect(tomorrowMood(mild, 2)).toBe("nice");
    expect(tomorrowMood(makeReport(MODEL_AQ, { code: 95 }), 2)).toBe("storm");
    expect(tomorrowMood(makeReport(MODEL_AQ, { prob: 95 }), 2)).toBe("rain");
  });
});

describe("report layout", () => {
  const cases: [string, Report, Warning[]][] = [
    ["calm", calm(), []],
    ["rain coming", makeReport(MODEL_AQ, { rainAt: 3 }), []],
    ["storm with a warning", makeReport(MODEL_AQ, { code: 95, precip: 3, prob: 90 }), [WARNING, { ...WARNING, id: "w2" }]],
    ["no air data", makeReport(null), []],
    ["station air", makeReport(STATION_AQ), []],
    ["hostile names", (() => {
      const r = makeReport({ ...STATION_AQ, station: "A <b>& B", dominant: "<i>" });
      r.place = { ...r.place, name: "<script> & Co" };
      return r;
    })(), [WARNING]],
  ];

  it("is valid Telegram HTML in every language, layout and situation", () => {
    for (const [name, report, warnings] of cases) {
      for (const lang of LANGS) {
        for (const hidden of [new Set<string>(), new Set<string>(SECTIONS), new Set(["air"]), new Set(["details", "tips"])]) {
          for (const compact of [false, true]) {
            const p = P(lang, { hidden, compact, name: "<Vin> & Co" });
            for (const text of [weatherMessage(report, p, undefined, warnings), tomorrowMessage(report, p)]) {
              expect(telegramHtmlProblems(text), `${name} ${lang} compact=${compact}`).toEqual([]);
              expect(text.length).toBeLessThan(4096);
              expect(text).not.toMatch(/undefined|NaN|\[object/);
              expect(text).not.toContain("\n\n\n");
            }
          }
        }
      }
    }
  });

  it("puts things in order: greeting, place, warning, verdict, temperature, key facts, days, folded extras", () => {
    const text = weatherMessage(makeReport(MODEL_AQ, { rainAt: 3 }), P("en", { name: "Vincent" }), undefined, [WARNING]);
    const order = ["Good morning, Vincent!", "Kuala Lumpur", "Official warnings", "Rain is", "28°C", "<blockquote>☔", "<blockquote expandable>", "More details", "Next days", "Humidity", "Observed"];
    const found = order.map((s) => text.search(s === "Rain is" ? /<b>[^<]*(umbrella|Rain is)[^<]*<\/b>/ : new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))));
    expect(found.every((i) => i >= 0), JSON.stringify(found)).toBe(true);
    expect([...found].sort((a, b) => a - b)).toEqual(found);
    expect(text).not.toContain("┈"); // the old divider lines are gone
    expect(text.match(/<blockquote/g)).toHaveLength(3); // warning, key facts, more details
  });

  it("is short at a glance: only the verdict, temperature and three facts are outside the folded part", () => {
    for (const lang of LANGS) {
      const text = weatherMessage(makeReport(MODEL_AQ, { rainAt: 3 }), P(lang, { name: "Vincent" }));
      const visible = text.replace(/<blockquote expandable>[\s\S]*?<\/blockquote>/, "").split("\n").filter((l) => l.trim());
      expect(visible.length, `${lang}: ${visible.join(" | ")}`).toBeLessThanOrEqual(9);
    }
  });

  it("with every section hidden, only the high / low and yesterday's comparison stay folded", () => {
    const bare = weatherMessage(calm(), P("en", { hidden: new Set(SECTIONS) }));
    expect(bare.match(/<blockquote/g)).toHaveLength(1);
    expect(bare).toMatch(/<blockquote expandable><b>More details<\/b>\n▲ 33° ▼ 25°\n📈 3° warmer than yesterday<\/blockquote>/);
  });

  it("a shared (inline) card never greets the sharer by name", () => {
    const card = inlineCard(calm(), prefsOf(makeUser({ firstName: "Vincent" })));
    expect(card.text).not.toContain("Vincent");
    expect(card.text).not.toContain("Good morning");
  });

  it("the person's own report greets them, in compact mode too", () => {
    const p = prefsOf(makeUser({ firstName: "Vincent" }));
    expect(weatherMessage(calm(), p)).toContain("Good morning, Vincent!");
    expect(weatherMessage(calm(), { ...p, compact: true })).toContain("Good morning, Vincent!");
    const evening = calm();
    evening.wx.current.time = "2026-11-03T18:05";
    expect(tomorrowMessage(evening, p)).toMatch(/^🌙 <b>Good evening, Vincent!<\/b>\n🌅 <b>Tomorrow<\/b>/);
  });
});

describe("sources are named once", () => {
  it("the weather source appears once and the air source once, in both daily reports", () => {
    for (const text of [weatherMessage(calm(), P()), tomorrowMessage(calm(), P())]) {
      expect(text.match(/Weather: Open-Meteo/g)).toHaveLength(1);
      expect(text.match(/Air: modelled estimate/g)).toHaveLength(1);
    }
  });
});

describe("buttons under a report", () => {
  const rows = (view: (typeof VIEWS)[number], appUrl?: string) => (reportKeyboard(makeUser(), view, appUrl) as any).inline_keyboard as any[][];

  it("three rows: dashboard (blue), the other three views, refresh / city / settings", () => {
    const k = rows("now", "https://x.dev/app/");
    expect(k.map((r) => r.length)).toEqual([1, 3, 3]);
    expect(k[0][0]).toEqual({ text: "📱 Open dashboard", web_app: { url: "https://x.dev/app/" }, style: "primary" });
    expect(k[1].map((b) => b.callback_data)).toEqual(["v:hourly", "v:tomorrow", "v:week"]);
    expect(k[2].map((b) => b.callback_data)).toEqual(["r:now", "chg", "set"]);
    expect(rows("now").map((r) => r.length)).toEqual([3, 3]); // no dashboard address: two rows
  });

  it("'Today' appears only when you are on another view, and refresh stays on that view", () => {
    for (const view of VIEWS) {
      const k = rows(view);
      expect(k[0].map((b) => b.callback_data).sort()).toEqual(VIEWS.filter((v) => v !== view).map((v) => `v:${v}`).sort());
      expect(k[1][0].callback_data).toBe(`r:${view}`);
    }
  });

  it("the morning report switch moved into Settings → Alerts & reports", () => {
    const find = (dailyOn: boolean) => (settingsView(makeUser({ dailyOn }), "alerts").markup as any).inline_keyboard.flat().find((b: any) => b.callback_data === "al:daily");
    expect(find(true).text).toContain("08:30");
    expect(find(false).text).toContain("OFF");
    expect(rows("now").flat().some((b) => String(b.callback_data).startsWith("daily:"))).toBe(false);
  });
});
