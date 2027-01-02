'use strict';
const $ = id => document.getElementById(id);
const TZ = 'Europe/Bratislava', NARAZ = 80, TIPOV = 15, DEN = 864e5, HOD = 36e5;
const fCas = new Intl.DateTimeFormat('sk', {timeZone: TZ, hour: '2-digit', minute: '2-digit'});
const fDen = new Intl.DateTimeFormat('sk', {timeZone: TZ, weekday: 'long', day: 'numeric', month: 'numeric'});
const fIso = new Intl.DateTimeFormat('en-CA', {timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'});
const fHod = new Intl.DateTimeFormat('en-GB', {timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const fKratky = new Intl.DateTimeFormat('sk', {timeZone: TZ, weekday: 'short', day: 'numeric', month: 'numeric'});
const bezDia = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const pamat = {
  daj(k, inak) { try { return JSON.parse(localStorage.getItem(k)) ?? inak; } catch { return inak; } },
  uloz(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* súkromný režim */ } },
};
const SKUPINY = ['Slovenské', 'Filmové', 'České', 'Dokumentárne', 'Detské', 'Zahraničné', 'Ostatné', 'Športové', 'Spravodajské', 'Hudobné'];
const PRVE = ['jednotka', 'dvojka', 'markiza', 'markizaklasik', 'dajto', 'tvdoma', 'joj', 'jojplus', 'jojkrimi', 'jojcinema'];

let stanice = {}, poradie = [], relacie = [], podlaStanice = {}, moje = new Set(), dni = [];
let zalozka = pamat.daj('zalozka', 'program'), pohlad = pamat.daj('zobrazenie', 'os'), lenFilmy = pamat.daj('lenFilmy', true);
let den = '', stanica = pamat.daj('stanica', ''), limit = NARAZ, minHodn = pamat.daj('minHodn', 0), lenVecer = pamat.daj('lenVecer', false), nacitane = false, kDnesku = true, posun = null;

function el(tag, trieda, text) {
  const e = document.createElement(tag);
  if (trieda) e.className = trieda;
  if (text != null) e.textContent = text;
  return e;
}
const hviezda = r => r.hodn ? `★ ${r.hodn.toFixed(1).replace('.', ',')}` : '';
const casy = r => `${fCas.format(r.od)} – ${fCas.format(r.do)}`;
// Televízny deň trvá od 5:00 do 5:00, aby nočné filmy patrili k večeru.
const tvDen = ms => fIso.format(ms - 5 * HOD);
const poludnie = iso => Date.parse(iso + 'T11:00:00Z');
const mojePoradie = () => poradie.filter(k => moje.has(k));

function kedy(iso, dnes) {
  const n = Math.round((Date.parse(iso) - Date.parse(dnes)) / DEN);
  if (n === 0) return 'Dnes';
  if (n === 1) return 'Zajtra';
  if (n === -1) return 'Včera';
  return n < 0 ? `Pred ${-n} dňami` : `O ${n} ${n < 5 ? 'dni' : 'dní'}`;
}
const menoDna = ms => `${kedy(fIso.format(ms), fIso.format(Date.now()))} · ${fDen.format(ms)}`;

function klikaci(e, r) {
  e.tabIndex = 0; e.setAttribute('role', 'button');
  e.onclick = () => ukazDetail(r);
  e.onkeydown = k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); ukazDetail(r); } };
  return e;
}

/* ---------- Hľadanie ---------- */
function polozkaHladania(r, teraz) {
  const a = klikaci(el('article'), r);
  a.append(el('h3', '', r.nazov));
  const kde = el('p', 'kde', stanice[r.st].meno + ' ');
  kde.append(el('span', '', casy(r)));
  if (r.hodn) kde.append(' ', el('b', 'hodn', hviezda(r)));
  if (r.od <= teraz && r.do > teraz) kde.append(' ', el('b', 'znacka', 'práve beží'));
  a.append(kde);
  if (r.popis) a.append(el('p', 'popis', r.popis));
  return a;
}

