import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

// functions/ の中の import は拡張子なしで node が直接読めないため、
// esbuild（wrangler・astro の依存）で src/worker.ts を OS の一時ディレクトリへ1ファイルにまとめてから読む。
const outfile = join(await mkdtemp(join(tmpdir(), 'mietore-worker-')), 'worker.mjs');
await esbuild.build({
  entryPoints: [new URL('../src/worker.ts', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'esnext',
  outfile,
});
const { default: worker, pagesContextFor } = await import(pathToFileURL(outfile).href);

const ASSETS_STATUS = 599; // ASSETS に回ったことが分かる印（実際の assets は使わない）
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36';
const EVENT = { ts: '2026-10-02T12:00:00+09:00', sid: '9909local', event: 'page_view', param: '', url: 'https://mietore.site/banner/demo/', os: 'Android', v: 'banner-20260928-A1', ua_family: 'browser' };

function makeEnv({ statsKey } = {}) {
  const assets = [];
  const db = [];
  const env = {
    ASSETS: {
      fetch: async (req) => {
        assets.push({ url: req.url, method: req.method });
        return new Response('assets', { status: ASSETS_STATUS });
      },
    },
    DB: {
      prepare: (sql) => ({
        bind: (...binds) => ({
          run: async () => { db.push({ kind: 'run', sql, binds }); return { success: true }; },
          all: async () => { db.push({ kind: 'all', sql, binds }); return { results: [] }; },
        }),
      }),
    },
  };
  if (statsKey) env.STATS_KEY = statsKey;
  return { env, assets, db };
}

const ctx = { waitUntil() {}, passThroughOnException() {} };
const req = (path, init) => new Request('https://mietore.site' + path, init);
const jsonPost = (payload) => {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return { method: 'POST', body, headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) } };
};

test('/app は全メソッドで app.ts（302・UA で location が変わる）', async () => {
  for (const method of ['GET', 'HEAD', 'POST']) {
    const { env, assets } = makeEnv();
    const res = await worker.fetch(req('/app', { method, headers: { 'user-agent': UA_IPHONE } }), env, ctx);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), 'https://apps.apple.com/app/apple-store/id6738352362?pt=126888813&ct=exit_banner_app&mt=8');
    assert.equal(assets.length, 0);
  }
  const { env } = makeEnv();
  const android = await worker.fetch(req('/app', { headers: { 'user-agent': UA_ANDROID } }), env, ctx);
  assert.equal(android.status, 302);
  assert.equal(android.headers.get('location'), 'https://play.google.com/store/apps/details?id=com.ilinksnet.gabor&hl=ja&referrer=utm_source%3Dexit_banner%26utm_campaign%3Dapp');
  const noUa = await worker.fetch(req('/app'), env, ctx);
  assert.equal(noUa.status, 302);
  assert.equal(noUa.headers.get('location'), 'https://mietore.site/download');
});

test('/app はクエリ付きでも app.ts（302）', async () => {
  const { env, assets } = makeEnv();
  const res = await worker.fetch(req('/app?src=header', { headers: { 'user-agent': UA_ANDROID } }), env, ctx);
  assert.equal(res.status, 302);
  assert.equal(assets.length, 0);
});

// /app?c=<入口の名前>（TASK-I16-20261119-005）
const UA_IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const UA_PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36';
const EXIT_IOS = 'https://apps.apple.com/app/apple-store/id6738352362?pt=126888813&ct=exit_banner_app&mt=8';
const EXIT_PLAY = 'https://play.google.com/store/apps/details?id=com.ilinksnet.gabor&hl=ja&referrer=utm_source%3Dexit_banner%26utm_campaign%3Dapp';
const LP7_IOS = 'https://apps.apple.com/app/apple-store/id6738352362?pt=126888813&ct=lp7_demo&mt=8';
const LP7_PLAY = 'https://play.google.com/store/apps/details?id=com.ilinksnet.gabor&hl=ja&referrer=utm_source%3Dexit_banner%26utm_campaign%3Dlp7_demo';
const DOWNLOAD = 'https://mietore.site/download';

async function appLocation(path, ua, method = 'GET') {
  const { env, assets } = makeEnv();
  const headers = ua ? { 'user-agent': ua } : {};
  const res = await worker.fetch(req(path, { method, headers }), env, ctx);
  assert.equal(res.status, 302, path);
  assert.equal(assets.length, 0, path);
  return res.headers.get('location');
}

