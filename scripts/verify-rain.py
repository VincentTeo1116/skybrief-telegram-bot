"""Check the bot's rain levels against airport weather observations (public data only).

    python scripts/verify-rain.py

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



def probability(lat, lon):
    url = ("https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&hourly=precipitation_probability,precipitation"
           "&timezone=Asia%%2FKuala_Lumpur&start_date=%s&end_date=%s") % (lat, lon, START, END)
    h = json.loads(get(url))["hourly"]
    prob, mm = {}, {}
    for t, p, v in zip(h["time"], h["precipitation_probability"], h["precipitation"]):
        if p is None or v is None:
            continue
        hour = int(t[11:13])
        for a, b in BLOCKS:
            if a < hour <= b:
                k = (t[:10], a)
                prob[k] = max(prob.get(k, 0), p)
                mm[k] = max(mm.get(k, 0.0), v)
    return prob, mm


obs = {s: observed(s) for s in STATIONS}
fc = {s: probability(*STATIONS[s]) for s in STATIONS}
cases = [(s, k) for s in STATIONS for k in obs[s] if k in fc[s][0]]
wet = sum(obs[s][k] for s, k in cases)
print("blocks %d | rained %.0f%%" % (len(cases), 100 * wet / len(cases)))
for lim in (30, 40, 50, 60, 70, 80, 90):
    hit = miss = false = 0
    for s, k in cases:
        p, o = fc[s][0][k] >= lim, obs[s][k]
        hit += p and o
        miss += (not p) and o
        false += p and not o
    print("say rain at %2d%%: caught %3.0f%% | calls correct %3.0f%% | says rain %3.0f%% of time | skill %.2f" % (lim, 100 * hit / max(1, hit + miss), 100 * hit / max(1, hit + false), 100 * (hit + false) / len(cases), hit / max(1, hit + miss + false)))
print("-- when the forecast says X%, how often did it really rain?")
for lo, hi in ((0, 20), (20, 40), (40, 60), (60, 80), (80, 101)):
    sel = [obs[s][k] for s, k in cases if lo <= fc[s][0][k] < hi]
    print("forecast %2d-%2d%%: rained %3.0f%% of %4d blocks" % (lo, min(hi, 100), 100 * sum(sel) / max(1, len(sel)), len(sel)))