function vykresliHladanie(ciel) {
  const slova = bezDia($('hladaj').value).split(' ').filter(Boolean), teraz = Date.now();
  const vhodne = relacie.filter(r => slova.every(s => r.hladaj.includes(s)) && (!lenFilmy || r.film) && (!minHodn || r.hodn >= minHodn));
  const najdene = vhodne.filter(r => moje.has(r.st));
  const bude = slova.length ? najdene.filter(r => r.do > teraz) : [];
  const bolo = najdene.filter(r => r.do <= teraz).reverse();
  $('info').textContent = slova.length ? `Nájdené: ${bude.length + bolo.length}` : 'Naposledy vysielané';
  if (slova.length) {
    const text = $('hladaj').value.trim(), a = el('a', 'stream', `Kde streamovať: ${text}`);
    a.href = 'https://www.justwatch.com/sk/vyh%C4%BEad%C3%A1va%C5%A5?q=' + encodeURIComponent(text);
    a.target = '_blank'; a.rel = 'noopener';
    ciel.append(a);
  }
  let volne = limit;
  for (const [nadpis, zoznam] of [['Ešte pôjde', bude], ['Už bežalo', bolo]]) {
    if (!zoznam.length || volne <= 0) continue;
    if (slova.length) ciel.append(el('h2', 'oddiel', nadpis));
    let d = '';
    for (const r of zoznam.slice(0, volne)) {
      const m = menoDna(r.od);
      if (m !== d) { ciel.append(el(slova.length ? 'h3' : 'h2', 'datum', m)); d = m; }
      ciel.append(polozkaHladania(r, teraz));
    }
    volne -= zoznam.length;
  }
  const zvysok = bude.length + bolo.length - limit;
  if (zvysok > 0) {
    const b = el('button', 'dalsie', `Ukázať ďalšie (${zvysok})`);
    b.onclick = () => { limit += NARAZ; vykresli(); };
    ciel.append(b);
  }
  if (!bude.length && !bolo.length) ciel.append(el('p', 'prazdne',
    !nacitane ? 'Načítavam program…' :
    vhodne.length ? `Na tvojich staniciach nič. Na ostatných je nájdených: ${vhodne.length}. Pridáš ich hore cez Stanice.` :
    'Nič som nenašiel. Skús len časť názvu alebo český či originálny názov' + (lenFilmy ? ', prípadne prepni na Všetko.' : '.') +
    (minHodn ? ' Filter hodnotenia skrýva aj filmy, ktoré ešte hodnotenie nemajú.' : '')));
}

/* ---------- Tipy: najlepšie filmy dňa ---------- */
const MIN_HLASOV = 200;                           // pod tým je hodnotenie náhodné (-1 = počet ešte nepoznáme)
function vykresliTipy(ciel) {
  const teraz = Date.now(), dnes = den === tvDen(teraz), filmy = new Map();
  for (const r of relacie) {
    if (!r.hodn || r.hodn < minHodn || (r.hlasov >= 0 && r.hlasov < MIN_HLASOV) || !moje.has(r.st) || tvDen(r.od) !== den) continue;
    if (dnes && r.do <= teraz) continue;           // dnes už len to, čo sa ešte dá stihnúť
    if (r.do - r.od < 45 * 6e4) continue;          // krátke filmy sem nepatria
    if (lenVecer && (h => h < '19:30' && h >= '01:00')(fHod.format(r.od))) continue;
    const k = r.imdb || r.hladaj;
    filmy.has(k) ? filmy.get(k).push(r) : filmy.set(k, [r]);
  }
  const zoznam = [...filmy.values()].sort((a, b) => b[0].hodn - a[0].hodn || (b[0].hlasov ?? 0) - (a[0].hlasov ?? 0));
  zoznam.slice(0, limit).forEach(([r, ...dalsie], i) => {
    const a = klikaci(el('article', 'tip'), r), t = el('div');
    t.append(el('h3', '', r.nazov));
    const kde = el('p', 'kde', stanice[r.st].meno + ' ');
    kde.append(el('span', '', casy(r) + (r.rok ? ` · ${r.rok}` : '')));
    if (r.od <= teraz && r.do > teraz) kde.append(' ', el('b', 'znacka', 'práve beží'));
    t.append(kde);
    if (dalsie.length) t.append(el('p', 'popis', 'Aj ' + dalsie.map(x => `${stanice[x.st].meno} ${fCas.format(x.od)}`).join(', ')));
    if (r.popis) t.append(el('p', 'popis', r.popis));
    a.append(el('b', 'znamka', r.hodn.toFixed(1).replace('.', ',')), t);
    ciel.append(a);
  });
  if (zoznam.length > limit) {
    const b = el('button', 'dalsie', `Ukázať ďalšie (${zoznam.length - limit})`);
    b.onclick = () => { limit += TIPOV; vykresli(); };
    ciel.append(b);
  }
  if (!zoznam.length) ciel.append(el('p', 'prazdne', !nacitane ? 'Načítavam program…' :
    'Na tento deň tu nie je film s takýmto hodnotením. Skús nižšie hodnotenie alebo celý deň. Hodnotenia sa ešte dopĺňajú.'));
}

