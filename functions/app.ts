import { appEntryFor, storeUrlFor } from '../src/lib/store';
import { clean } from '../src/lib/mm/validate';

interface Env { DB?: D1Database }

// /app を押した記録（TASK-I16-20261210-003）。LINE の返事などから出すストアへのリンクの押された数を数える。
// events の列は変えない。出来事の名前 store_click・v は app-redirect で、ほかの記録（/mm/track）と分かれる。
const EVENT = 'store_click';
const VER = 'app-redirect';
const INSERT_18 = 'INSERT INTO events (received_at, ts, sid, event, param, url, os, v, ua_family, ua, asn, as_org, region, city, postal, model, os_version, country)'
  + ' VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)';
const INSERT_9 = 'INSERT INTO events (received_at, ts, sid, event, param, url, os, v, ua_family) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)';

// track.ts と同じ形の日本時間（received_at は文字列で比べて集計するため）
function jstNow(): string {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().replace(/\.\d{3}Z$/, '+09:00');
}

// LP の osName・uaFamily と同じ分け方（UA だけで見る）
function osOf(ua: string): string {
  if (/iPad|iPhone|iPod/.test(ua)) return 'iOS';
  if (/Android/.test(ua)) return 'Android';
  return 'PC';
}
function uaFamilyOf(ua: string): string {
  if (/musical_ly|trill|Bytedance|TTWebView/.test(ua)) return 'tiktok';
  if (/ Line\//.test(ua)) return 'line';
  if (/Instagram/.test(ua)) return 'instagram';
  if (/FBAN|FBAV/.test(ua)) return 'facebook';
  if (/; wv\)/.test(ua)) return 'wv';
  return 'browser';
}

// sid：URL に s=<数字 8 桁> があればそれ。無ければ「app-」＋16 進 8 文字（押すたびに別の値。数字 8 桁の LP の sid・9909 の印と混ざらない）
export function appSidFor(s: string | null): string {
  if (s && /^\d{8}$/.test(s)) return s;
  return 'app-' + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
}

async function record(request: Request, db: D1Database, entry: string): Promise<void> {
  const url = new URL(request.url);
  const rawUa = request.headers.get('user-agent') ?? '';
  const now = jstNow();
  const base = [now, new Date().toISOString(), appSidFor(url.searchParams.get('s')), EVENT, entry,
    clean(request.url, 500), osOf(rawUa), VER, uaFamilyOf(rawUa)];
  const cf = (request as { cf?: Record<string, unknown> }).cf;
  const text = (v: unknown, max: number) => clean(v, max) || null;
  const asn = Number(cf?.asn);
  try {
    await db.prepare(INSERT_18).bind(...base, text(rawUa, 400), Number.isInteger(asn) && asn > 0 ? asn : null,
      text(cf?.asOrganization, 200), text(cf?.region, 100), text(cf?.city, 100), text(cf?.postalCode, 20),
      null, null, text(cf?.country, 2)).run();
  } catch {
    // 列が足りない D1 では 9 列で入れ直す（track.ts と同じ考え）
    await db.prepare(INSERT_9).bind(...base).run();
  }
}

export const onRequest: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const entry = new URL(request.url).searchParams.get('c');
  const target = storeUrlFor(request.headers.get('user-agent'), entry);
  const location = target.startsWith('/') ? new URL(target, request.url).toString() : target;
  // 記録は GET だけ（HEAD などのリンクの下見は数えない）。書けなくても・遅くても、ストアへは今どおりすぐ 302 で飛ばす
  if (request.method === 'GET') {
    try {
      if (env?.DB) waitUntil(record(request, env.DB, appEntryFor(entry)).catch(() => { /* 記録の失敗は飛び先に影響させない */ }));
    } catch { /* 同上 */ }
  }
  return Response.redirect(location, 302);
};
