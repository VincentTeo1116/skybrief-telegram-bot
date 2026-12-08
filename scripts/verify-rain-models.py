"""Compare several forecast models, and model agreement, against airport weather observations (public data only).

    python scripts/verify-rain-models.py

Change END below to the latest date. Results and limits: docs/RAIN-ACCURACY.md
"""
import csv, datetime as dt, io, json, time, urllib.request

STATIONS = {  # airport weather stations (ICAO): lat, lon
    "WMSA": (3.1306, 101.5493),  # Subang (Klang Valley)
    "WMKK": (2.7456, 101.7099),  # KLIA
    "WMKP": (5.2971, 100.2770),  # Penang
    "WMKJ": (1.6413, 103.6696),  # Johor Bahru
}
MODELS = ["best_match", "ecmwf_ifs025", "gfs_seamless", "icon_seamless", "ukmo_seamless", "meteofrance_seamless", "gem_seamless", "jma_seamless"]
END = dt.date(2026, 12, 6)
START = END - dt.timedelta(days=89)
BLOCKS = [(6, 9), (9, 12), (12, 15), (15, 18), (18, 21)]  # local hours people are out


def get(url):
    for attempt in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "forecast-verification"}), timeout=90) as r:
                return r.read().decode("utf8", "replace")
        except Exception as e:  # noqa
            err = e
            time.sleep(4 * (attempt + 1))
    raise err


def month_rows(station):
    a = START
    while a <= END:
        b = min(a + dt.timedelta(days=14), END)
        c = b + dt.timedelta(days=1)
        url = ("https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=%s&data=wxcodes&tz=Asia%%2FKuala_Lumpur&format=onlycomma&latlon=no&missing=M"
               "&year1=%d&month1=%d&day1=%d&year2=%d&month2=%d&day2=%d") % (station, a.year, a.month, a.day, c.year, c.month, c.day)
        yield from csv.DictReader(io.StringIO(get(url)))
        a = c
        time.sleep(1.5)


def observed(station):
    """{(date, block): True/False} for blocks with at least three reports."""
    seen, wet = {}, {}
    for row in month_rows(station):
        t = dt.datetime.strptime(row["valid"], "%Y-%m-%d %H:%M")
        for a, b in BLOCKS:
            if a <= t.hour < b:
                key = (t.date().isoformat(), a)
                seen[key] = seen.get(key, 0) + 1
                codes = (row.get("wxcodes") or "").split()
                raining = any(("RA" in c or "DZ" in c) and not c.startswith("VC") for c in codes)
                wet[key] = wet.get(key, False) or raining
    return {k: wet[k] for k, n in seen.items() if n >= 3}


def forecast(lat, lon, model):
    """{(date, block): max hourly mm} from the run made the day before. None when the model gives nothing."""
    url = ("https://previous-runs-api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&hourly=precipitation_previous_day1"
           "&models=%s&timezone=Asia%%2FKuala_Lumpur&start_date=%s&end_date=%s") % (lat, lon, model, START, END)
    h = json.loads(get(url))["hourly"]
    values = h.get("precipitation_previous_day1") or next(v for k, v in h.items() if k != "time")
    out = {}
    for t, v in zip(h["time"], values):
        if v is None:
            continue
        hour = int(t[11:13])
        for a, b in BLOCKS:
            if a < hour <= b:  # precipitation is the total for the hour ENDING at t
                key = (t[:10], a)
                out[key] = max(out.get(key, 0.0), v)
    return out


obs = {s: observed(s) for s in STATIONS}
fc = {}
for m in MODELS:
    try:
        fc[m] = {s: forecast(*STATIONS[s], m) for s in STATIONS}
        time.sleep(1)
    except Exception as e:  # noqa
        print("skipped", m, str(e)[:80])

cases = [(s, k) for s in STATIONS for k in obs[s] if all(k in fc[m][s] for m in fc)]
wet_n = sum(obs[s][k] for s, k in cases)
print("period %s to %s | 3-hour daytime blocks compared: %d | it actually rained in %d (%.0f%%)" % (START, END, len(cases), wet_n, 100 * wet_n / len(cases)))


def score(predict, name):
    hit = miss = false = quiet = 0
    for s, k in cases:
        p, o = predict(s, k), obs[s][k]
        if p and o: hit += 1
        elif o: miss += 1
        elif p: false += 1
        else: quiet += 1
    caught = hit / (hit + miss) if hit + miss else 0
    right = hit / (hit + false) if hit + false else 0
    csi = hit / (hit + miss + false) if hit + miss + false else 0
    print("%-34s caught %3.0f%% of rain | rain calls correct %3.0f%% | says rain %3.0f%% of time | skill %.2f" % (name, 100 * caught, 100 * right, 100 * (hit + false) / len(cases), csi))
    return csi


for mm in (0.2, 1.0):
    print("\n-- 'rain' means the model forecast at least %.1f mm in an hour" % mm)
    for m in fc:
        score(lambda s, k: fc[m][s][k] >= mm, m)
    solo = [m for m in fc if m != "best_match"]
    for need in (2, 3, 4, 5):
        score(lambda s, k: sum(fc[m][s][k] >= mm for m in solo) >= need, "at least %d of %d models agree" % (need, len(solo)))