/* ---------- Program ---------- */
function otvorStanicu(k, iso) {
  stanica = k; den = iso; pohlad = 'den'; kDnesku = true;
  pamat.uloz('stanica', k); pamat.uloz('zobrazenie', pohlad);
  vykresli();
  if (!kDnesku) return;
  scrollTo(0, 0);
}

function vykresliTeraz(ciel) {
  const teraz = Date.now();
  for (const k of mojePoradie()) {
    const p = podlaStanice[k] ?? [], i = p.findIndex(r => r.do > teraz);
    const r = i >= 0 && p[i].od <= teraz ? p[i] : null, dalej = i < 0 ? null : r ? p[i + 1] : p[i];
    const b = el('button', 'stanica');
    b.type = 'button';
    b.append(el('span', 'meno', stanice[k].meno));
    b.append(el('span', 'co', r ? r.nazov : 'Teraz nevysiela'));
    if (r) {
      b.append(el('span', 'cas', `${casy(r)} · ešte ${Math.ceil((r.do - teraz) / 6e4)} min`));
      const pr = el('span', 'priebeh'), v = el('i');
      v.style.width = `${100 * (teraz - r.od) / (r.do - r.od)}%`;
      pr.append(v); b.append(pr);
    }
    if (dalej) b.append(el('span', 'potom', `${fCas.format(dalej.od)} ${dalej.nazov}`));
    b.onclick = () => otvorStanicu(k, tvDen(teraz));
    ciel.append(b);
  }
}

function riadokProgramu(r, teraz, sPopisom = true) {
  const e = klikaci(el('div', 'polozka' + (r.do <= teraz ? ' bolo' : r.od <= teraz ? ' bezi' : '')), r);
  const t = el('div');
  t.append(el('b', '', r.nazov));
  if (r.film) t.append(el('span', 'film', 'film'));
  if (r.hodn) t.append(el('b', 'hodn', hviezda(r)));
  if (r.popis && sPopisom) t.append(el('p', 'popis', r.popis));
  e.append(el('time', '', fCas.format(r.od)), t);
  return e;
}

function vykresliVecer(ciel) {
  const teraz = Date.now();
  for (const k of mojePoradie()) {
    const p = (podlaStanice[k] ?? []).filter(r => tvDen(r.od) === den && (h => h >= '19:50' && h < '23:30')(fHod.format(r.od)));
    if (!p.length) continue;
    ciel.append(el('h2', '', stanice[k].meno), ...p.map(r => riadokProgramu(r, teraz, false)));
  }
  if (!ciel.childElementCount) ciel.append(el('p', 'prazdne', nacitane ? 'Na tento večer nie je na tvojich staniciach program.' : 'Načítavam program…'));
}

function vykresliDen(ciel) {
  const teraz = Date.now(), p = (podlaStanice[stanica] ?? []).filter(r => tvDen(r.od) === den);
  ciel.append(...p.map(r => riadokProgramu(r, teraz)));
  if (!p.length) ciel.append(el('p', 'prazdne', !nacitane ? 'Načítavam program…' :
    den < tvDen(teraz) ? 'Pre tento deň program nemám. Pri niektorých staniciach sa história ešte len dopĺňa.' : 'Pre tento deň ešte program nie je.'));
}

/* ---------- Prehľad: stanice pod sebou, čas vodorovne ---------- */
const PX = 3.5, STLPEC = 80;                      // šírka minúty a stĺpca so stanicami
function zaciatokDna(iso) {
  const p = poludnie(iso);
  return p - (parseInt(fHod.format(p), 10) - 5) * HOD;
}

