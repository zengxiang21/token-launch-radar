// Token Radar's page: reads window.RADAR (written by main.ts as data.js) and renders three views.
//
//   #/board                the ranked board, with a search, a category and chain filter and a sort
//   #/p/<slug>             one protocol's detail view: every factor, its peers and its farm plan
//   #/live                 the protocols whose token already trades, at the market's own value
//   #/model                the model's four factors, its constants and the peer evidence
//
// No framework, no network: the page only ever reads its own data and its own hash.

const R = window.RADAR;
const rows = R.rows;
const bySlug = new Map(rows.map((r) => [r.slug, r]));

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
};

const usd = (n) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const [div, unit] = a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
  const v = n / div;
  return `$${v.toFixed(v >= 100 || unit === '' ? 0 : v >= 10 ? 1 : 2)}${unit}`;
};
const exactUsd = (n) => (n === null || n === undefined ? '—' : `$${Math.round(n).toLocaleString('en-US')}`);
const pct = (n) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
const pctClass = (n) => (n === null || n === undefined || n === 0 ? 'dim' : n > 0 ? 'up' : 'down');
const age = (days) => {
  if (days === null || days === undefined) return 'unknown';
  if (days < 60) return `${days}d`;
  if (days < 730) return `${Math.round(days / 30.44)}mo`;
  return `${(days / 365).toFixed(1)}y`;
};
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ---- the shell ----

function renderStats() {
  const s = R.summary;
  const items = [
    ['Protocols', s.protocols, 'in the snapshot'],
    ['Watchlist', s.watchlist, 'the floor'],
    ['Pre-token', s.pre_token, 'no token recorded'],
    ['Ranked', s.board, 'on the board'],
    ['Trading', s.live, 'set aside'],
    ['Median mcap/TVL', s.median_multiple.toFixed(2), 'of trading peers'],
  ];
  const dl = $('#stats');
  dl.replaceChildren(
    ...items.map(([k, v, sub]) => {
      const wrap = el('div');
      const dt = el('dt', null, k);
      const dd = el('dd', null, v);
      dd.append(' ', el('small', null, sub));
      wrap.append(dt, dd);
      return wrap;
    }),
  );
  $('#snapshot').textContent = `snapshot ${R.as_of} · DefiLlama`;
  $('#foot-model').textContent = `${R.model_version} · ${R.summary.board} ranked · ${R.peers.length} peer categories`;
}

// ---- the board ----

const state = { q: '', cat: '', chain: '', watch: false, up: false, sort: 'rank' };

