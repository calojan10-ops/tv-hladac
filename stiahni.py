#!/usr/bin/env python3
"""Stiahne TV program zo 4 zdrojov a uloží ho po dňoch do <priečinok>/data.

Použitie: python3 stiahni.py <priečinok>
V priečinku môžu byť dáta z minula: dni, ktoré už zdroj nedáva, sa z nich zachovajú.
"""
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Bratislava")
DNI = 14                      # koľko dní dozadu držíme
DOPREDU = 7                   # a koľko dopredu (viac Centrum.cz nedá)
UA = "Mozilla/5.0 (compatible; tv-hladac)"

# Vyššie číslo = lepší zdroj, ak majú na daný deň rovnako úplný program.
# Blesk na rozdiel od tv-program.sk uvádza pri seriáloch aj sériu.
# Centrum.cz je posledné: nezachytáva zmeny programu na poslednú chvíľu.
PRIORITA = {"blesk": 4, "tvsk": 3, "satelitnatv": 2, "centrum": 1}
VERZIA = 2                    # zvýš, keď treba všetky dni stiahnuť nanovo

# Rôzne mená tej istej stanice (po normalizácii) -> jedno meno.
ALIAS = {
    "doma": "tvdoma", "kanal1spark": "kanal1", "barrandov": "tvbarrandov",
    "seznamcz": "televizeseznam", "ngwild": "nationalgeographicwild",
    "filmbox": "filmboxplusone", "filmboxstars": "filmboxpluslovecrime",
    "historychannel": "history", "discoverychannel": "discovery",
    "cnnprimanews": "primacnn", "novagold": "novakrimi", "primaplus": "primask",
    "bbcworldnews": "bbcnews", "viasatexplore": "viasatexplorer",
}
# Mená, pod ktorými sa stanica zobrazí (inak meno zo zdroja).
MENA = {
    "tvdoma": "Doma", "tvbarrandov": "TV Barrandov", "jednotka": "Jednotka",
    "dvojka": "Dvojka", "jojplus": "JOJ Plus", "sport": "STVR Šport", "st24": "STVR 24",
    "televizeseznam": "Televize Seznam", "filmboxplusone": "FilmBox+ One",
    "filmboxpluslovecrime": "FilmBox+ Love&Crime", "filmboxplusemotion": "FilmBox+ Emotion",
    "filmboxplusfestival": "FilmBox+ Festival", "nationalgeographicwild": "National Geographic Wild",
    "history": "History", "discovery": "Discovery", "primacnn": "CNN Prima News",
    "novakrimi": "Nova Krimi", "bbcnews": "BBC News", "primask": "Prima SK",
    "prima": "Prima (CZ)", "primacool": "Prima Cool (CZ)", "primalove": "Prima Love (CZ)",
    "primakrimi": "Prima Krimi (CZ)", "markizaklasik": "Markíza Klasik", "nova": "Nova (CZ)",
    "novainternational": "Nova International",
}
# Prima PLUS v Centre je premenovaná stanica s nejasným obsahom, erotika sa nesleduje.
VYNECHAJ = {("centrum", "primaplus"), ("centrum", "hustler"), ("centrum", "leo")}

TVSK = {   # stránka na tv-program.sk -> meno stanice
    "prima-sk": "Prima SK", "prima-cool-sk": "Prima Cool SK", "prima-love-sk": "Prima Love SK",
    "prima-krimi-sk": "Prima Krimi SK", "nova-international-hd": "Nova International",
    "dajto": "Dajto", "joj-cinema": "JOJ Cinema", "joj-krimi": "JOJ Krimi", "joj-svet": "JOJ Svet",
    "markiza-klasik": "Markíza Klasik", "markiza-krimi": "Markíza Krimi", "kanal-1-spark": "Kanal 1",
    "filmbox-one-filmbox": "FilmBox+ One", "filmbox-hits-filmbox-premium": "FilmBox+ Hits",
    "filmbox-emotion-filmbox-extra": "FilmBox+ Emotion",
    "filmbox-comedy-filmbox-family": "FilmBox+ Comedy",
    "filmbox-love-crime-filmbox-stars": "FilmBox+ Love&Crime", "barrandov-kino": "Kino Barrandov",
    # Tieto máme aj odinakiaľ, tu ide o žánre a odkazy na filmy (originálny názov a rok).
    "jednotka-stv1": "Jednotka", "dvojka-stv2": "Dvojka", "markiza": "Markíza", "doma": "Doma",
    "joj": "JOJ", "joj-plus": "JOJ Plus", "amc": "AMC", "axn": "AXN", "axn-black": "AXN Black",
    "axn-white": "AXN White", "cs-film": "CS Film", "film": "Film+", "barrandov": "TV Barrandov",
    "barrandov-krimi": "Barrandov Krimi", "ct1": "ČT1", "ct2": "ČT2", "hbo": "HBO", "hbo-2": "HBO 2",
    "hbo-3": "HBO 3", "cinemax": "Cinemax", "cinemax-2": "Cinemax 2", "nova-cinema": "Nova Cinema",
    "prima-max": "Prima MAX",
}