// Pri seriáloch sa porovnáva názov bez čísla dielu, pri filmoch pomáha IMDb číslo (iný názov, ten istý film).
const zaklad = r => bezDia(r.nazov.replace(/\s*\(\d+(\/\d+)?\)\s*$/, ''));
function rovnake(r) {
  const z = zaklad(r);
  return relacie.filter(x => x !== r && !!x.film === !!r.film && (r.film && r.imdb && x.imdb ? x.imdb === r.imdb :
    zaklad(x) === z && !(r.film && r.rok && x.rok && Math.abs(r.rok - x.rok) > 1)));
}

function zoznamVysielani(nadpis, zoznam, r) {
  const o = el('section'), KOLKO = 6;
  o.append(el('h3', '', nadpis));
  const pridaj = casti => casti.forEach(x => {
    const b = el('button', 'vysielanie');
    b.type = 'button';
    b.append(el('b', '', stanice[x.st].meno), el('span', '', `${menoDna(x.od)} · ${fCas.format(x.od)}`));
    if (x.nazov !== r.nazov) b.append(el('span', '', x.nazov));
    b.onclick = () => ukazDetail(x);
    o.append(b);
  });
  pridaj(zoznam.slice(0, KOLKO));
  if (zoznam.length > KOLKO) {
    const v = el('button', 'dalsie', `Ukázať všetky (${zoznam.length})`);
    v.type = 'button';
    v.onclick = () => { v.remove(); pridaj(zoznam.slice(KOLKO)); };
    o.append(v);
  }
  return o;
}

function vysielania(r) {
  const teraz = Date.now(), vsetky = rovnake(r), moj = vsetky.filter(x => moje.has(x.st)), ine = vsetky.filter(x => !moje.has(x.st));
  const casti = [];
  const bude = moj.filter(x => x.do > teraz), bolo = moj.filter(x => x.do <= teraz).reverse();
  if (bude.length) casti.push(zoznamVysielani('Ešte pôjde', bude, r));
  if (bolo.length) casti.push(zoznamVysielani('Už bežalo', bolo, r));
  if (ine.length) {
    const d = el('details');
    d.append(el('summary', '', `Na staniciach, ktoré nesleduješ (${ine.length})`), zoznamVysielani('', ine, r));
    casti.push(d);
  }
  if (!casti.length) casti.push(el('p', 'popis', nacitane ? 'Inokedy v programe nie je.' : 'Ostatné dni sa ešte načítavajú.'));
  return casti;
}

function ukazDetail(r) {
  $('detail-nazov').textContent = r.nazov;
  $('detail-kde').textContent = `${stanice[r.st].meno} · ${menoDna(r.od)} · ${casy(r)}`;
  $('detail-popis').textContent = r.popis ?? '';
  $('detail-film').textContent = [r.hodn && `${hviezda(r)} IMDb`, r.rok].filter(Boolean).join(' · ');
  $('detail-odkazy').hidden = !r.film;
  const q = encodeURIComponent(r.nazov);
  $('detail-csfd').href = `https://www.csfd.cz/hledat/?q=${q}`;
  $('detail-imdb').href = r.imdb ? `https://www.imdb.com/title/${r.imdb}/` : `https://www.imdb.com/find/?s=tt&q=${q}`;
  $('detail-den').textContent = `Celý deň: ${stanice[r.st].meno}`;
  $('detail-den').onclick = () => { $('detail').close(); otvorStanicu(r.st, tvDen(r.od)); };
  $('detail-vysielania').replaceChildren(...vysielania(r));
  if (!$('detail').open) $('detail').showModal();
  $('detail').scrollTop = 0;
}