function categories() {
  const counts = new Map();
  for (const r of rows) counts.set(r.category ?? 'Uncategorised', (counts.get(r.category ?? 'Uncategorised') ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function chains() {
  const counts = new Map();
  for (const r of rows) for (const c of r.chains) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function fillSelects() {
  const cat = $('#category');
  cat.append(el('option', null, 'All categories'));
  cat.lastChild.value = '';
  for (const [name, n] of categories()) {
    const o = el('option', null, `${name} (${n})`);
    o.value = name;
    cat.append(o);
  }
  const chain = $('#chain');
  chain.append(el('option', null, 'All chains'));
  chain.lastChild.value = '';
  for (const [name, n] of chains().slice(0, 40)) {
    const o = el('option', null, `${name} (${n})`);
    o.value = name;
    chain.append(o);
  }
}

function visible() {
  const q = state.q.trim().toLowerCase();
  const kept = rows.filter((r) => {
    if (state.watch && !r.on_watchlist) return false;
    if (state.up && !(r.change_7d > 0)) return false;
    if (state.cat && (r.category ?? 'Uncategorised') !== state.cat) return false;
    if (state.chain && !r.chains.includes(state.chain)) return false;
    if (!q) return true;
    const hay = `${r.name} ${r.category ?? ''} ${r.chains.join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
  const key = {
    rank: (a, b) => a.rank - b.rank,
    value: (a, b) => a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    growth: (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9),
    age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
    readiness: (a, b) => b.readiness - a.readiness,
    name: (a, b) => a.name.localeCompare(b.name),
  }[state.sort];
  return kept.sort(key);
}

function renderBoard() {
  const list = visible();
  const maxValue = rows.reduce((m, r) => Math.max(m, r.implied_value_usd), 1);
  for (const th of document.querySelectorAll('#view-board th[data-sort]')) {
    th.classList.toggle('sorted', th.dataset.sort === state.sort);
    th.setAttribute('aria-sort', th.dataset.sort === state.sort ? 'descending' : 'none');
  }
  const body = $('#rows');
  body.replaceChildren(
    ...list.map((r) => {
      const tr = el('tr');
      tr.tabIndex = 0;
      tr.addEventListener('click', () => {
        location.hash = `#/p/${r.slug}`;
      });
      tr.append(
        Object.assign(el('td', `num rank${r.rank <= 10 ? ' top' : ''}`, r.rank), {}),
        (() => {
          const td = el('td');
          const who = el('div', 'who');
          const name = el('span', 'name', r.name);
          if (r.on_watchlist) name.prepend(el('i', 'star'));
          who.append(name);
          const chips = el('div', 'chips');
          if (r.category) chips.append(el('span', 'chip cat', r.category));
          for (const c of r.chains.slice(0, 3)) chips.append(el('span', 'chip chain', c));
          if (r.chains.length > 3) chips.append(el('span', 'chip', `+${r.chains.length - 3}`));
          who.append(chips);
          td.append(who);
          return td;
        })(),
        el('td', 'num', usd(r.tvl_usd)),
        el('td', `num ${pctClass(r.change_7d)}`, pct(r.change_7d)),
        el('td', 'num dim', age(r.age_days)),
        (() => {
          const td = el('td', 'num');
          const m = el('div', 'meter');
          const bar = el('div', 'bar');
          const i = el('i');
          i.style.width = `${r.readiness}%`;
          bar.append(i);
          m.append(bar, el('span', null, r.readiness));
          td.append(m);
          return td;
        })(),
        (() => {
          const td = el('td', 'num value-cell');
          const fill = el('i', 'fill');
          fill.style.width = `${Math.max(4, (r.implied_value_usd / maxValue) * 100)}%`;
          td.append(fill, el('span', 'n value', usd(r.implied_value_usd)));
          return td;
        })(),
      );
      return tr;
    }),
  );
  if (list.length === 0) {
    const tr = el('tr');
    const td = el('td', 'empty', 'No protocol matches these filters.');
    td.colSpan = 7;
    tr.append(td);
    body.append(tr);
  }
  $('#count').replaceChildren(el('b', null, list.length), ` of ${rows.length} ranked protocols shown · ${R.summary.watchlist} on the watchlist · all ${R.summary.watchlist} covered`);
}

function syncHash() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.cat) p.set('cat', state.cat);
  if (state.chain) p.set('chain', state.chain);
  if (state.watch) p.set('watch', '1');
  if (state.up) p.set('up', '1');
  if (state.sort !== 'rank') p.set('sort', state.sort);
  const q = p.toString();
  history.replaceState(null, '', `#/board${q ? `?${q}` : ''}`);
}

function readState() {
  const query = (location.hash.split('?')[1] ?? '').split('#')[0];
  const p = new URLSearchParams(query);
  state.q = p.get('q') ?? '';
  state.cat = p.get('cat') ?? '';
  state.chain = p.get('chain') ?? '';
  state.watch = p.get('watch') === '1';
  state.up = p.get('up') === '1';
  state.sort = p.get('sort') ?? 'rank';
  $('#q').value = state.q;
  $('#category').value = state.cat;
  $('#chain').value = state.chain;
  $('#watch').checked = state.watch;
  $('#up').checked = state.up;
  const sel = $('#sort');
  if ([...sel.options].some((o) => o.value === state.sort)) sel.value = state.sort;
}

// ---- the detail view ----

function factorRow(label, value, why, scale) {
  const wrap = el('div', 'factor');
  const track = el('div', 'track');
  const fill = el('i');
  fill.style.width = `${Math.max(2, Math.min(100, (value / scale) * 100))}%`;
  track.append(fill);
  wrap.append(el('span', 'label', label), track, el('span', 'n', `${value.toFixed(2)}×`), el('span', 'why', why));
  return wrap;
}