test('/app?c=lp7_demo は機種でストアへ（全メソッド・302）', async () => {
  for (const path of ['/app?c=lp7_demo', '/app?c=lp7_demo&openExternalBrowser=1', '/app?openExternalBrowser=1&c=lp7_demo', '/app?src=line&c=lp7_demo']) {
    for (const method of ['GET', 'HEAD', 'POST']) {
      assert.equal(await appLocation(path, UA_IPHONE, method), LP7_IOS, `${method} ${path}`);
    }
    assert.equal(await appLocation(path, UA_IPAD), LP7_IOS, path);
    assert.equal(await appLocation(path, UA_ANDROID), LP7_PLAY, path);
    assert.equal(await appLocation(path, UA_PC), DOWNLOAD, path);
    assert.equal(await appLocation(path, null), DOWNLOAD, path);
  }
});

test('/app の c なし・表に無い c は今までどおり（exit_banner_app・/download）', async () => {
  const paths = [
    '/app', '/app?src=header', '/app?c=', '/app?c=nope', '/app?c=LP7_DEMO', '/app?c=lp7_demo%20', '/app?c=lp7%5Fdemo%3Bx',
    '/app?c=https%3A%2F%2Fevil.example%2F', `/app?c=${'x'.repeat(500)}`, '/app?c=exit_banner_app', '/app?c=mietore_site_download',
    '/app?c=__proto__', '/app?c=constructor', '/app?openExternalBrowser=1',
  ];
  for (const path of paths) {
    assert.equal(await appLocation(path, UA_IPHONE), EXIT_IOS, path);
    assert.equal(await appLocation(path, UA_IPAD), EXIT_IOS, path);
    assert.equal(await appLocation(path, UA_ANDROID), EXIT_PLAY, path);
    assert.equal(await appLocation(path, UA_PC), DOWNLOAD, path);
    assert.equal(await appLocation(path, null), DOWNLOAD, path);
  }
});

test('/mm/track は OPTIONS・GET・HEAD で 204・INSERT なし', async () => {
  for (const method of ['OPTIONS', 'GET', 'HEAD']) {
    const { env, db, assets } = makeEnv();
    const res = await worker.fetch(req('/mm/track', { method }), env, ctx);
    assert.equal(res.status, 204);
    assert.equal(db.length, 0);
    assert.equal(assets.length, 0);
  }
});

test('/mm/track の正しい POST は 204 で INSERT が1回', async () => {
  const { env, db } = makeEnv();
  const res = await worker.fetch(req('/mm/track', jsonPost(EVENT)), env, ctx);
  assert.equal(res.status, 204);
  assert.equal(db.length, 1);
  assert.equal(db[0].kind, 'run');
  assert.match(db[0].sql, /^INSERT INTO events /);
  // 2026-10-28 から 17 列（9 列の後ろに ua・cf・機種の 8 列。TASK-I16-20261028-001）、2026-10-30 から 18 列（後ろに country。TASK-I16-20261030-001）。
  // 列が無い D1 での 17 列・9 列の入れ直しは mm-cf-columns.test.mjs
  assert.equal(db[0].binds.length, 18);
  assert.equal(db[0].binds[3], 'page_view');
  assert.equal(db[0].binds[2], '9909local');
});

test('/mm/track の壊れた JSON・空ボディは 204 で INSERT なし', async () => {
  const broken = makeEnv();
  const res1 = await worker.fetch(req('/mm/track', jsonPost('{"ts":')), broken.env, ctx);
  assert.equal(res1.status, 204);
  assert.equal(broken.db.length, 0);

  const empty = makeEnv();
  const res2 = await worker.fetch(req('/mm/track', { method: 'POST' }), empty.env, ctx);
  assert.equal(res2.status, 204);
  assert.equal(empty.db.length, 0);
});

test('/mm/stats の GET はキーなしで 403、合うキーで 200', async () => {
  const no = makeEnv({ statsKey: 'test-key' });
  const res403 = await worker.fetch(req('/mm/stats'), no.env, ctx);
  assert.equal(res403.status, 403);
  assert.equal(await res403.text(), 'Forbidden');

  const ok = makeEnv({ statsKey: 'test-key' });
  const res200 = await worker.fetch(req('/mm/stats?key=test-key'), ok.env, ctx);
  assert.equal(res200.status, 200);
  assert.equal(res200.headers.get('content-type'), 'text/html; charset=UTF-8');
  assert.equal(ok.db.length, 1);
  assert.equal(ok.db[0].kind, 'all');

  const unset = makeEnv();
  const res = await worker.fetch(req('/mm/stats?key=test-key'), unset.env, ctx);
  assert.equal(res.status, 403); // STATS_KEY 未設定なら関数側で 403
});