function vykresliOs(ciel) {
  const teraz = Date.now(), od = zaciatokDna(den), koniec = od + DEN, dnes = den === tvDen(teraz);
  const x = ms => (ms - od) / 6e4 * PX;
  const okno = el('div', 'os'), plocha = el('div', 'os-plocha'), hodiny = el('div', 'os-hodiny');
  okno.tabIndex = 0; okno.setAttribute('aria-label', 'Program v čase');
  plocha.style.width = `${STLPEC + x(koniec)}px`;
  hodiny.append(el('span', 'os-roh'));
  for (let t = od; t < koniec; t += HOD / 2) {
    const h = el('span', 'os-cas', fCas.format(t));
    h.style.left = `${STLPEC + x(t)}px`;
    hodiny.append(h);
  }
  plocha.append(hodiny);
  for (const k of mojePoradie()) {
    const riadok = el('div', 'os-riadok'), hlava = el('button', 'os-stanica'), {meno, logo} = stanice[k];
    hlava.type = 'button'; hlava.title = meno; hlava.setAttribute('aria-label', `${meno}, celý deň`);
    if (logo) {
      const i = el('img');
      i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; i.src = logo;
      i.onerror = () => i.replaceWith(meno);
      hlava.append(i);
    } else hlava.append(meno);
    hlava.onclick = () => otvorStanicu(k, den);
    riadok.append(hlava);
    for (const r of podlaStanice[k] ?? []) {
      if (r.do <= od || r.od >= koniec) continue;
      const a = Math.max(r.od, od), b = Math.min(r.do, koniec), bezi = r.od <= teraz && r.do > teraz;
      const blok = el('button', 'os-blok' + (bezi ? ' bezi' : r.do <= teraz ? ' bolo' : ''));
      blok.type = 'button'; blok.title = `${casy(r)} ${r.nazov}`;
      blok.style.left = `${STLPEC + x(a)}px`; blok.style.width = `${Math.max(2, x(b) - x(a) - 3)}px`;
      if (bezi) blok.style.setProperty('--preslo', `${x(teraz) - x(a)}px`);
      const t = el('span', 'os-text');
      t.append(el('b', '', r.nazov), el('small', '', casy(r) + (r.hodn ? ` · ${hviezda(r)}` : '')));
      blok.append(t);
      blok.onclick = () => ukazDetail(r);
      riadok.append(blok);
    }
    plocha.append(riadok);
  }
  if (dnes) { const c = el('i', 'os-teraz'); c.style.left = `${STLPEC + x(teraz)}px`; plocha.append(c); }
  okno.append(plocha);
  ciel.append(okno);
  okno.style.top = `${document.querySelector('header').offsetHeight}px`;
  posun ??= {x: (dnes ? x(teraz) : 15 * 60 * PX) - 25 * PX, y: 0};
  okno.scrollTo(posun.x, posun.y);
  okno.onscroll = () => { posun = {x: okno.scrollLeft, y: okno.scrollTop}; };
}

function vykresliDni(dnes) {
  const pas = $('vyber-dna');
  if (!pas.childElementCount) for (const d of dni) {
    const b = el('button', '', d === dnes ? 'Dnes' : fKratky.format(poludnie(d)).replace(',', ''));
    b.type = 'button'; b.dataset.den = d;
    b.onclick = () => {
      if (d === tvDen(Date.now())) posun = posun && {x: null, y: posun.y};
      if (posun && posun.x === null) posun = {x: (Date.now() - zaciatokDna(d)) / 6e4 * PX - 25 * PX, y: posun.y};
      den = d; kDnesku = true; limit = zalozka === 'tipy' ? TIPOV : NARAZ;
      if (zalozka === 'tipy' || pohlad === 'vecer') scrollTo(0, 0);
      vykresli();
    };
    pas.append(b);
  }
  for (const b of pas.children) {
    const ano = b.dataset.den === den;
    if (ano && b.getAttribute('aria-pressed') !== 'true' || ano && !pas.scrollLeft)
      requestAnimationFrame(() => { pas.scrollLeft = b.offsetLeft - (pas.clientWidth - b.offsetWidth) / 2; });
    b.setAttribute('aria-pressed', ano);
  }
}