function renderDetail(slug) {
  const r = bySlug.get(slug);
  const view = $('#view-detail');
  if (!r) {
    view.replaceChildren(el('div', 'empty', `No protocol named ${slug} on the board.`));
    return;
  }
  const peer = R.peers.find((p) => p.category === r.category);
  const head = el('div', 'card head-card');
  head.append(
    (() => {
      const top = el('div', 'head');
      const left = el('div');
      left.append(el('h2', null, r.name));
      const chips = el('div', 'chips');
      chips.append(el('span', 'chip', `rank #${r.rank}`));
      if (r.on_watchlist) chips.append(el('span', 'chip', 'on the watchlist'));
      if (r.category) chips.append(el('span', 'chip cat', r.category));
      for (const c of r.chains.slice(0, 5)) chips.append(el('span', 'chip chain', c));
      if (r.chains.length > 5) chips.append(el('span', 'chip', `+${r.chains.length - 5} chains`));
      left.append(chips);
      const back = el('button', 'back', '← Board');
      back.addEventListener('click', () => {
        location.hash = '#/board';
      });
      top.append(left, back);
      return top;
    })(),
    (() => {
      const hero = el('div', 'hero');
      hero.append(el('span', 'big', exactUsd(r.implied_value_usd)), el('span', 'unit', 'implied launch value'));
      return hero;
    })(),
    (() => {
      const facts = el('dl', 'facts');
      const add = (k, v) => {
        const f = el('div', 'fact');
        f.append(el('dt', null, k), el('dd', null, v));
        facts.append(f);
      };
      add('TVL', exactUsd(r.tvl_usd));
      add('7-day change', pct(r.change_7d));
      add('Tracked since', r.listed_at ?? 'not recorded');
      add('Age', r.age_days === null ? 'unknown' : `${r.age_days.toLocaleString('en-US')} days`);
      add('Launch readiness', `${r.readiness} / 100`);
      add('Chains', String(r.chains.length));
      return facts;
    })(),
  );

  const model = el('div', 'card model-card');
  model.append(el('h3', null, 'Why this value'));
  const breakdown = el('div', 'breakdown');
  breakdown.append(
    factorRow('Peer multiple', r.model.peer_multiple, `${r.category ?? 'Universe'} peers: ${r.model.peer_count} trading protocol${r.model.peer_count === 1 ? '' : 's'}${peer ? `, median mcap/TVL ${peer.median_multiple.toFixed(2)}` : ''}, shrunk toward the universe's ${R.summary.median_multiple.toFixed(2)}`, 2),
    factorRow('Size', r.model.size_multiplier, `TVL against the peer median of ${usd(R.summary.median_tvl)}: the snapshot's own tokens grow sub-linearly with TVL (slope ${R.model.size_slope})`, 2.5),
    factorRow('7-day growth', r.model.growth_multiplier, `change_7d clamped to ${R.model.growth_floor}%..${R.model.growth_cap}%, weighted ${R.model.growth_weight}`, 1.5),
    factorRow('Maturity', r.model.maturity_multiplier, `age up to ${R.model.maturity_days} days, ${R.model.maturity_floor} to ${(R.model.maturity_floor + R.model.maturity_range).toFixed(2)}`, 1.2),
  );
  model.append(breakdown);
  model.append(el('h3', null, 'Peer evidence'));
  const ev = el('p', 'lede');
  ev.textContent = peer
    ? `${peer.count} ${peer.category} protocol${peer.count === 1 ? '' : 's'} record a token; their median market cap is ${peer.median_multiple.toFixed(2)}× TVL, and the model uses ${peer.multiple.toFixed(2)}× after shrinking it toward the universe's ${R.summary.median_multiple.toFixed(2)}×.`
    : `No ${r.category ?? 'matching'} protocol records a token, so the model falls back to the universe's median of ${R.summary.median_multiple.toFixed(2)}×.`;
  model.append(ev);

  const plan = el('div', 'card plan-card');
  plan.append(el('h3', null, 'Farm plan'));
  const ol = el('ol', 'plan');
  for (const step of r.farm_steps) {
    const [, act = step, cost = '', time = ''] = step.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.$/s) ?? [];
    const li = el('li');
    li.append(el('div', 'act', act));
    const meta = el('div', 'meta');
    if (cost) meta.append(el('span', 'cost', cost));
    if (time) meta.append(el('span', 'time', time));
    li.append(meta);
    ol.append(li);
  }
  plan.append(ol);

  const wrap = el('div', 'detail');
  wrap.append(head, model, plan);
  view.replaceChildren(wrap);
}

// ---- the live view ----

function renderLive() {
  const body = $('#live-rows');
  body.replaceChildren(
    ...R.live.map((p) => {
      const tr = el('tr');
      const mult = p.mcap_usd !== null && p.tvl_usd > 0 ? p.mcap_usd / p.tvl_usd : null;
      tr.append(
        el('td', null, p.name),
        el('td', null, p.category ?? '—'),
        el('td', 'num', usd(p.tvl_usd)),
        el('td', 'num', usd(p.mcap_usd)),
        el('td', 'num', mult === null ? '—' : `${mult.toFixed(2)}×`),
        el('td', `num ${pctClass(p.change_7d)}`, pct(p.change_7d)),
      );
      return tr;
    }),
  );
  const aside = $('#aside-rows');
  aside.replaceChildren(
    ...(R.set_aside ?? []).map((p) => {
      const tr = el('tr');
      tr.append(el('td', null, p.name), el('td', null, p.category ?? '—'), el('td', 'num', usd(p.tvl_usd)), el('td', 'dim', p.reason));
      return tr;
    }),
  );
}

// ---- the model view ----