test('/mm/stats の GET 以外は ASSETS に回る（Pages の HEAD と同じ静的の 404）', async () => {
  for (const method of ['HEAD', 'POST']) {
    const { env, assets, db } = makeEnv({ statsKey: 'test-key' });
    const res = await worker.fetch(req('/mm/stats', { method }), env, ctx);
    assert.equal(res.status, ASSETS_STATUS);
    assert.equal(assets.length, 1);
    assert.equal(db.length, 0);
  }
});

test('完全一致しないパスは ASSETS に回る', async () => {
  for (const path of ['/mm/track/', '/app/', '/mm/statsx', '/', '/banner/mtr-exit.js', '/no-such-page']) {
    const { env, assets, db } = makeEnv();
    const res = await worker.fetch(req(path), env, ctx);
    assert.equal(res.status, ASSETS_STATUS, path);
    assert.equal(assets.length, 1);
    assert.equal(assets[0].url, 'https://mietore.site' + path);
    assert.equal(db.length, 0);
  }
});

test('関数へ渡す context: next() が ASSETS.fetch を呼び、functionPath・params・data が入る', async () => {
  const { env, assets } = makeEnv();
  const request = req('/app');
  let waited = 0;
  const context = pagesContextFor(request, env, { waitUntil: () => { waited += 1; }, passThroughOnException() {} }, '/app');
  assert.equal(context.functionPath, '/app');
  assert.deepEqual(context.params, {});
  assert.deepEqual(context.data, {});
  const res = await context.next();
  assert.equal(res.status, ASSETS_STATUS);
  assert.equal(assets.length, 1);
  assert.equal(assets[0].url, 'https://mietore.site/app');
  context.waitUntil(Promise.resolve());
  assert.equal(waited, 1);
});

// /app を押した記録 store_click（TASK-I16-20261210-003）
const LP7AD_IOS = 'https://apps.apple.com/app/apple-store/id6738352362?pt=126888813&ct=lp7ad&mt=8';
const LP7AD_PLAY = 'https://play.google.com/store/apps/details?id=com.ilinksnet.gabor&hl=ja&referrer=utm_source%3Dexit_banner%26utm_campaign%3Dlp7ad';

// waitUntil に渡された promise を集める ctx。待ってから D1 に書かれた行を見る
function waitCtx() {
  const waits = [];
  return { waits, ctx: { waitUntil: (p) => { waits.push(p); }, passThroughOnException() {} } };
}

async function appClick(path, ua, { env, method = 'GET' } = {}) {
  const made = env ? { env, db: null } : makeEnv();
  const { waits, ctx: c } = waitCtx();
  const headers = ua ? { 'user-agent': ua } : {};
  const res = await worker.fetch(req(path, { method, headers }), made.env, c);
  return { res, waits, db: made.db };
}

test('/app?c=lp7ad は機種でストアへ（302）、events に store_click を 1 行書く', async () => {
  for (const [ua, loc, os] of [[UA_IPHONE, LP7AD_IOS, 'iOS'], [UA_IPAD, LP7AD_IOS, 'iOS'], [UA_ANDROID, LP7AD_PLAY, 'Android'], [UA_PC, DOWNLOAD, 'PC'], [null, DOWNLOAD, 'PC']]) {
    const { res, waits, db } = await appClick('/app?c=lp7ad', ua);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), loc);
    assert.equal(waits.length, 1);
    await Promise.all(waits);
    assert.equal(db.length, 1);
    assert.equal(db[0].kind, 'run');
    assert.match(db[0].sql, /^INSERT INTO events \(received_at, ts, sid, event, param, url, os, v, ua_family, ua, asn, as_org, region, city, postal, model, os_version, country\)/);
    const b = db[0].binds;
    assert.equal(b.length, 18);
    assert.match(b[0], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/); // received_at は track.ts と同じ形
    assert.match(b[2], /^app-[0-9a-f]{8}$/); // s が無いときの sid
    assert.equal(b[3], 'store_click');
    assert.equal(b[4], 'lp7ad');
    assert.equal(b[5], 'https://mietore.site/app?c=lp7ad');
    assert.equal(b[6], os);
    assert.equal(b[7], 'app-redirect');
    assert.equal(b[9], ua ?? null);
  }
});

