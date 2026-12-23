# TV hľadač

Mobilná webová apka: napíšeš názov filmu a ukáže, kedy a na ktorej stanici bežal za posledné 2 týždne.

- `web/` – samotná apka (sledované stanice sa ukladajú len v telefóne)
- `stiahni.py` – stiahne program z Centrum.cz, Blesk.cz, tv-program.sk a satelitnatv.sk
- `.github/workflows/program.yml` – spúšťa sťahovanie dvakrát denne a výsledok dáva do vetvy `gh-pages`, odkiaľ sa zobrazuje stránka

Vetva `gh-pages` drží aj históriu programu (zdroje ju nedávajú celé 2 týždne), preto ju nemaž.