FILM, INE = 1, 0
SLOVENSKE = {"jednotka", "dvojka", "markiza", "dajto", "tvdoma", "markizaklasik", "markizakrimi",
             "joj", "jojplus", "jojcinema", "jojkrimi", "jojsvet", "primask", "primacoolsk",
             "primalovesk", "primakrimisk", "kanal1"}
CESKE = {"ct1", "ct2", "ctart", "tvbarrandov", "kinobarrandov", "barrandovkrimi",
         "televizeseznam", "novainternational"}
FILMOVE = {"amc", "axn", "axnblack", "axnwhite", "csfilm", "filmplus", "filmboxplusone",
           "filmboxplushits", "filmboxplusemotion", "filmboxpluscomedy", "filmboxpluslovecrime",
           "filmboxplusfestival"}
PREDVOLENE = SLOVENSKE | CESKE | FILMOVE
SKUPINY = {"Slovenské": "Slovenské", "České": "České", "Filmové": "Filmové",
           "Dětské": "Detské", "Dokumentární": "Dokumentárne", "Sportovní": "Športové",
           "Hudební": "Hudobné", "Zpravodajské": "Spravodajské", "Zahraniční": "Zahraničné",
           "zakladni-ceske": "České", "slovenske": "Slovenské", "filmy-a-serialy": "Filmové",
           "dokumenty-a-styl": "Dokumentárne", "sport": "Športové", "hudba": "Hudobné",
           "zpravodajstvi": "Spravodajské", "detske": "Detské"}
BEZ_FILMOV = {"Športové", "Hudobné", "Spravodajské"}
DOPLN_SKUPINU = {"sport": "Športové", "jojsport2": "Športové", "st24": "Spravodajské",
                 "joj24": "Spravodajské", "ta3": "Spravodajské", "ct24": "Spravodajské",
                 "ctsport": "Športové", "ctd": "Detské", "jojko": "Detské"}


def norm(s):
    s = unicodedata.normalize("NFKD", s.replace("\xa0", " ")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s.replace("+", "plus"))


def kluc(meno):
    m = re.sub(r"\s+(HD|TV|\(CZ\))\.?$", "", meno.strip())
    k = norm(m)
    return ALIAS.get(k, k)


def http(url, data=None, headers=None):
    for pokus in range(3):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, **(headers or {})})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode("utf-8", "replace")
        except Exception:
            if pokus == 2:
                raise
            time.sleep(3 * (pokus + 1))


