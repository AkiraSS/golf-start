// スタートメニューのアプリ。Tampermonkey がなくても動く(iPhone のホーム画面のアプリでは拡張機能が動かないため)。
// Tampermonkey のスクリプト(v0.60〜)が動くブラウザでは、スクリプトがこの画面を自分のスタート画面に置き換える。
// 予定は Google ドライブの窓口(Apps Script)から読むだけで、書き込まない。URL・合言葉・予定はこの端末の中だけに置く。
(function () {
  'use strict';
  const APP_NAME = 'Golf Planner', APP_VER = '0.5 test';
  const GORA = 'https://gora.golf.rakuten.co.jp/';
  const K_CFG = 'gs-drive', K_DATA = 'gs-data';
  const WD = '日月火水木金土';
  const app = document.getElementById('app');
  const S = { view: 'home', uid: '', busy: false, err: '' };

  const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((x) => x != null)); return e; };
  const btn = (cls, fn, ...kids) => { const b = h('button', cls, ...kids); b.type = 'button'; if (fn) b.onclick = fn; else b.disabled = true; return b; };
  const p2 = (n) => String(n).padStart(2, '0');

  // ---- 楽天GORA は、スクリプトが入っているブラウザで開く(iPhone=Safari、Android=Edge、Windows=アプリを入れたブラウザ)
  const openGora = (hash) => openUrl(GORA + (hash || ''));
  const MYPAGE = 'https://manager.gora.golf.rakuten.co.jp/?l-id=header-mypage';
  function openUrl(url) {
    const ua = navigator.userAgent;
    const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    if (standalone && (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1))) { location.href = 'x-safari-' + url; return; }
    // Android: Edge が無いときは、今のブラウザで開く
    if (/Android/.test(ua) && !/EdgA\//.test(ua)) { location.href = 'intent://' + url.slice(8) + '#Intent;scheme=https;package=com.microsoft.emmx;S.browser_fallback_url=' + encodeURIComponent(url) + ';end'; return; }
    window.open(url, '_blank', 'noopener');
  }

  // ---- 予定(ドライブの GORA_TrainRecord.json の rsv.items)
  // 取り止めたラウンド(x.cancel)は出さない
  const items = (stopped) => {
    const d = load(K_DATA), it = d && d.items && typeof d.items === 'object' ? d.items : {};
    return Object.entries(it).filter(([, x]) => x && !x.del && !x.cancel === !stopped).map(([uid, x]) => Object.assign({}, x, { uid: uid }))
      .sort((a, b) => ((a.date || '') + (a.start || '')).localeCompare((b.date || '') + (b.start || '')));
  };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
  const ymd = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) : null; };
  const md = (iso) => { const t = ymd(iso); if (t == null) return iso || '日にち未入力'; const d = new Date(t); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' (' + WD[d.getUTCDay()] + ')'; };
  const hm = (t) => String(t || '').replace(/^(\d:)/, '0$1');
  const nameOf = (x) => String(x.name || x.cid || '').replace(/\s*[(（]\s*旧\s*[:：]?[^()（）]*[)）]/g, '').trim();
  const BUS = { '完了': ['バス予約 完了', 'ok'], '不要': ['バス予約 不要', ''], '未了': ['バス予約 未了', 'ng'] };
  function goText(x) {
    const g = x.go || {}, mode = goMode(x);
    return isTrain(mode) ? ((x.train && x.train.label) || '未検索') + (mode === 'traincar' ? ' → 車' : '') : mode === 'walkcar' ? ['車', hm(g.ride), g.place, g.text].filter(Boolean).join(' ') : g.text || '未入力';
  }
  // 一覧の1件。下に [詳細][修正][天気]
  function card(x) {
    const mode = goMode(x), go = goText(x), c = x.cancel;
    const bv = x.brsv && x.brsv.s, bs = !c && mode === 'bus' ? BUS[bv] || [BRSV[bv] ? 'バス予約: ' + BRSV[bv] : 'バス予約 要確認', ''] : null;
    return h('div', 'next',
      h('div', 'title', h('span', '', (c ? (x.date || '').slice(0, 4) + '/' : '') + md(x.date) + ' ' + hm(x.start)), h('span', '', nameOf(x))),
      c ? h('div', 'detail', cancelText(x)) : h('div', 'detail', '行き ' + go),
      !c && mode === 'bus' && x.bus && x.bus.dep ? h('div', 'detail', 'バス ' + hm(x.bus.dep) + (x.bus.st ? ' ' + x.bus.st + '駅' : '')) : null,
      bs ? h('div', 'detail ' + bs[1], bs[0]) : null,
      threeBtns(x));
  }
  const cancelText = (x) => ['理由: ' + ((x.cancel && x.cancel.why) || '未入力'), x.cancel && x.cancel.memo, x.cancel && x.cancel.fee ? '取消料: ' + x.cancel.fee : ''].filter(Boolean).join('\n');
  // Windows では簡略版を飛ばして、スクリプトの当日詳細(ブラウザ)を直接開く。圏外のときはアプリの中で見る
  const openDay = (x) => (/Windows/.test(navigator.userAgent) && navigator.onLine ? openGora('#ga-rv=' + encodeURIComponent(x.uid)) : goView('day', x.uid));
  // 修正はアプリではできないので、ブラウザのスクリプトの当日詳細を開く。終了・取止の天気は押せない
  function threeBtns(x) {
    const wx = x.cid && !x.cancel && (x.date || '') >= today() ? () => openGora(wxHash(x)) : null;
    return h('div', 'three', btn('', () => openDay(x), '詳細'), btn('', () => openGora('#ga-rv=' + encodeURIComponent(x.uid)), '修正'), btn('', wx, svg('wx'), h('span', '', '天気')));
  }
  const wxHash = (x) => '#ga-wx=' + encodeURIComponent(x.cid || '') + '_' + String(x.date || '').replace(/-/g, '') + '_' + String(x.start || '').replace(':', '');

  // ---- 当日詳細(見るだけ)。項目と計算はスクリプトの当日詳細(src/reserved/reserved.js)に合わせる。
  // GolfVisitDB から出す項目(取消料・練習場・バスの着時刻・電話など)はここには無い
  const MODES = { bus: '電車+バス', taxi: '電車+TAXI', traincar: '電車→車', walkcar: '徒歩→車', cartrain: '車→電車', carwalk: '車→徒歩', oth: 'その他' };
  const goMode = (x) => { const m = (x.go && x.go.m) || 'bus'; return m === 'car' ? 'walkcar' : m; }; // 前の版の「車」は、行きは「徒歩→車」、帰りは「車→徒歩」
  const backMode = (x) => { const m = (x.back && x.back.m) || 'bus'; return m === 'car' ? 'carwalk' : m; };
  const BRSV = { '完了': '予約 完了', '未了': '予約 未了', '幹事': '幹事 予約', '不要': '予約 不要', '車': '車 利用', 'TAXI': 'TAXI 利用' };
  const LUNCH = { '付き': '◯', '別途': '✕', '不明': '？' };
  const FEES = [['b', '基準額', 1], ['p', '人数割増', 1], ['l', 'ロッカー', 1], ['h', '昼飯割増', 1], ['r', '練習場', 1], ['c', 'カート', 1], ['k', 'クーポン割引', -1], ['t', 'ポイント割引', -1], ['x', 'その他増額', 1], ['y', 'その他減額', -1]]; // 練習場 r = 数 rn × 単価 ru
  const num = (v) => parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10) || 0;
  const yen = (n) => '￥' + n.toLocaleString('ja-JP');
  const noPref = (t) => String(t || '').replace(/[(（](?:北海道|東京都|京都府|大阪府|[^()（）]{2,3}県)[)）]/g, '');
  const isTrain = (m) => m === 'bus' || m === 'taxi' || m === 'traincar' || m === 'cartrain';
  // プレー代の行 [見出し(2人合計・氏名), 内訳]
  function feeRows(x) {
    if (!x.fee) return num(x.cost) ? [['', yen(num(x.cost))]] : [];
    const val = (o, k) => (k === 'r' ? num((o || {}).rn) * num((o || {}).ru) : num((o || {})[k]));
    const sum = (o) => FEES.reduce((n, f) => n + val(o, f[0]) * f[2], 0);
    const memo = (o, k) => String((k === 'x' && o.xm) || (k === 'y' && o.ym) || '');
    const name = (o, i) => (o && o.n != null ? o.n : String((((load(K_DATA) || {}).names || {}).v || [])[i] || ''));
    const one = (o) => {
      const ps = FEES.filter((f) => val(o, f[0]) || memo(o, f[0]));
      return yen(sum(o)) + (ps.length > 1 || (ps.length === 1 && ps[0][0] !== 'b') ? ' = ' + ps.map((f, i) => (f[2] < 0 ? (i ? ' − ' : '−') : (i ? ' + ' : '')) + f[1] + ' ' + (f[0] === 'r' ? num(o.rn) + '×' + yen(num(o.ru)) : yen(num(o[f[0]]))) + (memo(o, f[0]) ? '(' + memo(o, f[0]) + ')' : '')).join('') : '');
    };
    const all = Math.max(0, sum(x.fee) + sum(x.fee2));
    if (!all) return [];
    if (!x.fee2) return [[name(x.fee, 0), one(x.fee)]];
    return [['2人合計', yen(all)], [name(x.fee, 0) || '1人目', one(x.fee)], [name(x.fee2, 1) || '2人目', one(x.fee2)]];
  }
  function feeKv(x) {
    const rows = feeRows(x);
    if (!rows.length) return null;
    const list = h('span', rows.length > 1 || rows[0][0] ? 'fees' : '', ...rows.reduce((o, r) => o.concat(rows.length > 1 || r[0] ? [h('b', '', r[0])] : [], [h('i', '', r[1])]), []));
    return h('div', 'kv', h('span', '', 'プレー代'), list);
  }
  // 出発までの予定と乗換の表。分数と行き方の選び方はスクリプトの src/reserved/prep.js に合わせる
  const walk = (n, to) => ['徒歩 ' + n + '分', n, to], wait = (to) => ['⌛️ 5分', 5, to];
  const WAYS = {
    tsuki: ['月島駅：徒歩移動', [walk(15, '月島駅 到着'), wait('')]],
    tokyo: ['東京駅：タクシー移動', [walk(5, 'タクシー乗場 到着'), wait('タクシー 乗車'), ['乗車 15分', 15, 'タクシー 到着'], walk(10, 'ホーム 到着'), wait('')]],
    keiyo: ['東京駅(京葉線・わかしお)：有楽町線移動', [walk(15, '月島駅 到着'), wait('電車 乗車(月島)'), ['🚃 5分', 5, '有楽町線：有楽町駅 到着'], walk(15, '京葉線 ホーム 到着'), wait('')]],
    takara: ['宝町駅(都営浅草線)：タクシー移動', [walk(5, 'タクシー乗場 到着'), wait('タクシー 乗車'), ['乗車 10分', 10, 'タクシー 到着'], walk(5, 'ホーム 到着'), wait('')]],
  };
  // 車を使う行き帰り(スクリプトの src/reserved/move.js の rvCarPrep・rvBackPrep に合わせる)
  const has = (v) => v != null && v !== '';
  const minV = (v, def) => (has(v) ? num(v) : def);
  const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const clock = (timed) => (n) => (timed ? p2(Math.floor(((n + 2880) % 1440) / 60)) + ':' + p2((n + 2880) % 60) : Math.floor(n / 60) + ':' + p2(n % 60));
  const trainOf = (t) => /^\s*(\d{1,2}:\d{2})\s*([^→]+)→\s*(\d{1,2}:\d{2})\s*(.*)$/.exec(String((t && t.label) || ''));
  const eki = (s) => { s = noPref(s).trim(); return !s || /駅$/.test(s) ? s : s + '駅'; };
  const bar = (text) => ['', '｜', text];
  const placeRow = (t, text, place, url) => (place ? [t, text, place, 'pl', url] : [t, text]);
  const mapPoint = (u) => { const q = /[?&]query=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/.exec(u || ''); const m = q || /!3d(-?[\d.]+)!4d(-?[\d.]+)/.exec(u || '') || /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(u || ''); return m ? m[1] + ',' + m[2] : ''; };
  const placeUrl = (o) => (/^https:/.test((o && o.placeUrl) || '') ? o.placeUrl : o && o.place ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(o.place) : '');
  const memoRows = (text) => (String(text || '').trim() ? [['', '｜', '📝 ' + String(text).trim(), 'memo']] : []);
  const walkUrl = (from, o) => { const to = mapPoint(o && o.placeUrl) || String((o && o.place) || ''); return from && to ? 'https://www.google.com/maps/dir/?' + new URLSearchParams({ api: '1', travelmode: 'walking', origin: from, destination: to }).toString() : ''; };
  function carPrep(x) {
    const g = x.go || {}, gm = goMode(x);
    const wk = minV(g.walk, 10), wk2 = minV(g.walk2, 5), wt = minV(g.wait, 5), drive = num(g.drive), dep = toMin(g.ride), place = g.place || '';
    const ready = num((x.prep || {}).r) || 20;
    const d = gm === 'traincar' ? trainOf(x.train) : null;
    const timed = gm === 'walkcar' ? dep != null : !!d;
    const time = clock(timed);
    let t = !timed ? 0 : gm === 'walkcar' ? dep - wt - wk - ready : toMin(d[1]) - 5 - wk - ready;
    const res = { timed: timed, wake: time(t), leave: time(t + ready), walkSum: (gm === 'walkcar' ? '乗車場所' : '駅') + 'まで徒歩 ' + wk + '分', name: MODES[gm], ready: ready, list: [], after: [] };
    const L = res.list;
    L.push([time(t), '起床'], bar('自宅での準備 ' + ready + '分'));
    t += ready;
    L.push([time(t), '自宅 出発'], bar('徒歩 ' + wk + '分').concat(gm === 'walkcar' ? [walkUrl('自宅', g)] : []));
    t += wk;
    const car = (out, from) => { out.push([time(from), '車で出発'], bar('🚗 車移動 ' + (drive ? drive + '分' : '未入力'))); if (drive) out.push([time(from + drive), 'ゴルフ場 到着']); };
    if (gm === 'walkcar') {
      L.push(placeRow(time(t), '乗車場所 到着', place, placeUrl(g)), ...memoRows(g.placeMemo), bar('⌛️ 待時間 ' + wt + '分'));
      car(L, t + wt);
      return res;
    }
    const rows = !!(x.train && x.train.rows && x.train.rows.length);
    L.push([time(t), (d ? eki(d[2]) : '駅') + ' 到着'], bar('⌛️ 5分'));
    if (!d) { L.push([time(t + 5), '電車 乗車']); return res; }
    if (!rows) { L.push([time(toMin(d[1])), eki(d[2]) + ' 電車 乗車']); res.after.push([time(toMin(d[3])), eki(d[4]) + ' 到着']); }
    const at = toMin(d[3]) + wk2, go = dep != null ? dep : at + wt, late = Math.max(0, at - go);
    const exit = String(g.from || '').trim();
    res.after.push(bar((exit ? exit + ' から ' : '') + '徒歩 ' + wk2 + '分').concat(walkUrl(mapPoint(g.fromUrl) || exit || eki(d[4]) || eki(g.to), g)), ...memoRows(g.fromMemo), placeRow(time(at), '乗車場所 到着', place, placeUrl(g)), ...memoRows(g.placeMemo), bar(late ? '⚠️ 車の出発に ' + late + '分 間に合いません' : '⌛️ 待時間 ' + (go - at) + '分'));
    car(res.after, go);
    return res;
  }
  function backRows(x) {
    const g = x.back || {}, bm = backMode(x), s = toMin(x.start);
    const out = toMin(g.out ? g.out : s != null ? clock(true)(s + 7 * 60) : ''); // 初期値 = ラウンド終了(スタート+6時間)の1時間後
    const drive = num(g.drive), wk = minV(g.walk, 5), wt = minV(g.wait, 5), hm2 = minV(g.home, 10);
    const timed = out != null, time = clock(timed);
    let t = timed ? out : 0;
    const L = [[time(t), 'ゴルフ場 出発'], bar('🚗 車移動 ' + (drive ? drive + '分' : '未入力'))];
    t += drive;
    L.push(placeRow(time(t), '降車場所 降車', g.place, placeUrl(g)), ...memoRows(g.placeMemo));
    const home = (from) => L.push(bar('徒歩 ' + hm2 + '分'), [time(from + hm2), '自宅 到着']);
    if (bm === 'carwalk') { home(t); return L; }
    const d = trainOf(x.ret), st = eki((d && d[2]) || g.st || '');
    L.push(bar('徒歩 ' + wk + '分'));
    t += wk;
    L.push([time(t), (st || '駅') + ' 到着']);
    if (!d) { L.push(bar('⌛️ 待ち時間 ' + wt + '分'), [time(t + wt), '電車 乗車']); return L; }
    const gap = timed ? toMin(d[1]) - t : wt;
    L.push(bar(gap < 0 ? '⚠️ 電車に ' + (-gap) + '分 間に合いません' : '⌛️ 待ち時間 ' + gap + '分'));
    const rows = x.ret.rows && x.ret.rows.length ? x.ret.rows : [[time(toMin(d[1])), st + ' 電車 乗車'], [time(toMin(d[3])), eki(d[4]) + ' 到着']];
    rows.forEach((r) => L.push(r));
    home(toMin(d[3]));
    return L;
  }
  function prep(x) {
    const gm = goMode(x);
    if (gm === 'walkcar' || gm === 'traincar') return carPrep(x);
    const p = x.prep || {}, train = isTrain(gm);
    const m = train ? /^\s*(\d{1,2}):(\d{2})\s*([^→]+)→/.exec((x.train && x.train.label) || '') : null;
    let way = p.w || '';
    if (!way && m) {
      const st = m[3].replace(/[(（].*$/, '').trim(), line = String((x.train.rows && x.train.rows[0] && x.train.rows[0][3]) || '');
      way = st === '月島' ? 'tsuki' : st === '宝町' ? 'takara' : st === '東京' ? (/京葉|わかしお/.test(line) ? 'keiyo' : 'tokyo') : '';
    }
    if (way === 'other') return { memo: p.memo || '' };
    const w = train && WAYS[way];
    if (!w) return null;
    const ready = num(p.r) || 20;
    const steps = [['準備 ' + ready + '分', ready, '自宅 出発']].concat(w[1]);
    let t = m ? +m[1] * 60 + +m[2] - steps.reduce((n, s) => n + s[1], 0) : 0;
    const time = (n) => (m ? p2(Math.floor(((n + 1440) % 1440) / 60)) + ':' + p2((n + 1440) % 60) : Math.floor(n / 60) + ':' + p2(n % 60));
    const res = { timed: !!m, wake: time(t), leave: time(t + ready), walk: w[1][0][0], name: w[0], ready: ready, list: [[time(t), '起床']] };
    steps.forEach((s) => { res.list.push(['', '｜', s[0]]); t += s[1]; if (s[2]) res.list.push([time(t), s[2]]); });
    if (!m) res.list.push([time(t), '電車 乗車']);
    return res;
  }
  // 行は [時刻, 駅, 番線, 路線, 号車]。路線・号車は駅の下の行に出して、スマホの幅に収める
  // 予定の行は [時刻, 予定]・[時刻, 予定, 場所の名前, 'pl'] と ['', '｜', 説明]。時刻は HH:MM にそろえ、｜ は時刻の : の下に置く
  function table(rows) {
    const td = (c, v, span) => { const e = h('td', c, noPref(v)); if (span) e.colSpan = span; return e; };
    const tm = (v) => h('td', 't', h('span', 'tm', String(v || '').replace(/^(\d):/, '0$1:')));
    let line = '', pos = '';
    return h('table', 'tl', ...rows.map((r) => {
      if (r.length === 2) return h('tr', '', tm(r[0]), td('s', r[1], 2));
      const link = (c, url, text) => { const a = h('a', c, text); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a; };
      if (r[3] === 'pl') { const e = h('td', 's', r[1], link('pl', r[4], '🗺 ' + r[2])); e.colSpan = 2; return h('tr', '', tm(r[0]), e); }
      if (r[1] === '⇩') return h('tr', 'g', tm(''), td('', [r[1], r[2]].join(' '), 2));
      if (r[1] === '｜' && r[3] === 'memo') { const e = h('td', 'gap', h('span', 'note', r[2])); e.colSpan = 2; return h('tr', 'g', tm('｜'), e); }
      if (r[1] === '｜' && r[2]) { const e = td('gap', r[2], 2); if (r[3]) e.append(link('way', r[3], '🚶 ルートを地図で見る')); return h('tr', 'g', tm('｜'), e); }
      if (r[1] === '｜') return h('tr', 'g', tm('｜'), td('', [line, r[3]].filter((v) => v).join(' ') + (pos ? '\n' + pos : ''), 2));
      line = r[3] || ''; pos = r[4] || '';
      return h('tr', '', tm(r[0]), td('s', r[1]), td('', r[2]));
    }));
  }
  function day() {
    const x = items().concat(items(true)).find((y) => y.uid === S.uid);
    const bar = h('div', 'btns', btn('', back, '← 戻る'));
    if (!x) return [bar, h('h2', '', '📅 当日詳細'), h('div', 'detail', 'この予定は見つかりません。')];
    const kv = (k, v) => (v ? h('div', 'kv', h('span', '', k), h('span', '', v)) : null);
    const g = x.go || {}, b = x.back || {}, gm = goMode(x), bm = backMode(x);
    const mode = (m, o) => (MODES[m] || '') + (m !== 'bus' && o.text ? ' : ' + o.text : '');
    const train = (lab, t, noDt) => (!t ? [kv(lab, '未検索')] : [kv(lab, noPref(t.sum || t.label)),
      !noDt && t.rows && t.rows.length ? h('details', '', h('summary', '', '乗換の詳細'), table(t.rows)) : null]);
    const pp = prep(x), joined = !!(pp && pp.timed && isTrain(gm) && x.train && x.train.rows && x.train.rows.length);
    const prepEls = !pp ? [] : !pp.list ? [kv('出発まで', pp.memo)] : [h('div', 'prep', h('b', '', '⏰ 出発までの予定'),
      h('div', 'psum', pp.timed ? ['起床 ' + pp.wake, '自宅出発 ' + pp.leave, pp.walkSum || '駅まで' + pp.walk].join(' ／ ') : (gm === 'walkcar' ? '車の出発時間を入れると時刻になります' : '行きの電車を選ぶと時刻になります') + '(起床を 0:00 とした経過時間)'),
      h('div', 'pway', pp.name + ' ・ 準備 ' + pp.ready + '分'), table(pp.list.concat(joined ? x.train.rows : [], pp.after || [])))];
    const bus = (o) => (o && o.dep ? hm(o.dep) + ' ' : '');
    const f1 = isTrain(gm) && x.train ? +x.train.fare || 0 : 0, f2 = isTrain(bm) && x.ret ? +x.ret.fare || 0 : 0;
    const rs = x.brsv || {};
    return [bar, h('div', 'next',
      h('div', 'label', x.cancel ? '当日詳細(取り止め)' : '当日詳細'), h('div', 'title', nameOf(x)), x.pref ? h('div', 'detail', x.pref) : null,
      h('hr'),
      x.cancel ? h('div', 'detail', cancelText(x)) : null,
      kv('日時', [x.date ? x.date.slice(0, 4) + '/' + md(x.date) : '', hm(x.start), x.hole].filter(Boolean).join(' ')),
      kv('予約先', x.rsite), kv('参加者', x.members), feeKv(x), kv('昼食', x.lunch ? x.lunch + ' ' + (LUNCH[x.lunch] || '') : ''),
      gm === 'bus' ? kv('バス予約', [BRSV[rs.s] || rs.s || '要確認', rs.note].filter(Boolean).join(' ・ ')) : null, kv('メモ', x.memo),
      h('hr'), kv('行きの交通', mode(gm, g)), ...(isTrain(gm) ? train('行きの電車', x.train, joined) : []), ...prepEls,
      gm === 'bus' ? kv('行きのバス', x.bus && x.bus.dep ? bus(x.bus) + x.bus.st + '駅' + (x.bus.bd ? '(' + x.bus.bd + ')' : '') + ' → クラブハウス' : '未選択') : null,
      h('hr'), kv('帰りの交通', mode(bm, b)),
      bm === 'bus' ? kv('帰りのバス', x.rbus && x.rbus.dep ? bus(x.rbus) + 'クラブハウス → ' + x.rbus.st + '駅' : '未選択') : null, ...(isTrain(bm) ? train('帰りの電車', x.ret, bm === 'cartrain') : []),
      bm === 'cartrain' || bm === 'carwalk' ? h('div', 'prep', h('b', '', '🚗 帰りの予定'), table(backRows(x))) : null,
      f1 || f2 ? h('hr') : null, f1 || f2 ? kv('交通費', yen(f1 + f2) + (f1 && f2 ? ' 往復' : ' 片道')) : null)];
  }

  // 空き容量が足りないときにブラウザがこのページの保存(G.Drive 設定)を消さないように頼む
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* 無視 */ }

  async function sync() {
    const c = load(K_CFG);
    if (!c || S.busy) return;
    S.busy = true; S.err = ''; paintSync();
    const ab = new AbortController(), t = setTimeout(() => ab.abort(), 30000);
    try {
      const r = await fetch(c.url, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: c.key, action: 'load', data: null }), signal: ab.signal });
      const j = await r.json();
      if (!j || !j.ok) throw new Error((j && j.err) || '返事の形が違います');
      // ドライブのファイルのうち、予定だけを端末に残す(電車の設定やルート記録は使わない)
      const it = (j.data && j.data.rsv && j.data.rsv.items) || {};
      if (!save(K_DATA, { at: Date.now(), items: it, names: (j.data && j.data.rsv && j.data.rsv.names) || null })) throw new Error('端末に保存できません');
    } catch (e) {
      S.err = e.name === 'AbortError' ? '時間切れ' : e instanceof TypeError ? '通信エラー' : e instanceof SyntaxError ? '返事を読めません(URL と公開設定を確かめてください)' : e.message;
    } finally { clearTimeout(t); }
    S.busy = false;
    if (S.view === 'set') paintSync(); else paint(); // 入力中の設定画面は作り直さない
  }
  const syncText = () => {
    if (!load(K_CFG)) return 'G.Drive : 未設定';
    if (S.busy) return 'G.Drive : 読み込み中…';
    const d = load(K_DATA), x = d && d.at ? new Date(d.at) : null;
    const at = x ? '読込 ' + (x.getMonth() + 1) + '/' + x.getDate() + ' (' + WD[x.getDay()] + ') ' + p2(x.getHours()) + ':' + p2(x.getMinutes()) : '';
    return S.err ? '⚠ G.Drive : ' + S.err + (at ? '(表示は ' + at + ' のもの)' : '') : 'G.Drive : ' + (at || '未読込');
  };
  const dateTime = (t) => { const x = new Date(t); return x.getFullYear() + '/' + p2(x.getMonth() + 1) + '/' + p2(x.getDate()) + ' ' + p2(x.getHours()) + ':' + p2(x.getMinutes()); };
  // メニューの「予定同期」の下の1行: 未設定・通信中・エラー・最終の日時
  function paintAsy(e) {
    const d = load(K_DATA), ng = !load(K_CFG) || (!S.busy && !!S.err);
    e.textContent = !load(K_CFG) ? '未設定' : S.busy ? '通信中…' : S.err ? '⚠ ' + S.err : d && d.at ? dateTime(d.at) : '未読込';
    e.classList.toggle('ng', ng);
  }
  const paintSync = () => {
    const e = app.querySelector('.sync'), a = app.querySelector('.ga-asy');
    if (e) { e.textContent = syncText(); e.classList.toggle('err', !!S.err); }
    if (a) paintAsy(a);
  };

  // 画面の移動を履歴に入れ、Android の「戻る」で1つ前の画面に戻れるようにする
  const show = (v, uid) => { S.view = v; S.uid = uid || ''; paint(); scrollTo(0, 0); };
  function goView(v, uid) { history.pushState({ gs: v, uid: uid || '' }, ''); show(v, uid); }
  const back = () => history.back();
  // ---- メニュー。見た目と並びはスクリプトのスタート画面(src/start/start_view.js)に合わせる
  const ST_IC = {
    wx: '<path d="M11 18H7a4.5 4.5 0 0 1-.3-9 6 6 0 0 1 11.4 0"/><circle cx="17" cy="15" r="3.8"/><path d="M19.8 17.8 23 21"/>',
    doc: '<path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM14.5 2v6H20M8 12h8M8 15.5h8M8 19h5"/>',
    past: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    my: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6"/>',
    score: '<path d="M5 20v-7M12 20V4M19 20V9" stroke-width="4"/>',
    memo: '<path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3"/>',
    db: '<ellipse cx="10" cy="5" rx="7" ry="2.8"/><path d="M3 5v12c0 1.5 3 2.8 7 2.8M3 11c0 1.5 3 2.8 7 2.8s7-1.3 7-2.8V5M18.5 13v8M15.5 18.5l3 3 3-3"/>',
    sync: '<path d="M20 11V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h5M3 9h17M8 2v4M15 2v4M13.5 17a4 4 0 0 1 7-2.5M21 12.5v2.5h-2.5M21.5 17.5a4 4 0 0 1-7 2.5M14 22v-2.5h2.5"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7" stroke-width="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  };
  const svg = (k) => { const e = h('span', 'ga-aic ga-aic-' + k); e.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ST_IC[k] + '</svg>'; return e; };
  const named = (b, label) => { b.title = label; b.setAttribute('aria-label', label); return b; };
  const txt = (tag, text, cls) => h(tag, cls || '', text);
  const day2 = (x) => (ymd(x.date) == null ? '日にち未入力 ' : md(x.date).replace(' ', '') + ' ') + hm(x.start);
  // 次の予定の欄。later = その後の3件(②③④。幅が広いときだけ出す)
  function nextBlock(x, later) {
    const mode = goMode(x), n = Math.round((ymd(x.date) - ymd(today())) / 864e5);
    const bv = x.brsv && x.brsv.s, bus = x.bus && x.bus.dep ? hm(x.bus.dep) + (x.bus.st ? ' ' + x.bus.st + '駅' : '') : '';
    const go = goText(x), head = isTrain(mode) ? '🚃 ' + go : mode === 'walkcar' ? go.replace(/^車/, '🚗') : go;
    const open = () => openDay(x);
    const num = (i) => txt('i', String(i), 'ga-akn');
    const pill = (icon, label, fn) => named(btn('ga-apl', fn, svg(icon), txt('i', '›')), label);
    return [
      h('div', 'ga-ant',
        h('div', 'ga-and', num(1), txt('b', day2(x)), txt('small', n ? 'あと' + n + '日' : '今日')),
        x.cid ? pill('wx', '天気', () => openGora(wxHash(x))) : h('span', ''),
        btn('ga-ann', open, txt('span', nameOf(x))),
        pill('doc', '当日詳細', open)),
      h('div', 'ga-ago',
        h('div', '', head),
        mode === 'bus' ? h('div', '', txt('span', '🚌' + (bus ? ' ' + bus : '')), txt('b', BRSV[bv] || '予約 要確認', bv === '未了' ? 'ng' : '')) : null),
      later.length ? h('div', 'ga-anxs', ...later.map((y, i) => btn('ga-anx', () => goView('day', y.uid), num(i + 2), txt('b', day2(y)), txt('em', nameOf(y)), txt('i', '›')))) : null,
    ];
  }
  function home() {
    const all = items(), up = all.filter((x) => (x.date || '') >= today()), nPast = all.length - up.length, nStop = items(true).length;
    const item = (icon, label, count, fn, cls) => btn(cls || '', fn, svg(icon), txt('span', label), count == null ? null : txt('small', String(count)));
    const soon = (icon, label) => btn('ga-apr', null, svg(icon), txt('span', label), txt('em', '準備中'), txt('i', '›'));
    const sec = (cls, title, ...kids) => h('section', cls, title ? txt('h2', title) : null, ...kids);
    const my = h('a', 'ga-amy', svg('my'), txt('span', 'My Page'));
    my.href = MYPAGE; my.target = '_blank'; my.rel = 'noopener';
    my.onclick = (e) => { e.preventDefault(); openUrl(MYPAGE); };
    const asy = h('p', 'ga-asy');
    paintAsy(asy);
    const bSync = btn('ga-asm', () => (load(K_CFG) ? sync() : goView('set')), svg('sync'), txt('span', '予定同期'));
    return h('div', 'gh', h('div', 'ga-awr',
      h('div', 'ga-aph', txt('b', APP_NAME), txt('span', 'アプリ v' + APP_VER)),
      h('div', 'ga-agr',
        sec('ga-apn', '', ...(up.length ? nextBlock(up[0], up.slice(1, 4))
          : [txt('div', load(K_CFG) ? 'これからの予定はありません。「追加」で登録できます。' : '下の歯車で G.Drive を設定すると、予定が出ます。', 'ga-ano')])),
        h('div', 'ga-acl',
          sec('', '予約済ラウンド', h('div', 'ga-arw',
            item('past', '終了', nPast, nPast ? () => goView('list', 'past') : null),
            item('ban', '取消', nStop, nStop ? () => goView('list', 'stop') : null),
            item('list', '予定', up.length, () => goView('list', 'up')),
            item('plus', '追加', null, () => openGora('#ga-rv=list'), 'ga-agn'))),
          sec('', '楽天GORA', h('div', 'ga-arw', my, item('plus', '新規予約', null, () => openGora(''), 'ga-agn'),
            item('plus', '新規予約(新)', null, () => openGora('#ga-new=1'), 'ga-agn'))),
          sec('ga-aot', '', soon('score', 'スコア一覧'), soon('memo', 'ゴルフメモ')),
          h('div', 'ga-abs',
            h('div', '', btn('ga-abt', null, svg('db'), txt('span', 'MasterDB更新')), h('p', '', 'アプリでは使いません')),
            h('div', '', h('div', 'ga-asp', bSync, named(btn('ga-ags', () => goView('set'), svg('gear')), 'G.Drive の設定')), asy))))));
  }
  // ラウンド一覧: 予定・終了・取止の3つの開閉。開くのは1つだけ(どれを開いているかは S.uid)
  function list() {
    const all = items(), up = all.filter((x) => (x.date || '') >= today()), past = all.filter((x) => (x.date || '') < today()).reverse(), stopped = items(true).reverse();
    const years = (a) => [...new Set(a.map((x) => (x.date || '').slice(0, 4)))];
    const count = (a) => years(a).map((y) => y + '年(' + a.filter((x) => (x.date || '').startsWith(y)).length + '件)').join(' ／ ') || '0件';
    const byYear = (a) => years(a).map((y) => { const d = h('details', 'year', h('summary', '', y + '年'), ...a.filter((x) => (x.date || '').startsWith(y)).map(card)); d.open = true; return d; });
    const boxes = [];
    const sec = (key, title, note, kids, none) => {
      const d = h('details', 'sec', h('summary', '', h('b', '', title + ' '), note), ...(kids.length ? kids : [h('div', 'detail', none)]));
      d.dataset.sec = key; d.open = S.uid === key;
      d.addEventListener('toggle', (e) => {
        if (e.target !== d) return;
        if (d.open) { S.uid = key; boxes.forEach((o) => { if (o !== d) o.open = false; }); } else if (S.uid === key) S.uid = '';
        else return;
        history.replaceState({ gs: 'list', uid: S.uid }, '');
      });
      boxes.push(d);
      return d;
    };
    return [h('div', 'btns', btn('', back, '← メニュー')), h('h2', '', 'ラウンド一覧'),
      sec('up', '予定ラウンド', up.length + '件', up.map(card), 'これからの予定はありません。'),
      sec('past', '終了ラウンド', count(past), byYear(past), 'ありません。'),
      sec('stop', '取止ラウンド', count(stopped), byYear(stopped), 'ありません。')];
  }
  function setting() {
    const c = load(K_CFG) || {};
    const u = h('input'), k = h('input'), msg = h('div', 'detail ng');
    u.type = 'url'; u.value = c.url || ''; u.placeholder = 'https://script.google.com/macros/s/…/exec'; u.autocomplete = 'off';
    k.type = 'password'; k.value = c.key || ''; k.autocomplete = 'off';
    const ok = () => {
      const url = u.value.trim(), key = k.value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) { msg.textContent = 'URL の形が違います。…/exec で終わる URL を貼り付けてください。'; return; }
      if (!key) { msg.textContent = '合言葉を入れてください。'; return; }
      if (!save(K_CFG, { url: url, key: key, at: Date.now() })) { msg.textContent = 'この端末に保存できませんでした。'; return; }
      back(); sync();
    };
    const del = () => { if (!confirm('この端末から、設定と読み込んだ予定を消しますか? ドライブの予定は消えません。')) return; localStorage.removeItem(K_CFG); localStorage.removeItem(K_DATA); S.err = ''; back(); };
    return [h('div', 'btns', btn('', back, '← メニュー')), h('h2', '', '⚙ G.Drive 設定'),
      h('div', 'detail', 'スクリプトの「ドライブ設定」と同じものを入れます。この端末の中だけに保存します。'),
      h('label', '', 'Apps Script の URL', u), h('label', '', '合言葉', k), msg,
      h('div', 'btns', btn('', ok, '保存して読み込む'), load(K_CFG) ? btn('', del, 'この端末から消す') : null)];
  }
  function paint() {
    const v = S.view;
    if (v === 'home') { app.replaceChildren(h('main', 'home', home())); return; }
    app.replaceChildren(
      h('header', '', h('b', '', '⛳ ' + APP_NAME), h('span', 'sync' + (S.err ? ' err' : ''), syncText())),
      h('main', '', ...(v === 'list' ? list() : v === 'day' ? day() : setting())));
  }

  history.replaceState({ gs: 'home', uid: '' }, ''); // 読み直したときはメニューから
  addEventListener('popstate', (e) => { if (app.isConnected) show((e.state && e.state.gs) || 'home', e.state && e.state.uid); });
  paint();
  sync();
  document.addEventListener('visibilitychange', () => {
    // スクリプトが画面を置き換えたあとは何もしない
    if (document.visibilityState !== 'visible' || !app.isConnected) return;
    if (S.view !== 'set') paint();
    const d = load(K_DATA);
    if (!d || Date.now() - d.at > 5 * 60000) sync();
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* 圏外で開けないだけなので続ける */ });
})();