function renderModel() {
  const m = R.model;
  const f = $('#formula');
  f.innerHTML =
    `<span class="term">implied value</span> <span class="op">=</span> tvl ` +
    `<span class="op">×</span> <span class="term">peer</span> ` +
    `<span class="op">×</span> <span class="term">size</span> ` +
    `<span class="op">×</span> <span class="term">growth</span> ` +
    `<span class="op">×</span> <span class="term">maturity</span><br />` +
    `<span class="op">where</span> peer <span class="op">=</span> median(mcap/tvl of its category) shrunk to the universe, ` +
    `size <span class="op">=</span> (tvl / ${usd(R.summary.median_tvl)}<span class="op">)</span><span class="num">^${(m.size_slope - 1).toFixed(2)}</span> clipped ${m.size_floor}..${m.size_cap}, ` +
    `growth <span class="op">=</span> 1 + clamp(7d, ${m.growth_floor}, ${m.growth_cap})/100 × ${m.growth_weight}, ` +
    `maturity <span class="op">=</span> ${m.maturity_floor} + min(age, ${m.maturity_days})/${m.maturity_days} × ${m.maturity_range}`;

  const defs = [
    ['Peer multiple', `The median market cap over TVL of the token-bearing protocols in the same category, each ratio capped at ${R.model.peer_ratio_cap}× and shrunk toward the universe median by n/(n+${R.model.peer_shrink}). A category with many trading protocols speaks for itself; a thin one borrows the universe.`, `shrink ${R.model.peer_shrink}`],
    ['Size', 'The snapshot\'s own tokens grow sub-linearly with TVL (a log-log slope of 0.52 over 128 pairs), so a $2B protocol is not credited the multiple a $50M one trades at. The factor is clipped so no row explodes.', `slope ${m.size_slope}`],
    ['7-day growth', 'The protocol\'s own seven-day TVL change, clamped and weighted: a protocol bleeding TVL is worth less than one growing at the same size.', `weight ${m.growth_weight}`],
    ['Maturity', 'How long DefiLlama has tracked it without a token. Longer running protocols get a small premium: they had time to build the thing a token would sell.', `up to ${(m.maturity_floor + m.maturity_range).toFixed(2)}×`],
  ];
  $('#factors').replaceChildren(
    ...defs.map(([name, text, code]) => {
      const d = el('div', 'f');
      d.append(el('b', null, name), el('p', null, text), el('code', null, code));
      return d;
    }),
  );

  $('#peer-rows').replaceChildren(
    ...R.peers.map((p) => {
      const tr = el('tr');
      tr.append(el('td', null, p.category), el('td', 'num', p.count), el('td', 'num', `${p.median_multiple.toFixed(2)}×`), el('td', 'num value', `${p.multiple.toFixed(2)}×`));
      return tr;
    }),
  );
}

// ---- routing ----

function show(view) {
  for (const section of document.querySelectorAll('.view')) section.hidden = section.id !== `view-${view}`;
  for (const tab of document.querySelectorAll('#tabs a')) tab.classList.toggle('on', tab.dataset.view === view || (view === 'detail' && tab.dataset.view === 'board'));
}

function route() {
  const hash = location.hash || '#/board';
  const [path] = hash.split('?');
  const parts = path.replace(/^#\/?/, '').split('/').filter(Boolean);
  const view = parts[0] ?? 'board';
  if (view === 'p' && parts[1]) {
    show('detail');
    renderDetail(decodeURIComponent(parts[1]));
  } else if (view === 'live') {
    show('live');
  } else if (view === 'model') {
    show('model');
  } else {
    show('board');
    readState();
    renderBoard();
  }
  window.scrollTo(0, 0);
}

function wire() {
  const on = (sel, ev) =>
    $(sel).addEventListener(ev, () => {
      state.q = $('#q').value;
      state.cat = $('#category').value;
      state.chain = $('#chain').value;
      state.watch = $('#watch').checked;
      state.up = $('#up').checked;
      state.sort = $('#sort').value;
      syncHash();
      renderBoard();
    });
  on('#q', 'input');
  on('#category', 'change');
  on('#chain', 'change');
  on('#watch', 'change');
  on('#up', 'change');
  on('#sort', 'change');
  for (const th of document.querySelectorAll('#view-board th[data-sort]')) {
    th.addEventListener('click', () => {
      state.sort = th.dataset.sort;
      const sel = $('#sort');
      if ([...sel.options].some((o) => o.value === state.sort)) sel.value = state.sort;
      syncHash();
      renderBoard();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== $('#q')) {
      e.preventDefault();
      location.hash = '#/board';
      $('#q').focus();
    }
  });
  window.addEventListener('hashchange', route);
}

fillSelects();
renderStats();
renderModel();
renderLive();
wire();
route();
