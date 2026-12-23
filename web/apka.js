'use strict';
const $ = id => document.getElementById(id);
const TZ = 'Europe/Bratislava', NARAZ = 80;
const fCas = new Intl.DateTimeFormat('sk', {timeZone: TZ, hour: '2-digit', minute: '2-digit'});
const fDen = new Intl.DateTimeFormat('sk', {timeZone: TZ, weekday: 'long', day: 'numeric', month: 'numeric'});
const fIso = new Intl.DateTimeFormat('en-CA', {timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'});
const bezDia = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const pamat = {
  daj(k, inak) { try { return JSON.parse(localStorage.getItem(k)) ?? inak; } catch { return inak; } },
  uloz(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* súkromný režim */ } },
};

let stanice = {}, relacie = [], moje = new Set(), lenFilmy = pamat.daj('lenFilmy', true), limit = NARAZ, chybaDni = 0;

function el(tag, trieda, text) {
  const e = document.createElement(tag);
  if (trieda) e.className = trieda;
  if (text != null) e.textContent = text;
  return e;
}

function menoDna(ms) {
  const iso = fIso.format(ms), dnes = Date.now();
  const pred = Math.round((Date.parse(fIso.format(dnes)) - Date.parse(iso)) / 864e5);
  const kedy = pred === 0 ? 'Dnes' : pred === 1 ? 'Včera' : `Pred ${pred} dňami`;
  return `${kedy} · ${fDen.format(ms)}`;
}

function vykresli() {
  const slova = bezDia($('hladaj').value).split(' ').filter(Boolean);
  const teraz = Date.now(), ciel = $('vysledky');
  const vhodne = relacie.filter(r => slova.every(s => r.hladaj.includes(s)) && (!lenFilmy || r.film));
  const najdene = vhodne.filter(r => moje.has(r.st));
  // Bez hľadania je to prehľad odvysielaného, pri hľadaní sa hodí aj to, čo dnes ešte len pôjde.
  const zoznam = slova.length ? najdene : najdene.filter(r => r.od <= teraz);
  ciel.replaceChildren();
  $('info').textContent = slova.length ? `Nájdené: ${zoznam.length}` : 'Naposledy vysielané';
  let den = '';
  for (const r of zoznam.slice(0, limit)) {
    const d = menoDna(r.od);
    if (d !== den) { ciel.append(el('h2', '', d)); den = d; }
    const a = el('article');
    a.append(el('h3', '', r.nazov));
    const kde = el('p', 'kde', stanice[r.st].meno + ' ');
    kde.append(el('span', '', `${fCas.format(r.od)} – ${fCas.format(r.do)}`));
    if (r.od > teraz) kde.append(' ', el('b', 'znacka', 'ešte len pôjde'));
    else if (r.do > teraz) kde.append(' ', el('b', 'znacka', 'práve beží'));
    a.append(kde);
    if (r.popis) a.append(el('p', 'popis', r.popis));
    ciel.append(a);
  }
  if (zoznam.length > limit) {
    const b = el('button', 'dalsie', `Ukázať ďalšie (${zoznam.length - limit})`);
    b.onclick = () => { limit += NARAZ; vykresli(); };
    ciel.append(b);
  }
  if (!zoznam.length) {
    const inde = vhodne.length;
    const p = el('p', 'prazdne', !moje.size ? 'Nemáš vybranú žiadnu stanicu. Zaklikni si ich hore cez Stanice.' :
      inde ? `Na tvojich staniciach nič. Na ostatných je nájdených: ${inde}. Pridáš ich hore cez Stanice.` :
      'Za posledné 2 týždne nič. Skús len časť názvu alebo český či originálny názov' + (lenFilmy ? ', prípadne prepni na Všetko.' : '.'));
    ciel.append(p);
  }
}

function vykresliStanice() {
  const q = bezDia($('hladaj-stanicu').value), ciel = $('zoznam-stanic');
  const poradie = ['Slovenské', 'Filmové', 'České', 'Dokumentárne', 'Detské', 'Zahraničné', 'Ostatné', 'Športové', 'Spravodajské', 'Hudobné'];
  ciel.replaceChildren();
  for (const sk of poradie) {
    const cleny = Object.keys(stanice).filter(k => stanice[k].skupina === sk && bezDia(stanice[k].meno).includes(q));
    if (!cleny.length) continue;
    const vsetky = cleny.every(k => moje.has(k));
    const h = el('div', 'skupina'), b = el('button', '', vsetky ? 'Odznačiť všetky' : 'Označiť všetky');
    b.type = 'button';
    b.onclick = () => { cleny.forEach(k => vsetky ? moje.delete(k) : moje.add(k)); ulozStanice(); vykresliStanice(); };
    h.append(el('h3', '', sk), b);
    ciel.append(h);
    for (const k of cleny) {
      const l = el('label'), i = el('input');
      i.type = 'checkbox'; i.checked = moje.has(k);
      i.onchange = () => { i.checked ? moje.add(k) : moje.delete(k); ulozStanice();
        b.textContent = cleny.every(x => moje.has(x)) ? 'Odznačiť všetky' : 'Označiť všetky';
        b.onclick = () => { const v = cleny.every(x => moje.has(x)); cleny.forEach(x => v ? moje.delete(x) : moje.add(x)); ulozStanice(); vykresliStanice(); }; };
      l.append(i, stanice[k].meno);
      ciel.append(l);
    }
  }
  if (!ciel.childElementCount) ciel.append(el('p', 'prazdne', 'Taká stanica tu nie je.'));
}

function ulozStanice() { pamat.uloz('stanice', [...moje]); $('pocet-stanic').textContent = moje.size; }
function prepni(filmy) {
  lenFilmy = filmy; limit = NARAZ; pamat.uloz('lenFilmy', filmy);
  $('len-filmy').setAttribute('aria-pressed', filmy); $('vsetko').setAttribute('aria-pressed', !filmy);
}

async function json(cesta) {
  const r = await fetch(cesta);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

async function start() {
  prepni(lenFilmy);
  $('vysledky').append(el('p', 'prazdne', 'Načítavam program…'));
  let index;
  try { index = await json('data/index.json'); } catch {
    $('vysledky').replaceChildren(el('p', 'prazdne', 'Program sa nepodarilo načítať. Skontroluj internet a otvor apku znova.'));
    return;
  }
  stanice = index.stanice;
  const ulozene = pamat.daj('stanice', null);
  moje = new Set((ulozene ?? Object.keys(stanice).filter(k => stanice[k].moje)).filter(k => stanice[k]));
  $('pocet-stanic').textContent = moje.size;
  await Promise.all(index.dni.map(async d => {
    try {
      const den = await json(`data/${d}.json`);
      for (const [st, {p}] of Object.entries(den)) if (stanice[st])
        for (const [od, trv, nazov, film, popis] of p)
          relacie.push({st, od: od * 6e4, do: (od + trv) * 6e4, nazov, film, popis, hladaj: bezDia(nazov)});
    } catch { chybaDni++; }
  }));
  relacie.sort((a, b) => b.od - a.od);
  const zle = Object.values(index.stav).filter(s => s !== 'ok').length;
  $('stav').textContent = `Program aktualizovaný ${fDen.format(new Date(index.aktualizovane))} o ${fCas.format(new Date(index.aktualizovane))}.` +
    (zle ? ' Časť staníc sa naposledy nepodarilo obnoviť.' : '') + (chybaDni ? ` Nenačítané dni: ${chybaDni}.` : '');
  let cakaj;
  $('hladaj').oninput = () => { clearTimeout(cakaj); cakaj = setTimeout(() => { limit = NARAZ; vykresli(); scrollTo(0, 0); }, 120); };
  $('hladaj').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('len-filmy').onclick = () => { prepni(true); vykresli(); };
  $('vsetko').onclick = () => { prepni(false); vykresli(); };
  $('otvor-stanice').onclick = () => { $('hladaj-stanicu').value = ''; vykresliStanice(); $('stanice').showModal(); };
  $('hladaj-stanicu').oninput = vykresliStanice;
  $('zavri').onclick = () => $('stanice').close();
  $('stanice').onclose = () => { limit = NARAZ; vykresli(); };
  vykresli();
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
