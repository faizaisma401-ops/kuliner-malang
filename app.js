const P = D.places, N = P.length, MN = Object.keys(D.models), BEST = D.best, STOP = new Set(D.stop);
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const GR = D.groups.map(g => g[0]), f2 = x => (+x).toFixed(2), f3 = x => (+x).toFixed(3);

const TABS = [
  ['kelas', 'Pilih Kelas Menu'],
  ['kata', 'Cari Kata Kunci'],
  ['diet', 'Rekomendasi Diet'],
  ['favorit', 'Favorit & Banding'],
  ['hasil', 'Hasil Perbandingan'],
  ['tentang', 'Tentang']
];

const LS_FAV = 'km_fav_v1';

function loadFav() {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_FAV) || '[]');
    return new Set(Array.isArray(arr) ? arr.filter(i => Number.isInteger(i) && i >= 0 && i < N) : []);
  } catch { return new Set(); }
}

function saveFav(set) {
  try { localStorage.setItem(LS_FAV, JSON.stringify([...set])); } catch {}
}

let S = {
  tab: 'kelas',
  cls: GR[0],
  qName: '',
  sel: null,
  model: BEST,
  k: 5,
  minr: 0,
  same: false,
  mode: 'cos',
  w: 0.7,
  kw: '',
  dietK: 'Rendah Kalori & Sehat',
  dietCls: '',
  fav: loadFav(),
  cmp: [],
  randomPick: null
};

const VI = {};
const vi = m => VI[m] || (VI[m] = new Map(D.models[m].vocab.map((w, i) => [w, i])));

function clean(t) {
  return String(t).toLowerCase()
    .replace(/https?:\/\/\S+|www\.\S+/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/(.)\1{2,}/g, '$1')
    .split(/\s+/)
    .filter(Boolean)
    .map(t => t.length > 5 && t.endsWith('nya') ? t.slice(0, -3) : t)
    .filter(t => t.length >= 2 && !STOP.has(t));
}

function qvec(text, m) {
  const M = D.models[m], V = vi(m), tk = clean(text), g = [...tk];
  if (m.includes('uni+bigram')) for (let i = 0; i < tk.length - 1; i++) g.push(tk[i] + ' ' + tk[i + 1]);
  const tf = new Map();
  g.forEach(x => { const j = V.get(x); if (j !== undefined) tf.set(j, (tf.get(j) || 0) + 1); });
  const q = new Map();
  let n = 0;
  tf.forEach((c, j) => {
    const w = m.startsWith('Count') ? 1 : (1 + Math.log(c)) * M.idf[j];
    q.set(j, w);
    n += w * w;
  });
  n = Math.sqrt(n);
  if (!n) return new Map();
  q.forEach((w, j) => q.set(j, w / n));
  return q;
}

function cosText(text, m) {
  const q = qvec(text, m);
  if (!q.size) return null;
  return D.models[m].rows.map(r => {
    let s = 0;
    for (const [j, v] of r) { const w = q.get(j); if (w) s += w * v; }
    return s;
  });
}

const simRow = (i, m) => {
  const a = D.models[m].sim, o = [];
  for (let j = 0; j < N; j++) o.push(a[i * N + j] / 1e4);
  return o;
};

const rn = b => Math.max(0, Math.min(1, (b - 3) / 2));

function rank(sc, { k, excl = -1, minr = 0, cls = '', w = null }) {
  const mx = Math.max(...sc.filter((_, j) => j !== excl), 1e-9);
  return sc.map((s, j) => ({ j, s, f: w === null ? s : w * (s / mx) + (1 - w) * rn(P[j][4]) }))
    .filter(o => o.j !== excl && P[o.j][4] >= minr && (!cls || P[o.j][1] === cls) && o.s > 0)
    .sort((a, b) => b.f - a.f || a.j - b.j)
    .slice(0, k);
}

const topTerms = i => {
  const m = D.models[BEST];
  return [...m.rows[i]].sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => m.vocab[x[0]]);
};