/* ---------- Spoločné ---------- */
function vykresli() {
  const hladat = zalozka === 'hladat', tipy = zalozka === 'tipy', program = !hladat && !tipy, ciel = $('vysledky');
  document.querySelectorAll('[data-zalozka]').forEach(b => b.dataset.zalozka === zalozka ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  document.querySelectorAll('[data-pohlad]').forEach(b => b.setAttribute('aria-pressed', b.dataset.pohlad === pohlad));
  $('len-filmy').setAttribute('aria-pressed', lenFilmy); $('vsetko').setAttribute('aria-pressed', !lenFilmy);
  $('nadpis').hidden = hladat; $('hladaj').hidden = !hladat;
  $('volby-hladat').hidden = !hladat; $('volby-program').hidden = !program;
  $('volby-tipy').hidden = !tipy; $('volby-hodn').hidden = program; $('nadpis').textContent = tipy ? 'Najlepšie filmy' : 'Program';
  $('tipy-den').setAttribute('aria-pressed', !lenVecer); $('tipy-vecer').setAttribute('aria-pressed', lenVecer);
  document.querySelectorAll('[data-min]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.min === minHodn));
  $('vyber-dna').hidden = hladat || (program && pohlad === 'teraz');
  $('stanica').hidden = !program || pohlad !== 'den';
  ciel.replaceChildren();
  document.body.classList.toggle('s-osou', program && pohlad === 'os' && moje.size > 0);
  if (!moje.size) { ciel.append(el('p', 'prazdne', 'Nemáš vybranú žiadnu stanicu. Zaklikni si ich hore cez Stanice.')); return; }
  if (hladat) return vykresliHladanie(ciel);
  if (!moje.has(stanica)) stanica = mojePoradie()[0];
  $('stanica').replaceChildren(...mojePoradie().map(k => new Option(stanice[k].meno, k, false, k === stanica)));
  const dnes = tvDen(Date.now());
  if (tipy || pohlad !== 'teraz') vykresliDni(dnes);
  if (tipy) return vykresliTipy(ciel);
  ({os: vykresliOs, teraz: vykresliTeraz, vecer: vykresliVecer, den: vykresliDen})[pohlad](ciel);
  if (pohlad === 'den' && kDnesku && den === dnes) {
    const b = ciel.querySelector('.bezi');
    if (b) { scrollTo(0, Math.max(0, b.offsetTop - document.querySelector('header').offsetHeight - 60)); kDnesku = false; }
  }
}

function ulozStanice() { pamat.uloz('stanice', [...moje]); $('pocet-stanic').textContent = moje.size; }

function vykresliStanice() {
  const q = bezDia($('hladaj-stanicu').value), ciel = $('zoznam-stanic');
  ciel.replaceChildren();
  for (const sk of SKUPINY) {
    const cleny = poradie.filter(k => stanice[k].skupina === sk && bezDia(stanice[k].meno).includes(q));
    if (!cleny.length) continue;
    const vsetky = () => cleny.every(k => moje.has(k)), popis = () => vsetky() ? 'Odznačiť všetky' : 'Označiť všetky';
    const h = el('div', 'skupina'), b = el('button', '', popis());
    b.type = 'button';
    b.onclick = () => { const v = vsetky(); cleny.forEach(k => v ? moje.delete(k) : moje.add(k)); ulozStanice(); vykresliStanice(); };
    h.append(el('h3', '', sk), b);
    ciel.append(h);
    for (const k of cleny) {
      const l = el('label'), i = el('input');
      i.type = 'checkbox'; i.checked = moje.has(k);
      i.onchange = () => { i.checked ? moje.add(k) : moje.delete(k); ulozStanice(); b.textContent = popis(); };
      l.append(i, stanice[k].meno);
      ciel.append(l);
    }
  }
  if (!ciel.childElementCount) ciel.append(el('p', 'prazdne', 'Taká stanica tu nie je.'));
}

async function json(cesta) {
  const r = await fetch(cesta);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

async function nacitajDni(zoznam) {
  const chyby = await Promise.all(zoznam.map(async d => {
    try {
      for (const [st, {p}] of Object.entries(await json(`data/${d}.json`))) if (stanice[st])
        for (const [od, trv, nazov, film, popis, [hodn, imdb, rok, hlasov] = []] of p)
          relacie.push({st, od: od * 6e4, do: (od + trv) * 6e4, nazov, film, hodn, imdb, rok, hlasov, hladaj: bezDia(nazov),
            popis: popis?.length >= 218 ? popis.replace(/\s+\S*$/, '…') : popis});
      return 0;
    } catch { return 1; }
  }));
  relacie.sort((a, b) => a.od - b.od);
  podlaStanice = {};
  for (const r of relacie) (podlaStanice[r.st] ??= []).push(r);
  return chyby.reduce((a, b) => a + b, 0);
}

function zapoj() {
  let cakaj;
  const odznova = () => { limit = zalozka === 'tipy' ? TIPOV : NARAZ; vykresli(); scrollTo(0, 0); };
  $('hladaj').oninput = () => { clearTimeout(cakaj); cakaj = setTimeout(odznova, 120); };
  $('hladaj').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('len-filmy').onclick = () => { lenFilmy = true; pamat.uloz('lenFilmy', true); odznova(); };
  $('vsetko').onclick = () => { lenFilmy = false; pamat.uloz('lenFilmy', false); odznova(); };
  $('tipy-den').onclick = () => { lenVecer = false; pamat.uloz('lenVecer', false); odznova(); };
  $('tipy-vecer').onclick = () => { lenVecer = true; pamat.uloz('lenVecer', true); odznova(); };
  document.querySelectorAll('[data-min]').forEach(b => b.onclick = () => { minHodn = +b.dataset.min; pamat.uloz('minHodn', minHodn); odznova(); });
  document.querySelectorAll('[data-zalozka]').forEach(b => b.onclick = () => { zalozka = b.dataset.zalozka; pamat.uloz('zalozka', zalozka); odznova(); });
  document.querySelectorAll('[data-pohlad]').forEach(b => b.onclick = () => {
    pohlad = b.dataset.pohlad; pamat.uloz('zobrazenie', pohlad); scrollTo(0, 0); kDnesku = true; limit = NARAZ; vykresli(); });
  $('detail-zavri').onclick = () => $('detail').close();
  $('detail').onclick = e => { if (e.target === $('detail')) $('detail').close(); };
  addEventListener('resize', () => { if (document.body.classList.contains('s-osou')) vykresli(); });
  $('stanica').onchange = e => { stanica = e.target.value; pamat.uloz('stanica', stanica); odznova(); };
  $('otvor-stanice').onclick = () => { $('hladaj-stanicu').value = ''; vykresliStanice(); $('stanice').showModal(); };
  $('hladaj-stanicu').oninput = vykresliStanice;
  $('zavri').onclick = () => $('stanice').close();
  $('stanice').onclose = odznova;
  // „Teraz“ sa obnovuje samo; po dlhšej prestávke sa apka načíta nanovo s čerstvým programom.
  const obnov = () => { if (!document.hidden && zalozka === 'program' && (pohlad === 'teraz' || pohlad === 'os') && !document.querySelector('dialog[open]')) vykresli(); };
  setInterval(obnov, 6e4);
  const otvorene = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - otvorene > 6 * HOD) location.reload(); else obnov(); });
}

