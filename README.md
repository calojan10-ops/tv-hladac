# TV hľadač

Mobilná webová apka: TV program (teraz, večer, celý deň) a hľadanie filmov, 2 týždne dozadu a týždeň dopredu.

- `web/` – samotná apka (sledované stanice sa ukladajú len v telefóne)
- `stiahni.py` – stiahne program z Centrum.cz, Blesk.cz, tv-program.sk a satelitnatv.sk, hodnotenia IMDb z OMDb (kľúč je v Settings → Secrets ako `OMDB_KEY`)
- `.github/workflows/program.yml` – spúšťa sťahovanie dvakrát denne a výsledok dáva do vetvy `gh-pages`, odkiaľ sa zobrazuje stránka

Vetva `gh-pages` drží aj históriu programu (zdroje ju nedávajú celé 2 týždne), preto ju nemaž.
