// スタートメニューのアプリ。Tampermonkey がなくても動く(iPhone のホーム画面のアプリでは拡張機能が動かないため)。
// Tampermonkey のスクリプト(v0.60〜)が動くブラウザでは、スクリプトがこの画面を自分のスタート画面に置き換える。
// 予定は Google ドライブの窓口(Apps Script)から読むだけで、書き込まない。URL・合言葉・予定はこの端末の中だけに置く。
(function () {
  'use strict';
  const APP_NAME = 'Golf Planner', APP_VER = '0.1 test';
  const GORA = 'https://gora.golf.rakuten.co.jp/';
  const K_CFG = 'gs-drive', K_DATA = 'gs-data';
  const WD = '日月火水木金土';
  const app = document.getElementById('app');
  const S = { view: 'home', busy: false, err: '' };

  const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((x) => x != null)); return e; };
  const btn = (cls, fn, ...kids) => { const b = h('button', cls, ...kids); b.type = 'button'; if (fn) b.onclick = fn; else b.disabled = true; return b; };
  const p2 = (n) => String(n).padStart(2, '0');

  // ---- 楽天GORA は、スクリプトが入っているブラウザで開く(iPhone=Safari、Android=Edge、Windows=アプリを入れたブラウザ)
  function openGora(hash) {
    const url = GORA + (hash || ''), ua = navigator.userAgent;
    const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    if (standalone && (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1))) { location.href = 'x-safari-' + url; return; }
    // Android: Edge が無いときは、今のブラウザで開く
    if (/Android/.test(ua) && !/EdgA\//.test(ua)) { location.href = 'intent://' + url.slice(8) + '#Intent;scheme=https;package=com.microsoft.emmx;S.browser_fallback_url=' + encodeURIComponent(url) + ';end'; return; }
    window.open(url, '_blank', 'noopener');
  }

  // ---- 予定(ドライブの GORA_TrainRecord.json の rsv.items)
  const items = () => {
    const d = load(K_DATA), it = d && d.items && typeof d.items === 'object' ? d.items : {};
    return Object.entries(it).filter(([, x]) => x && !x.del).map(([uid, x]) => Object.assign({}, x, { uid: uid }))
      .sort((a, b) => ((a.date || '') + (a.start || '')).localeCompare((b.date || '') + (b.start || '')));
  };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
  const ymd = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) : null; };
  const md = (iso) => { const t = ymd(iso); if (t == null) return iso || '日にち未入力'; const d = new Date(t); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' (' + WD[d.getUTCDay()] + ')'; };
  const hm = (t) => String(t || '').replace(/^(\d:)/, '0$1');
  const nameOf = (x) => String(x.name || x.cid || '').replace(/\s*[(（]\s*旧\s*[:：]?[^()（）]*[)）]/g, '').trim();
  const BUS = { '完了': ['バス予約 完了', 'ok'], '不要': ['バス予約 不要', ''], '未了': ['バス予約 未了', 'ng'] };
  function card(x, label) {
    const g = x.go || {}, mode = g.m || 'bus';
    const go = mode === 'bus' || mode === 'taxi' ? (x.train && x.train.label) || '未検索' : g.text || '未入力';
    const bs = mode === 'bus' ? BUS[x.brsv && x.brsv.s] || ['バス予約 要確認(当日詳細で確かめてください)', ''] : null;
    const wx = '#ga-wx=' + encodeURIComponent(x.cid || '') + '_' + String(x.date || '').replace(/-/g, '') + '_' + String(x.start || '').replace(':', '');
    return h('div', 'next', label ? h('div', 'label', label) : null,
      h('div', 'title', h('span', '', md(x.date) + ' ' + hm(x.start)), h('span', '', nameOf(x))),
      h('div', 'detail', '行き ' + go),
      mode === 'bus' && x.bus && x.bus.dep ? h('div', 'detail', 'バス ' + hm(x.bus.dep) + (x.bus.st ? ' ' + x.bus.st + '駅' : '')) : null,
      bs ? h('div', 'detail ' + bs[1], bs[0]) : null,
      h('div', 'btns', btn('', () => openGora('#ga-rv=' + encodeURIComponent(x.uid)), '📅 当日詳細 ↗'), x.cid ? btn('', () => openGora(wx), '🌤 天気 ↗') : null));
  }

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
      if (!save(K_DATA, { at: Date.now(), items: it })) throw new Error('端末に保存できません');
    } catch (e) {
      S.err = e.name === 'AbortError' ? '時間切れ' : e instanceof TypeError ? '通信エラー' : e instanceof SyntaxError ? '返事を読めません(URL と公開設定を確かめてください)' : e.message;
    } finally { clearTimeout(t); }
    S.busy = false;
    if (S.view === 'set') paintSync(); else paint(); // 入力中の設定画面は作り直さない
  }
  const syncText = () => {
    if (!load(K_CFG)) return 'G.Drive : 未設定(「⚙ G.Drive 設定」で設定)';
    if (S.busy) return 'G.Drive : 読み込み中…';
    const d = load(K_DATA), x = d && d.at ? new Date(d.at) : null;
    const at = x ? '読込 ' + (x.getMonth() + 1) + '/' + x.getDate() + ' (' + WD[x.getDay()] + ') ' + p2(x.getHours()) + ':' + p2(x.getMinutes()) : '';
    return S.err ? '⚠ G.Drive : ' + S.err + (at ? '(表示は ' + at + ' のもの)' : '') : 'G.Drive : ' + (at || '未読込');
  };
  const paintSync = () => { const e = app.querySelector('.sync'); if (e) { e.textContent = syncText(); e.classList.toggle('err', !!S.err); } };

  function go(v) { S.view = v; paint(); scrollTo(0, 0); }
  function home() {
    const all = items(), up = all.filter((x) => (x.date || '') >= today()), past = all.length - up.length;
    const big = (cls, icon, t, sub, fn) => btn('big ' + cls, fn, h('span', 'icon', icon), h('span', '', h('b', '', t), h('small', '', sub)));
    const row = (icon, t, note, fn) => btn('row', fn, h('span', '', icon), h('span', '', t), h('em', '', note));
    const n = up.length ? Math.round((ymd(up[0].date) - ymd(today())) / 864e5) : 0;
    return [
      up.length ? card(up[0], '次のラウンド(' + (n ? 'あと' + n + '日' : '今日') + ')')
        : h('div', 'next', h('div', 'label', '次のラウンド'), h('div', 'detail', load(K_CFG) ? 'これからの予定はありません。' : '下の「⚙ G.Drive 設定」を入れると、予定が出ます。')),
      h('div', 'grid',
        big('r', 'R', '楽天GORAで予約 ↗', '楽天GORAを開き、検索・一覧表示へ', () => openGora('')),
        big('', '📅', 'ラウンド一覧 (' + up.length + '件)', '予約済の予定・交通・バス', () => go('list'))),
      h('h2', '', 'その他'),
      h('div', 'rows', row('🗂', '過去のラウンド', past + '件', past ? () => go('past') : null), row('📊', 'スコア一覧', '準備中'), row('🏌️', 'ギア購入記録', '準備中'), row('🗄', 'DB更新', '準備中')),
      h('div', 'btns', btn('', load(K_CFG) ? sync : null, '🔄 予定を読み直す'), btn('', () => go('set'), '⚙ G.Drive 設定')),
      h('div', 'foot', 'アプリ v' + APP_VER + ' ／ ↗ はブラウザで開きます'),
    ];
  }
  function list(past) {
    const a = items().filter((x) => ((x.date || '') < today()) === past);
    if (past) a.reverse();
    return [h('div', 'btns', btn('', () => go('home'), '← メニュー')), h('h2', '', (past ? '過去のラウンド' : 'ラウンド一覧') + ' (' + a.length + '件)'),
      ...(a.length ? a.map((x) => card(x, '')) : [h('div', 'detail', '予定はありません。')])];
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
      if (!save(K_CFG, { url: url, key: key })) { msg.textContent = 'この端末に保存できませんでした。'; return; }
      go('home'); sync();
    };
    const del = () => { if (!confirm('この端末から、設定と読み込んだ予定を消しますか? ドライブの予定は消えません。')) return; localStorage.removeItem(K_CFG); localStorage.removeItem(K_DATA); S.err = ''; go('home'); };
    return [h('div', 'btns', btn('', () => go('home'), '← メニュー')), h('h2', '', '⚙ G.Drive 設定'),
      h('div', 'detail', 'スクリプトの「ドライブ設定」と同じものを入れます。この端末の中だけに保存します。'),
      h('label', '', 'Apps Script の URL', u), h('label', '', '合言葉', k), msg,
      h('div', 'btns', btn('', ok, '保存して読み込む'), load(K_CFG) ? btn('', del, 'この端末から消す') : null)];
  }
  function paint() {
    const v = S.view;
    app.replaceChildren(
      h('header', '', h('b', '', '⛳ ' + APP_NAME), h('span', 'sync' + (S.err ? ' err' : ''), syncText())),
      h('main', '', ...(v === 'list' ? list(false) : v === 'past' ? list(true) : v === 'set' ? setting() : home())));
  }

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