def minuty(dt):
    return int(dt.timestamp() // 60)


def cisti(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


class Zber:
    def __init__(self):
        self.stanice = {}                 # kluc -> {"meno","skupina"}
        self.polozky = []                 # (zdroj, stanica, start, trvanie, nazov, film|None, popis)
        self.odkazy = {}                  # (stanica, start) -> (názov, stránka filmu na tv-program.sk)

    def stanica(self, zdroj, meno, skupina=None, logo=None):
        if (zdroj, norm(meno)) in VYNECHAJ or (zdroj, kluc(meno)) in VYNECHAJ:
            return None
        k = kluc(meno)
        s = self.stanice.setdefault(k, {"meno": MENA.get(k, meno.replace("\xa0", " ")), "skupina": None})
        s["skupina"] = s["skupina"] or skupina
        if logo:
            s["logo"] = logo
        return k

    def pridaj(self, zdroj, st, start, trvanie, nazov, film, popis=""):
        nazov = cisti(nazov)
        if st and nazov and 0 < trvanie <= 24 * 60:
            self.polozky.append((zdroj, st, start, trvanie, nazov, film, cisti(popis)[:220]))


def centrum(z, dni):
    zaklad = "https://tvprogram.centrum.cz/api"
    kanaly = json.loads(http(f"{zaklad}/channels"))
    ids = {k: z.stanica("centrum", v["name"], SKUPINY.get(v["category"])) for k, v in kanaly.items()}
    q = "&".join(f"channels%5B%5D={k}" for k, st in ids.items() if st)
    for d in dni:
        try:
            odpoved = http(f"{zaklad}/broadcasting/{d}?{q}")
        except urllib.error.HTTPError as e:
            if e.code == 400 and d == dni[-1]:      # posledný deň ešte nemusí byť zverejnený
                continue
            raise
        for k, zoznam in json.loads(odpoved).items():
            for p in zoznam:
                a = datetime.fromisoformat(p["start"].replace("Z", "+00:00"))
                b = datetime.fromisoformat(p["stop"].replace("Z", "+00:00"))
                film = None if p.get("genre") is None else (FILM if p["genre"] == 3 else INE)
                z.pridaj("centrum", ids.get(k), minuty(a), minuty(b) - minuty(a), p["title"], film,
                         p.get("description"))
        time.sleep(0.5)


def blesk(z, dni):
    zaklad = "https://tvprogram.blesk.cz/api"
    h = {"Accept": "application/vnd.api+json", "Content-Type": "application/vnd.api+json"}
    kat = {x["id"]: x["attributes"]["name"] for x in json.loads(http(f"{zaklad}/station/category", headers=h))["data"]}
    ids = {}
    for s in json.loads(http(f"{zaklad}/station", headers=h))["data"]:
        a = s["attributes"]
        sk = [SKUPINY.get(kat.get(str(k))) for k in a.get("categories") or []]
        ids[int(s["id"])] = z.stanica("blesk", a["name"], next((x for x in sk if x), None),
                                       a.get("logoUrl"))
    for d in dni:
        telo = json.dumps({"station_ids": [str(i) for i, st in ids.items() if st], "program_dates": [str(d)]})
        for p in json.loads(http(f"{zaklad}/program", telo.encode(), h))["data"]:
            a = p["attributes"]
            start = datetime.strptime(a["startDateTime"], "%Y-%m-%dT%H:%M:%S%z")
            z.pridaj("blesk", ids.get(int(a["station"])), minuty(start), a["lengthMinutes"] or 0, a["name"], None)
        time.sleep(0.5)


RE_TVSK = re.compile(r'data-prgid="\d+" data-start="(\d+)" data-end="(\d+)" data-genre="([^"]*)">'
                     r'.*?<a href="([^"]*)" class="programme-list__title[^>]*>(.*?)</a>', re.S)


def _tvsk(z, st, kus):
    n = 0
    for a, b, zaner, odkaz, nazov in RE_TVSK.findall(kus):
        cast = re.search(r"<span[^>]*>\s*(\d+)\s*</span>", nazov)
        meno = cisti(re.sub(r"<span.*?</span>", "", nazov, flags=re.S)) + (f" ({cast[1]})" if cast else "")
        film = FILM if zaner == "Film" else (INE if zaner else None)
        z.pridaj("tvsk", st, int(a) // 60, (int(b) - int(a)) // 60, meno, film)
        if film and "/film/" in odkaz and st:
            z.odkazy[(st, int(a) // 60)] = (norm(meno), odkaz)
        n += 1
    return n


def tvsk(z, dni):
    n = 0
    for slug, meno in TVSK.items():
        n += _tvsk(z, z.stanica("tvsk", meno), http(f"https://tv-program.sk/{slug}/"))
        time.sleep(0.5)
    vcera = http("https://tv-program.sk/program-vcera/")
    for kus in re.split(r'(?=<div class="[^"]*stanica-col)', vcera)[1:]:
        m = re.search(r"programme-list__name[^>]*>(.*?)</h2>", kus, re.S)
        if m:
            n += _tvsk(z, z.stanica("tvsk", cisti(m[1])), kus)
    if not n:
        raise RuntimeError("stránka sa načítala, ale nenašiel sa v nej žiadny program (zmenila sa?)")


def satelitnatv(z, dni):
    st = z.stanica("satelitnatv", "FilmBox+ Festival", "Filmové")
    n = 0
    for d in [x for x in dni if x >= datetime.now(TZ).date() - timedelta(days=3)]:
        q = urllib.parse.urlencode({"mtvp_submitted": 1, "mtvp_date": d, "mtvp_slot": "all"})
        for tag in re.findall(r"<article[^>]*data-mtvp-program=[^>]*>",
                              http(f"https://www.satelitnatv.sk/tv-program/filmbox-festival/?{q}")):
            v = dict(re.findall(r'data-mtvp-(program-[a-z]+)="([^"]*)"', tag))
            a = datetime.strptime(f"{v['program-date']} {v['program-start']}", "%d.%m.%Y %H:%M")
            b = datetime.strptime(f"{v['program-date']} {v['program-end']}", "%d.%m.%Y %H:%M")
            trv = int((b - a).total_seconds() // 60) % 1440
            z.pridaj("satelitnatv", st, minuty(a.replace(tzinfo=TZ)), trv, v["program-title"], None,
                     v.get("program-description"))
            n += 1
        time.sleep(0.5)
    if not n:
        raise RuntimeError("stránka sa načítala, ale nenašiel sa v nej žiadny program (zmenila sa?)")


def stranka_filmu(odkaz):
    """Originálny názov a rok zo stránky filmu na tv-program.sk."""
    t = re.sub(r"(?s)<(script|style).*?</\1>", "", http(f"https://tv-program.sk{odkaz}"))
    t = cisti(t)
    o = re.search(r"Pôvodný názov: (.{1,120}?) (?:Hrajú|Réžia|Rok výroby|Dĺžka):", t)
    r = re.search(r"Rok výroby: (\d{4})", t) or re.search(r"-((?:19|20)\d\d)/$", odkaz)
    return (o[1] if o else ""), (int(r[1]) if r else 0)


class OmdbKoniec(Exception):
    """Vyčerpaný denný limit alebo neplatný kľúč."""


def omdb(kluc_api, nazov, rok):
    """[hodnotenie, imdb id, počet hlasov] pre film; None, ak sa nenašiel s istotou."""
    for y in (rok, None):                 # rok sa môže medzi zdrojmi o jeden líšiť
        q = {"apikey": kluc_api, "t": nazov, "type": "movie", **({"y": y} if y else {})}
        try:
            with urllib.request.urlopen(urllib.request.Request(
                    "https://www.omdbapi.com/?" + urllib.parse.urlencode(q), headers={"User-Agent": UA}), timeout=20) as r:
                d = json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                try:
                    sprava = json.loads(e.read()).get("Error", "")
                except ValueError:
                    sprava = ""
                raise OmdbKoniec(sprava or f"HTTP {e.code}") from None
            raise
        if d.get("Response") != "True":
            if "limit" in d.get("Error", "").lower():
                raise OmdbKoniec(d["Error"])
            continue
        m = re.match(r"\d{4}", d.get("Year", ""))
        if not m or abs(int(m[0]) - rok) > 1 or (not y and norm(d["Title"]) != norm(nazov)):
            continue
        h = d.get("imdbRating", "N/A")
        return [float(h) if h != "N/A" else 0, d.get("imdbID", ""),
                int(re.sub(r"\D", "", d.get("imdbVotes", "")) or 0)]
    return None


def hodnotenia(filmy, odkazy, dnes, max_stranok=350, max_omdb=450):
    """Doplní do filmy {odkaz: {n, o, r, h, id, t}}; zvyšok nad limit počká na ďalší beh."""
    for nazov, odkaz in odkazy.values():
        filmy.setdefault(odkaz, {"n": nazov})["t"] = str(dnes)
    for o in [o for o, f in filmy.items() if f["t"] < str(dnes - timedelta(days=60))]:
        del filmy[o]
    chyby, teraz, blizko = 0, time.time() / 60, {}
    for (_, start), (_, o) in odkazy.items():               # najprv filmy, ktoré idú najbližšie k dnešku
        blizko[o] = min(blizko.get(o, 1e9), abs(start - teraz))
    poradie = sorted(filmy, key=lambda o: blizko.get(o, 1e9))
    for odkaz in [o for o in poradie if "r" not in filmy[o]][:max_stranok]:
        try:
            filmy[odkaz]["o"], filmy[odkaz]["r"] = stranka_filmu(odkaz)
        except Exception:
            chyby += 1
            if chyby >= 5:
                break
        time.sleep(0.2)
    # Kľúč môže byť omylom uložený aj ako celý odkaz z mailu.
    kluc_api = os.environ.get("OMDB_KEY", "").strip().split("apikey=")[-1].split("&")[0].strip()
    if not kluc_api:
        return "bez kľúča"
    stare = str(dnes - timedelta(days=30))
    cakaju = [f for f in (filmy[o] for o in poradie) if f.get("r") and (f.get("k", "") < stare or f.get("h") and "v" not in f)]
    n = 0
    for f in cakaju[:max_omdb]:
        try:
            v = omdb(kluc_api, f["o"] or f.get("m") or f["n"], f["r"])
        except OmdbKoniec as e:
            return f"OMDb: {e}"[:100]
        except Exception as e:
            chyby += 1
            if chyby >= 10:
                return f"chyba: {type(e).__name__}"
            continue
        f["k"] = str(dnes)
        f["h"], f["id"], f["v"] = v or [0, "", 0]
        n += 1
        time.sleep(0.1)
    return f"ok, overených {n}, čaká {len(cakaju) - n}"


def den(minuta):
    return datetime.fromtimestamp(minuta * 60, TZ).date()


def main(kam):
    data = Path(kam) / "data"
    data.mkdir(parents=True, exist_ok=True)
    dnes = datetime.now(TZ).date()
    dni = [dnes - timedelta(days=i) for i in range(DNI, -DOPREDU - 1, -1)]

    stare = {}
    for d in dni:
        f = data / f"{d}.json"
        if f.exists():
            stare[d] = json.loads(f.read_text("utf-8"))
    stary_index = json.loads((data / "index.json").read_text("utf-8")) if (data / "index.json").exists() else {}

    # Staršie dni sa už nemenia: sťahujú sa len tie, ktoré od daného zdroja ešte nemáme.
    hotove = {k: set(v) for k, v in stary_index.get("hotove", {}).items()}
    if stary_index.get("verzia") != VERZIA:
        hotove = {}
    z, stav = Zber(), {}
    zdroje = (centrum, blesk, tvsk, satelitnatv)

    def spusti(fn):
        treba = [d for d in dni if d >= dnes - timedelta(days=2) or str(d) not in hotove.get(fn.__name__, ())]
        cast = Zber()
        try:
            fn(cast, treba)
            return cast, "ok"
        except Exception as e:                      # jeden pokazený zdroj nesmie zhodiť ostatné
            return cast, f"chyba: {type(e).__name__}: {e}"[:200]

    with ThreadPoolExecutor(len(zdroje)) as pool:   # každý web naraz dostáva len jednu požiadavku
        vysledky = list(pool.map(spusti, zdroje))
    for fn, (cast, sprava) in zip(zdroje, vysledky):
        meno = fn.__name__
        stav[meno] = sprava
        if sprava == "ok":
            hotove[meno] = {str(d) for d in dni if d < dnes}
        for k, v in cast.stanice.items():
            s = z.stanice.setdefault(k, v)
            s["skupina"] = s["skupina"] or v["skupina"]
            if v.get("logo"):
                s["logo"] = v["logo"]
        z.polozky += cast.polozky
        z.odkazy.update(cast.odkazy)
        print(f"{meno}: {sprava}, položiek {len(cast.polozky)}", flush=True)
    if not z.polozky:
        sys.exit("Nestiahlo sa nič, staré dáta ostávajú bez zmeny.")

    for k, v in stary_index.get("stanice", {}).items():
        z.stanice.setdefault(k, {x: v[x] for x in ("meno", "skupina", "logo") if x in v})
    for k, s in z.stanice.items():
        s["skupina"] = ("Slovenské" if k in SLOVENSKE else "České" if k in CESKE else
                        "Filmové" if k in FILMOVE else
                        DOPLN_SKUPINU.get(k) or s["skupina"] or "Ostatné")
        s["moje"] = int(k in PREDVOLENE)

    # Názvy, pri ktorých niektorý zdroj povedal, či ide o film.
    hlasy, popisy = defaultdict(set), {}
    for _, _, _, _, nazov, film, popis in z.polozky:
        if film == FILM and popis:                  # Blesk a tv-program.sk popisy nemajú
            popisy.setdefault(norm(nazov), popis)
        if film is not None:
            hlasy[norm(nazov)].add(film)

    def je_film(st, start, trv, nazov, film):
        if film is not None:
            return film
        if z.odkazy.get((st, start), ("",))[0] == norm(nazov):
            return FILM
        h = hlasy.get(norm(nazov))
        if h and len(h) == 1:
            return next(iter(h))
        if z.stanice[st]["skupina"] in BEZ_FILMOV:
            return INE
        return FILM if trv >= 65 and not re.search(r"\(\d+(/\d+)?\)\s*$", nazov) else INE

    nove = defaultdict(lambda: defaultdict(dict))   # (deň, stanica) -> zdroj -> start -> záznam
    for zdroj, st, start, trv, nazov, film, popis in z.polozky:
        f = je_film(st, start, trv, nazov, film)
        popis = popis or popisy.get(norm(nazov), "")
        zaz = [start, trv, nazov, f] + ([popis] if popis and f else [])
        nove[(den(start), st)][zdroj][start] = zaz

    subor = data / "filmy.json"
    filmy = json.loads(subor.read_text("utf-8")) if subor.exists() else {}
    for zdroj, st, start, _, nazov, film, _ in z.polozky:      # názov s diakritikou pre OMDb
        if zdroj == "tvsk" and (st, start) in z.odkazy:
            filmy.setdefault(z.odkazy[(st, start)][1], {"n": norm(nazov)})["m"] = nazov
    stav_hodnoteni = hodnotenia(filmy, z.odkazy, dnes)
    subor.write_text(json.dumps(filmy, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"hodnotenia: {stav_hodnoteni}; filmov {len(filmy)}, s rokom {sum(bool(f.get('r')) for f in filmy.values())}, "
          f"s hodnotením {sum(bool(f.get('h')) for f in filmy.values())}")
    podla_nazvu = defaultdict(set)
    for odkaz, f in filmy.items():
        podla_nazvu[f["n"]].add(odkaz)

    def dopln_film(st, x):
        """Pridá na koniec záznamu [hodnotenie, imdb id, rok, počet hlasov]; -1 = počet nepoznáme."""
        if not x[3]:
            return x[:5]
        n, odkaz = norm(x[2]), None
        for posun in (0, -5, 5, -10, 10):
            o = z.odkazy.get((st, x[0] + posun))
            if o and o[0] == n:
                odkaz = o[1]
                break
        if not odkaz:                     # podľa názvu len vtedy, ak je to určite jeden film
            mozne = sorted(podla_nazvu.get(n, ()), key=lambda o: -filmy[o].get("h", 0))
            if len({filmy[o].get("r") for o in mozne}) == 1:
                odkaz = mozne[0]
        f = filmy.get(odkaz, {})
        if not f.get("r"):
            return x
        return [*x[:4], x[4] if len(x) > 4 else "", [f.get("h", 0), f.get("id", ""), f["r"], f.get("v", -1)]]

    pocet = 0
    for d in dni:
        vysledok = {}
        for st in z.stanice:
            kand = [(zdroj, 1, sorted(p.values(), key=lambda x: x[0])) for zdroj, p in nove[(d, st)].items()]
            if st in stare.get(d, {}):
                s = stare[d][st]
                # Čerstvý program z toho istého zdroja nahrádza starý, ak nie je zjavne neúplný.
                cerstve = next((p for zd, _, p in kand if zd == s["z"]), [])
                if sum(x[1] for x in cerstve) < 0.8 * sum(x[1] for x in s["p"]):
                    kand.append((s["z"], 0, s["p"]))
            if kand:      # najúplnejší deň (po 3 h), potom lepší zdroj, potom čerstvejšie dáta
                zdroj, _, p = max(kand, key=lambda k: (min(sum(x[1] for x in k[2]), 1440) // 180,
                                                       PRIORITA[k[0]], k[1]))
                vysledok[st] = {"z": zdroj, "p": [dopln_film(st, x) for x in p]}
                pocet += len(p)
        (data / f"{d}.json").write_text(json.dumps(vysledok, ensure_ascii=False, separators=(",", ":")), "utf-8")
    platne = {f"{d}.json" for d in dni} | {"index.json", "filmy.json"}
    for f in data.glob("*.json"):
        if f.name not in platne:
            f.unlink()

    pouzite = {st for d in dni for st in json.loads((data / f"{d}.json").read_text("utf-8"))}
    (data / "index.json").write_text(json.dumps({
        "aktualizovane": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "verzia": VERZIA, "stav": stav, "dni": [str(d) for d in dni],
        "stanice": {k: v for k, v in sorted(z.stanice.items(), key=lambda x: x[1]["meno"].lower()) if k in pouzite},
        "hotove": {k: sorted(v) for k, v in hotove.items()},
    }, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"Uložených {pocet} relácií, {len(pouzite)} staníc.")


if __name__ == "__main__":
    main(sys.argv[1])