test('/app の記録: sid は s=数字 8 桁ならそれ、ほかは app-＋16 進 8 文字（押すたびに違う）。param は表から引いた入口の名前', async () => {
  const one = await appClick('/app?c=lp7ad&s=12345678', UA_IPHONE);
  await Promise.all(one.waits);
  assert.equal(one.db[0].binds[2], '12345678');
  const sids = [];
  for (const s of ['', '1234567', '123456789', 'abcdefgh', '9909abcd', '%E3%81%82']) {
    const r = await appClick(`/app?c=lp7ad&s=${s}`, UA_IPHONE);
    await Promise.all(r.waits);
    assert.match(r.db[0].binds[2], /^app-[0-9a-f]{8}$/, s);
    sids.push(r.db[0].binds[2]);
  }
  assert.equal(new Set(sids).size, sids.length);
  for (const [path, param] of [['/app', 'exit_banner_app'], ['/app?c=lp7_demo', 'lp7_demo'], ['/app?c=nope', 'exit_banner_app'], ['/app?c=%3Cscript%3E', 'exit_banner_app']]) {
    const r = await appClick(path, UA_ANDROID);
    await Promise.all(r.waits);
    assert.equal(r.db[0].binds[4], param, path);
  }
  // LINE の中の UA は ua_family=line
  const line = await appClick('/app?c=lp7ad', UA_IPHONE + ' Line/14.20.0');
  await Promise.all(line.waits);
  assert.equal(line.db[0].binds[8], 'line');
});

test('/app の記録は GET だけ（HEAD・POST は今どおり 302 で、書かない）', async () => {
  for (const method of ['HEAD', 'POST']) {
    const { res, waits, db } = await appClick('/app?c=lp7ad', UA_IPHONE, { method });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), LP7AD_IOS);
    await Promise.all(waits);
    assert.equal(db.length, 0, method);
  }
});

test('/app は記録が書けなくても飛ぶ（D1 の失敗・D1 なし・prepare の例外・終わらない書き込み）', async () => {
  // 18 列が失敗 → 9 列で入れ直す。9 列も失敗しても promise は resolve する
  const tried = [];
  const failing = {
    ASSETS: { fetch: async () => new Response('assets', { status: ASSETS_STATUS }) },
    DB: { prepare: () => ({ bind: (...binds) => ({ run: async () => { tried.push(binds.length); throw new Error('D1_ERROR'); } }) }) },
  };
  const f = await appClick('/app?c=lp7ad', UA_IPHONE, { env: failing });
  assert.equal(f.res.status, 302);
  assert.equal(f.res.headers.get('location'), LP7AD_IOS);
  await Promise.all(f.waits);
  assert.deepEqual(tried, [18, 9]);

  // 9 列だけ通る D1（列の足りない D1）
  const nine = [];
  const old = {
    ASSETS: failing.ASSETS,
    DB: { prepare: () => ({ bind: (...binds) => ({ run: async () => { if (binds.length !== 9) throw new Error('no such column'); nine.push(binds); return { success: true }; } }) }) },
  };
  const o = await appClick('/app?c=lp7ad', UA_ANDROID, { env: old });
  await Promise.all(o.waits);
  assert.equal(o.res.headers.get('location'), LP7AD_PLAY);
  assert.equal(nine.length, 1);
  assert.equal(nine[0][3], 'store_click');

  // D1 なし・prepare が投げる
  for (const env of [{ ASSETS: failing.ASSETS }, { ASSETS: failing.ASSETS, DB: { prepare: () => { throw new Error('boom'); } } }]) {
    const r = await appClick('/app?c=lp7ad', UA_IPHONE, { env });
    assert.equal(r.res.status, 302);
    assert.equal(r.res.headers.get('location'), LP7AD_IOS);
    await Promise.all(r.waits);
  }

  // waitUntil が無い ctx でも飛ぶ
  const noWait = await worker.fetch(req('/app?c=lp7ad', { headers: { 'user-agent': UA_IPHONE } }), makeEnv().env, {});
  assert.equal(noWait.status, 302);
  assert.equal(noWait.headers.get('location'), LP7AD_IOS);

  // 書き込みが終わらなくても 302 を先に返す（待たせない）
  const hang = { ASSETS: failing.ASSETS, DB: { prepare: () => ({ bind: () => ({ run: () => new Promise(() => {}) }) }) } };
  const h = await appClick('/app?c=lp7ad', UA_IPHONE, { env: hang });
  assert.equal(h.res.status, 302);
  assert.equal(h.res.headers.get('location'), LP7AD_IOS);
  assert.equal(h.waits.length, 1);
});
