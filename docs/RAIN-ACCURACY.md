# Rain forecast accuracy and the levels the bot uses

Measured 8 Dec 2026. Re-run with `python scripts/verify-rain.py` and `python scripts/verify-rain-models.py`.

## What the bot says

| Forecast rain probability | Level | Bot says | Alerts |
|---|---|---|---|
| 90% or more | likely | "Rain likely around 5 PM" | A rain alert can be sent |
| 50–89% | possible | "Showers possible around 5 PM: keep an umbrella" | No alert |
| under 50% | unlikely | "Rain unlikely in the next 6 hours" | No alert |

The constants are `RAIN_LIKELY` and `RAIN_POSSIBLE` in `src/insights.ts`. Sentences use words, not percentages. The
lists (hourly, next days, dashboard) still show the forecast's own percentage, which reads high.

## Method

* **Observed:** METAR reports from four airports (WMSA Subang, WMKK KLIA, WMKP Penang, WMKJ Johor Bahru), from the
  Iowa Environmental Mesonet archive. A 3-hour daytime block (06–21) counts as "rained" if any report mentions rain
  or drizzle at the station.
* **Forecast:** Open-Meteo, 8 Sep to 6 Dec 2026, 1,800 blocks. It rained in 24% of them.
* The probability test uses Open-Meteo's historical-forecast archive (short range). The model comparison uses the
  runs made the day before.

## Results

| Forecast probability (highest in the block) | It rained |
|---|---|
| 0–20% | 1% |
| 20–40% | 5% |
| 40–60% | 11% |
| 60–80% | 25% |
| 80–100% | 42% |

| Rule for saying "rain" | Rain caught | Rain calls that were right | Says rain this often |
|---|---|---|---|
| 60% or more (old rule) | 89% | 37% | 59% of the time |
| 90% or more (new "likely") | 61% | 50% | 30% of the time |
| 50% or more (new "likely" or "possible") | 94% | 34% | 67% of the time |

Eight single models scored about the same (skill 0.26–0.31 for day-ahead rainfall). Requiring 4 of 7 models to agree
scored best (0.36 against 0.31 for the current source). That was **not** adopted: it costs extra requests for a
modest gain.

## Limits

* An airport is one point. A shower a few kilometres away counts as "no rain", so the forecasts are probably somewhat
  better than shown.
* Reports are half-hourly; a brief shower between two reports can be missed.
* Three months, four places, mostly before the monsoon's peak. Repeat the check in a few months.
* The MET Norway backup has no probability; the bot estimates one from the rainfall amount, which this test did not
  cover.
* MetMalaysia's own forecast was not tested (no archive).
* Thunderstorm headlines come from the weather code, not the probability, and were not tested here.