async function start() {
  $('vysledky').append(el('p', 'prazdne', 'Načítavam program…'));
  let index;
  try { index = await json('data/index.json'); } catch {
    $('vysledky').replaceChildren(el('p', 'prazdne', 'Program sa nepodarilo načítať. Skontroluj internet a otvor apku znova.'));
    return;
  }
  stanice = index.stanice; dni = index.dni;
  const miesto = k => (PRVE.indexOf(k) + 1 || 99) + 100 * SKUPINY.indexOf(stanice[k].skupina);
  poradie = Object.keys(stanice).sort((a, b) => miesto(a) - miesto(b) || stanice[a].meno.localeCompare(stanice[b].meno, 'sk'));
  moje = new Set((pamat.daj('stanice', null) ?? poradie.filter(k => stanice[k].moje)).filter(k => stanice[k]));
  $('pocet-stanic').textContent = moje.size;
  const teraz = Date.now(), dnes = tvDen(teraz);
  den = dni.includes(dnes) ? dnes : dni[dni.length - 1];
  // Najprv dni okolo dneška, aby sa program ukázal hneď, zvyšok sa dotiahne potom.
  const hned = dni.filter(d => Math.abs(Date.parse(d) - Date.parse(dnes)) <= DEN);
  let chyby = await nacitajDni(hned);
  if (zalozka === 'tipy') limit = TIPOV;
  zapoj(); vykresli();
  chyby += await nacitajDni(dni.filter(d => !hned.includes(d)));
  nacitane = true;
  if (!$('stanice').open && (zalozka !== 'program' || pohlad === 'os' || !$('vysledky').querySelector('.polozka, .stanica'))) vykresli();
  const zle = Object.values(index.stav).filter(s => s !== 'ok').length, kedyAkt = new Date(index.aktualizovane);
  $('stav').textContent = `Program aktualizovaný ${fDen.format(kedyAkt)} o ${fCas.format(kedyAkt)}.` +
    (zle ? ' Časť staníc sa naposledy nepodarilo obnoviť.' : '') + (chyby ? ` Nenačítané dni: ${chyby}.` : '');
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'});