const maps = n => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(n + ' Malang');
const bar = (v, c = '') => `<div class="bar ${c}"><i style="width:${Math.max(2, Math.min(100, v * 100))}%"></i></div>`;
const sRow = (l, v, t) => `<span class="mu">${l}</span><span style="display:flex;gap:8px;align-items:center">${bar(v)}<b>${t}</b></span>`;
const opts = (arr, cur) => arr.map(a => `<option ${a == cur ? 'selected' : ''}>${esc(a)}</option>`).join('');

function ctl() {
  return `<div class="ctl">
    <label>Model <select onchange="S.model=this.value;draw()">${opts(MN, S.model)}</select></label>
    <label>Top-K <select onchange="S.k=+this.value;draw()">${[3, 5, 10].map(x => `<option ${x == S.k ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label>Rating min <select onchange="S.minr=+this.value;draw()">${[0, 3.5, 4, 4.5].map(x => `<option ${x == S.minr ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
  </div>`;
}

function toggleFav(j) {
  if (S.fav.has(j)) S.fav.delete(j); else S.fav.add(j);
  saveFav(S.fav);
  draw();
}

function toggleCmp(j) {
  const idx = S.cmp.indexOf(j);
  if (idx >= 0) {
    S.cmp.splice(idx, 1);
  } else {
    if (S.cmp.length >= 2) S.cmp.shift();
    S.cmp.push(j);
  }
  draw();
}

function pickRandom(pool) {
  if (!pool.length) return;
  S.randomPick = pool[Math.floor(Math.random() * pool.length)];
  draw();
}

function pairSim(a, b) {
  if (a === null || b === null || a === b) return null;
  return D.models[S.model].sim[a * N + b] / 1e4;
}

function item(j, r, o = {}) {
  const p = P[j];
  const isFav = S.fav.has(j);
  const isCmp = S.cmp.includes(j);
  return `<div class="card place-card">
    <div>
      <div class="row">
        <div class="place-title-wrap">
          ${r ? `<span class="num">${r}</span>` : ''}
          <div>
            <h3>${esc(p[0])}</h3>
            <div class="meta">
              <span class="tag">${esc(p[1])}</span>
              <span class="rating-chip"><span class="star">★</span> ${f2(p[2])} <span class="mu">(${p[3]} ulasan)</span></span>
            </div>
          </div>
        </div>
      </div>
      <div class="sc">
        ${o.rows || ''}
        <span class="mu">Rating Bayesian</span>
        <span style="display:flex;gap:8px;align-items:center">${bar(rn(p[4]), 'g')}<b>${f2(p[4])}</b></span>
      </div>
      <div class="terms"><b>Kata khas ulasan:</b> ${topTerms(j).map(esc).join(', ')}</div>
      ${o.extra || ''}
    </div>
    <div class="card-actions">
      ${o.sim !== false ? `<button class="btn sm" onclick="pick(${j})">Cari mirip</button>` : ''}
      <button class="btn sm ${isFav ? 'saved' : 'sec'}" onclick="toggleFav(${j})">${isFav ? '♥ Tersimpan' : '♡ Simpan'}</button>
      <button class="btn sm ${isCmp ? '' : 'sec'}" onclick="toggleCmp(${j})">${isCmp ? '✓ Banding' : '+ Banding'}</button>
      <a class="btn sm sec" target="_blank" rel="noopener" href="${maps(p[0])}">Peta ↗</a>
    </div>
  </div>`;
}

function renderCards(listHtml) {
  return `<div class="places-grid">${listHtml}</div>`;
}

function compareBanner() {
  if (!S.cmp.length) return '';
  return `<div class="compare-banner">
    <div>
      <b>Perbandingan (${S.cmp.length}/2):</b>
      ${S.cmp.map(i => `<span class="tag">${esc(P[i][0])}</span>`).join(' ')}
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      ${S.cmp.length === 2 ? `<button class="btn sm" onclick="S.tab='favorit';draw()">Lihat Perbandingan</button>` : '<span class="mu">Pilih 1 tempat lagi</span>'}
      <button class="btn sm sec" onclick="S.cmp=[];draw()">Reset</button>
    </div>
  </div>`;
}

function pick(i) {
  S.sel = i;
  S.tab = 'kelas';
  draw();
  scrollTo(0, 0);
}

function vKelas() {
  const L = P.map((_, j) => j)
    .filter(j => P[j][1] === S.cls && (!S.qName.trim() || P[j][0].toLowerCase().includes(S.qName.trim().toLowerCase())))
    .sort((a, b) => P[b][4] - P[a][4]);

  let h = `<h2>1. Pilih kelas menu <button class="btn sm sec" onclick="pickRandom(L)">🎲 Acak tempat</button></h2>
  <div class="chips">${D.groups.map(g => `<button class="chip ${S.cls === g[0] ? 'on' : ''}" onclick="S.cls='${g[0].replace(/'/g, "\\'")}';S.sel=null;S.randomPick=null;draw()">${esc(g[0])} <span style="opacity:.75">(${g[1]})</span></button>`).join('')}</div>
  ${compareBanner()}`;

  if (S.randomPick !== null) {
    h += `<div class="note"><b>Rekomendasi acak:</b> <a href="javascript:void(0)" onclick="pick(${S.randomPick})"><b>${esc(P[S.randomPick][0])}</b></a> (${esc(P[S.randomPick][1])} · Rating Bayesian ${f2(P[S.randomPick][4])}) <button class="btn sm sec" style="margin-left:8px" onclick="S.randomPick=null;draw()">Tutup</button></div>`;
  }

  if (S.sel !== null) {
    const i = S.sel, p = P[i];
    h += `<h2>2. Rekomendasi mirip “${esc(p[0])}”</h2>
    <div class="search-panel">
      ${ctl()}
      <div class="ctl">
        <label><input type="checkbox" ${S.same ? 'checked' : ''} onchange="S.same=this.checked;draw()"> Hanya kelas yang sama (${esc(p[1])})</label>
        <label>Urutkan <select onchange="S.mode=this.value;draw()">
          <option value="cos" ${S.mode == 'cos' ? 'selected' : ''}>Skor kemiripan (cosine)</option>
          <option value="mix" ${S.mode == 'mix' ? 'selected' : ''}>Gabungan kemiripan + rating</option>
        </select></label>
        ${S.mode == 'mix' ? `<label>Bobot kemiripan ${S.w * 100 | 0}% <input type="range" min="0" max="1" step="0.1" value="${S.w}" oninput="S.w=+this.value;draw()"></label>` : ''}
        <button class="btn sm sec" onclick="S.sel=null;draw()">Tutup</button>
      </div>
    </div>`;

    const sc = simRow(i, S.model), r = rank(sc, { k: S.k, excl: i, minr: S.minr, cls: S.same ? p[1] : '', w: S.mode == 'mix' ? S.w : null });
    h += r.length
      ? renderCards(r.map((o, n) => item(o.j, n + 1, { rows: sRow('Cosine similarity', o.s, f3(o.s)) + (S.mode == 'mix' ? sRow('Skor gabungan', o.f, f3(o.f)) : '') })).join(''))
      : '<div class="note">Tidak ada tempat lain dengan filter ini.</div>';
  }

  h += `<h2>${S.sel !== null ? 'Daftar' : '2. Daftar'} tempat kelas ${esc(S.cls)} (${L.length})</h2>
  <div class="search-panel" style="padding:10px 12px">
    <input type="search" value="${esc(S.qName)}" placeholder="Saring nama tempat di kelas ${esc(S.cls)}..." oninput="S.qName=this.value;draw()">
  </div>`;

  h += L.length
    ? renderCards(L.map(j => item(j, 0)).join(''))
    : '<div class="note">Tidak ada tempat yang cocok dengan pencarian nama.</div>';

  return h;
}

function vKata() {
  const ex = ['ayam bakar sambal pedas', 'soto hangat kuah gurih', 'pecel sayur bumbu kacang', 'ikan bakar segar', 'nasi murah porsi banyak'];
  let h = `<h2>Cari menu dengan kata kunci</h2>
  <div class="search-panel">
    <div class="search-row">
      <input type="text" id="kw" value="${esc(S.kw)}" placeholder="mis. ayam bakar sambal pedas" onkeydown="if(event.key=='Enter')goKw()">
      <button class="btn" onclick="goKw()">Cari</button>
    </div>
    <div class="chips">${ex.map(e => `<button class="chip ${S.kw === e ? 'on' : ''}" onclick="S.kw='${e}';draw()">${e}</button>`).join('')}</div>
    ${ctl()}
    ${S.kw ? `<button class="btn sm sec" onclick="S.kw='';draw()">Bersihkan kata kunci</button>` : ''}
  </div>
  ${compareBanner()}`;

  if (S.kw) {
    const sc = cosText(S.kw, S.model);
    if (!sc) {
      h += '<div class="note">Tidak ada kata pada kueri yang dikenali model. Coba kata lain (mis. ayam, sambal, soto).</div>';
    } else {
      const r = rank(sc, { k: S.k, minr: S.minr });
      h += `<h2>Hasil untuk “${esc(S.kw)}”</h2><p class="mu">Kueri dibersihkan: <b>${esc(clean(S.kw).join(' ') || '-')}</b></p>`;
      h += r.length
        ? renderCards(r.map((o, n) => item(o.j, n + 1, { rows: sRow('Cosine similarity', o.s / r[0].s, f3(o.s)) })).join(''))
        : '<div class="note">Tidak ada hasil yang memenuhi batas rating minimum.</div>';
    }
  }
  return h;
}

function goKw() {
  S.kw = $('#kw').value;
  draw();
}

const DIETS = {
  'Rendah Kalori & Sehat': { p: 'sehat sayur sayuran segar fresh healthy salad lalap rebus urap sop', n: 'goreng minyak berminyak krispi kremes', g: { 'Nasi Pecel': 1, 'Ikan & Seafood': .6, 'Lalapan & Sambal': .5, 'Rawon & Soto': .5, 'Gudeg & Bacem': .3 }, t: 'Pilih: sayur/urap, ikan atau ayam bakar, sop bening. Hindari: gorengan, kuah santan, porsi nasi besar.' },
  'Tinggi Protein (Fitness)': { p: 'ayam ikan telur tempe tahu daging lele udang protein bebek', n: 'manis', g: { 'Ikan & Seafood': 1, 'Ayam & Bebek': .8, 'Rawon & Soto': .6, 'Lalapan & Sambal': .6, 'Nasi Madura': .5, 'Masakan Bali': .5 }, t: 'Pilih: dada ayam, ikan, telur, tempe/tahu. Kurangi kulit ayam dan saus manis.' },
  'Rendah Karbo / Keto': { p: 'ikan ayam daging bakar telur sayur lalap udang', n: 'manis gula', g: { 'Ikan & Seafood': 1, 'Ayam & Bebek': .6, 'Lalapan & Sambal': .5, 'Rawon & Soto': .5 }, t: 'Pilih: lauk bakar + lalapan, minta nasi dikurangi atau tanpa nasi. Hindari saus manis dan tepung.' },
  'Vegetarian': { p: 'sayur sayuran tempe tahu urap pecel jamur vegetarian nangka lalap', n: 'ayam daging bebek ikan lele udang seafood bakso', g: { 'Nasi Pecel': 1, 'Gudeg & Bacem': .8, 'Lalapan & Sambal': .4 }, t: 'Pilih: pecel, urap, gudeg nangka, tempe/tahu. Cek sambal/kuah karena bisa memakai terasi atau kaldu hewani.' },
  'Rendah Gula (Diabetes-friendly)': { p: 'sayur ikan bakar rebus segar sehat tempe tahu', n: 'manis gula legit', g: { 'Ikan & Seafood': .8, 'Nasi Pecel': .7, 'Lalapan & Sambal': .6, 'Rawon & Soto': .5, 'Gudeg & Bacem': 0 }, t: 'Pilih: ikan/ayam bakar, sayur, tempe. Hindari menu manis (gudeg, bacem, kecap berlebih) dan minuman manis.' },
  'Ramah Lambung (Tidak Pedas)': { p: 'gurih hangat kuah sop soto rawon bersih lembut', n: 'pedas sambal pedes', g: { 'Rawon & Soto': 1, 'Gudeg & Bacem': .6, 'Nasi & Masakan Rumahan': .6, 'Nasi Madura': .3, 'Lalapan & Sambal': .1 }, t: 'Pilih: soto, rawon, menu berkuah hangat; minta sambal dipisah. Hindari pedas, asam, dan gorengan.' },
  'Rendah Lemak (Hindari Gorengan)': { p: 'bakar rebus sop kuah soto sayur segar', n: 'goreng minyak berminyak krispi kremes', g: { 'Rawon & Soto': .8, 'Nasi Pecel': .7, 'Ikan & Seafood': .6, 'Ayam & Bebek': .2 }, t: 'Pilih: bakar, rebus, atau berkuah bening. Hindari kulit ayam/bebek, kremes, dan gorengan.' },
  'Bulking (Porsi Besar & Murah)': { p: 'kenyang porsi murah jumbo nasi daging ayam', n: '', g: { 'Nasi & Masakan Rumahan': .8, 'Nasi Madura': .7, 'Ayam & Bebek': .6, 'Lalapan & Sambal': .5 }, t: 'Pilih: nasi + lauk protein (ayam, telur, daging) dan tambahan tempe/tahu; perhatikan porsi sayur.' }
};

function vDiet() {
  const d = DIETS[S.dietK];
  let h = `<h2>Rekomendasi sesuai diet</h2>
  <div class="chips">${Object.keys(DIETS).map(k => `<button class="chip ${S.dietK === k ? 'on' : ''}" onclick="S.dietK='${k}';draw()">${k}</button>`).join('')}</div>
  <div class="note"><b>Tips ${esc(S.dietK)}:</b> ${esc(d.t)}</div>
  <div class="ctl">
    <label>Kelas <select onchange="S.dietCls=this.value;draw()"><option value="">Semua kelas</option>${opts(GR, S.dietCls)}</select></label>
    <label>Top-K <select onchange="S.k=+this.value;draw()">${[3, 5, 10].map(x => `<option ${x == S.k ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
  </div>
  ${compareBanner()}`;

  const m = 'TF-IDF (unigram)', cp = cosText(d.p, m) || P.map(_ => 0), cn = d.n ? cosText(d.n, m) || P.map(_ => 0) : P.map(_ => 0);
  const mp = Math.max(...cp, 1e-9), mn = Math.max(...cn, 1e-9);
  const raw = P.map((p, j) => {
    const a = cp[j] / mp, b = cn[j] / mn, g = d.g[p[1]] || 0, r = rn(p[4]);
    return { j, a, b, g, r, s: Math.max(0, .15 + .45 * a - .15 * b + .25 * g + .15 * r) };
  }).filter(o => !S.dietCls || P[o.j][1] === S.dietCls).sort((x, y) => y.s - x.s).slice(0, S.k);

  h += renderCards(raw.map((o, n) => item(o.j, n + 1, {
    rows: sRow('Skor kecocokan diet', o.s, Math.round(o.s * 100) + '/100')
      + sRow('Kemiripan kata sehat/diet', o.a, f2(o.a))
      + sRow('Penalti kata tidak cocok', o.b, f2(o.b))
      + sRow('Kesesuaian kelas menu', o.g, f2(o.g)),
    extra: '<div class="mu" style="margin-top:6px">Perkiraan berdasar ulasan &amp; kelas menu, bukan data gizi.</div>'
  })).join(''));

  return h + `<div class="note">Skor = 0,15 + 0,45·kemiripan kata diet − 0,15·kemiripan kata tidak cocok + 0,25·kesesuaian kelas + 0,15·rating. Bukan saran medis; konsultasikan kebutuhan diet khusus dengan tenaga kesehatan.</div>`;
}

function vFavorit() {
  let h = `<h2>Perbandingan 2 tempat kuliner</h2>`;
  if (S.cmp.length === 2) {
    const [a, b] = S.cmp;
    const sim = pairSim(a, b);
    h += `<div class="note"><b>Cosine similarity (${esc(S.model)}):</b> ${sim !== null ? `<b>${f3(sim)}</b>` : '-'} antar kedua tempat · <button class="btn sm sec" onclick="S.cmp=[];draw()">Kosongkan</button></div>`;
    h += `<div class="compare-grid">${[a, b].map(idx => {
      const p = P[idx];
      return `<div class="card">
        <h3>${esc(p[0])}</h3>
        <div class="meta"><span class="tag">${esc(p[1])}</span><span class="rating-chip"><span class="star">★</span> ${f2(p[2])} (${p[3]} ulasan)</span></div>
        <div class="sc">
          <span class="mu">Rating Bayesian</span>
          <span style="display:flex;gap:8px;align-items:center">${bar(rn(p[4]), 'g')}<b>${f2(p[4])}</b></span>
        </div>
        <div class="terms"><b>Kata khas:</b> ${topTerms(idx).map(esc).join(', ')}</div>
        <div class="card-actions">
          <button class="btn sm" onclick="pick(${idx})">Cari mirip</button>
          <a class="btn sm sec" target="_blank" rel="noopener" href="${maps(p[0])}">Peta ↗</a>
        </div>
      </div>`;
    }).join('')}</div>`;
  } else {
    h += `<div class="note">Pilih <b>+ Banding</b> pada dua tempat kuliner untuk membandingkan rating Bayesian, skor cosine similarity, dan kata khas ulasannya.</div>`;
  }

  const favList = [...S.fav];
  h += `<h2>Tempat favorit tersimpan (${favList.length})</h2>`;
  if (!favList.length) {
    h += `<div class="card"><p class="mu" style="margin:0">Belum ada tempat yang disimpan ke favorit. Klik <b>♡ Simpan</b> pada kartu kuliner manapun.</p></div>`;
  } else {
    h += renderCards(favList.map((j, idx) => item(j, idx + 1)).join(''));
  }
  return h;
}

function vHasil() {
  const K = S.hk || 5, rows = D.summary.filter(r => r.k === K).sort((a, b) => b.ndcg_mean - a.ndcg_mean), mx = Math.max(...rows.map(r => r.ndcg_mean));
  let h = `<h2>Hasil perbandingan model (sesuai hasil program TA)</h2>
  <div class="ctl">
    <label>Nilai K <select onchange="S.hk=+this.value;draw()">${[1, 3, 5, 10].map(x => `<option ${x == K ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <span class="mu">270 tempat berlabel dalam 9 kategori sebagai query</span>
  </div>
  <div class="card scroll"><table>
    <thead><tr><th>Model</th><th>Precision@${K}</th><th>Recall@${K}</th><th>NDCG@${K}</th><th style="width:30%">NDCG</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr class="${i == 0 ? 'best' : ''}"><td>${esc(r.model)}</td><td>${f3(r.precision_mean)} ± ${f3(r.precision_sd)}</td><td>${f3(r.recall_mean)} ± ${f3(r.recall_sd)}</td><td>${f3(r.ndcg_mean)} ± ${f3(r.ndcg_sd)}</td><td>${bar(r.ndcg_mean / mx)}</td></tr>`).join('')}</tbody>
  </table></div>
  <div class="note">Model terbaik: <b>${esc(BEST)}</b>. Uji Friedman (NDCG@5): χ² = ${f3(D.friedman.chi2)}, df = ${D.friedman.df}, p = ${D.friedman.p_value.toExponential(2)}.</div>
  <h2>Uji lanjut Wilcoxon (koreksi Holm)</h2>
  <div class="card scroll"><table>
    <thead><tr><th>Terbaik</th><th>Pembanding</th><th>Selisih</th><th>Cohen dz</th><th>p Holm</th><th>Signifikan</th></tr></thead>
    <tbody>${D.pairwise.map(r => `<tr><td>${esc(r.model_terbaik)}</td><td>${esc(r.pembanding)}</td><td>${f3(r.selisih_mean)}</td><td>${f3(r.cohen_dz)}</td><td>${f3(r.p_holm)}</td><td>${r.signifikan}</td></tr>`).join('')}</tbody>
  </table></div>
  <h2>NDCG@5 per kategori</h2>
  <div class="card scroll"><table>
    <thead><tr><th>Kategori</th><th>n</th><th>${esc(BEST)}</th><th>Acak</th><th style="width:30%"></th></tr></thead>
    <tbody>${D.bycat.map(r => `<tr><td>${esc(r[0])}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${bar(r[2])}</td></tr>`).join('')}</tbody>
  </table></div>
  <h2>Ringkasan dataset</h2>
  <div class="card scroll"><table>
    <thead><tr><th>Kategori</th><th>Tempat</th><th>Ulasan</th><th>Rata-rata rating</th><th>%</th></tr></thead>
    <tbody>${D.groups.map(g => `<tr><td>${esc(g[0])}</td><td>${g[1]}</td><td>${g[2]}</td><td>${g[3]}</td><td>${g[5]}</td></tr>`).join('')}</tbody>
  </table></div>
  <h2>Tahap pra-pemrosesan</h2>
  <div class="card scroll"><table>
    <thead><tr><th>Langkah</th><th>Ulasan</th><th>Tempat</th></tr></thead>
    <tbody>${D.prep.map(r => `<tr><td style="white-space:normal">${esc(r[0])}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody>
  </table></div>`;
  return h;
}

function vTentang() {
  return `<h2>Cara kerja sistem</h2>
  <div class="card"><ol>
    <li><b>Pra-pemrosesan</b>: case folding, hapus URL/angka/simbol, rapikan huruf berulang, hapus stopword (ID+EN), gabungkan ulasan per tempat menjadi satu dokumen.</li>
    <li><b>Ekstraksi fitur</b>: TF-IDF unigram, TF-IDF unigram+bigram (model terbaik), dan Count biner.</li>
    <li><b>Cosine similarity</b>: cos(A,B) = A·B / (‖A‖‖B‖), dihitung antar dokumen tempat (${N} tempat).</li>
    <li><b>Rating Bayesian</b>: (C·μ + n·rata-rata)/(C+n), C = 3, agar tempat dengan sedikit ulasan tidak mendominasi.</li>
    <li><b>Evaluasi</b>: Precision, Recall, NDCG@K dengan kategori menu sebagai ground truth, diuji Friedman + Wilcoxon-Holm.</li>
  </ol></div>
  <h2>Fitur pembeda</h2>
  <div class="card"><ul>
    <li>Pilih tempat berdasarkan <b>kelas menu</b>, saring nama tempat, acak pilihan, lalu cari tempat serupa lengkap dengan nilai cosine, rating, dan skor gabungan.</li>
    <li>Pencarian <b>kata kunci</b> menu dan <b>rekomendasi diet</b> (8 profil) dengan skor kecocokan transparan.</li>
    <li>Simpan <b>favorit</b> &amp; <b>bandingkan 2 tempat</b> berdampingan.</li>
    <li>Halaman <b>hasil perbandingan</b> yang identik dengan keluaran program.</li>
  </ul></div>
  <h2>Aturan kelas menu (dari nama tempat)</h2>
  <div class="card">${Object.entries(D.rules).map(([k, v]) => `<p><b>${esc(k)}</b><br><span class="mu">${esc(v.join(', '))}</span></p>`).join('')}</div>`;
}

const V = { kelas: vKelas, kata: vKata, diet: vDiet, favorit: vFavorit, hasil: vHasil, tentang: vTentang };

function renderStats() {
  const avgBayes = N ? (P.reduce((acc, p) => acc + (+p[4] || 0), 0) / N) : 0;
  $('#stats').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">Total Tempat Kuliner</div>
      <div class="stat-val">${N}</div>
      <div class="stat-sub">${D.groups.length} kategori menu</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Rata-rata Bayesian</div>
      <div class="stat-val">${f2(avgBayes)}</div>
      <div class="stat-sub">Skor rating terkalibrasi</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Model Terbaik</div>
      <div class="stat-val" style="font-size:16px">${esc(BEST)}</div>
      <div class="stat-sub">${MN.length} model dievaluasi</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Favorit Tersimpan</div>
      <div class="stat-val">${S.fav.size}</div>
      <div class="stat-sub">Banding aktif: ${S.cmp.length}/2</div>
    </div>
  `;
}

function draw() {
  $('#top-actions').innerHTML = `
    <button class="pill-btn" onclick="S.tab='favorit';draw()">♥ Favorit <span class="badge">${S.fav.size}</span></button>
    <button class="pill-btn" onclick="S.tab='kata';draw()">🔍 Cari Menu</button>
  `;
  $('#nav').innerHTML = TABS.map(t => `<button class="${S.tab == t[0] ? 'on' : ''}" onclick="S.tab='${t[0]}';draw()">${t[1]}</button>`).join('');
  renderStats();
  $('#app').innerHTML = V[S.tab]();
}

draw();