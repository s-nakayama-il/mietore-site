# mietore-site

「ミエトレ」公式サイト。Astro + Cloudflare Workers（static assets）。

## ローカル
- `npm install`
- `npm run dev` … `astro build` のあと `wrangler dev`（http://localhost:8787 。Functions（/app・/mm/track・/mm/stats）込み）
- `npm run verify` … check + build + test
- `npm run build && npm run worker:dev` … build を分けて確かめる場合（`worker:dev` は `wrangler dev`）

## デプロイ
Cloudflare Workers（static assets・GitHub連携の Workers Builds）。`main` → 本番。
`wrangler.toml` の `main`（`src/worker.ts`）が入口で、`[assets]`（`./dist`）が静的ファイル、`/app`・`/mm/track`・`/mm/stats` は `functions/` の3ファイルをそのまま呼ぶ（Pages へ戻せるよう、関数側は無改変）。
`/app?c=<入口>`（`lp7_demo`・`lp7ad`。表は `src/lib/store.ts`）は、GET のときストアへ 302 で飛ばしつつ、裏で（`waitUntil`）`events` に `event=store_click`・`param=<入口>`・`v=app-redirect`・sid は `s=<数字8桁>` か `app-<16進8文字>` を 1 行書く。書けなくても飛ぶ（TASK-I16-20261210-003）。
設定手順は docs/superpowers/specs/2026-08-21-mietore-site-design.md §6 と本README末尾「Cloudflare初期設定」。Pages へ戻す場合は「Pages へ戻す手順」。

## /mm メルマガ即スタート版

メルマガ施策A/B用の単体ページ。ダミー記事なしで即キャッチ会話アニメ→ガボールパッチゲームへ進む。

- URL: A版 = `/mm/` ／ B版 = `/mm/b/`。両方とも noindex。
- `/pmm/` = ポイントキャンペーンのメルマガ用ページ（2026-08-24追加）。最新本番 v3d-2.5.0（ゲートストア直行CTA・ゲーム廃止）にメルマガパッチ（TRACK_URL=/mm/track・常時即表示・×リロード・画像ローカル化）を適用した派生物。計測識別は `v=v3d-2.5.0-pmm`・発火元 param=`pmm`。送信先は同じ `/mm/track`（D1同一テーブル・stats の URL別/発火元別/v別で分離集計）。noindex。
- 計測: `POST /mm/track` → Cloudflare D1 `mietore-mm` に保存（旧PHP版 `track.php` の Functions 移植）。許可イベント14種は `src/lib/mm/validate.ts` の `ALLOWED_EVENTS` を参照。
- 集計: `/mm/stats?key=<STATS_KEY>` にブラウザでアクセス（key は本READMEに書かない）。`&month=YYYYMM` で月絞り込み、`&export=csv` でCSVダウンロード。
- STATS_KEYの管理: 本番は Worker の Secret（`npx wrangler secret put STATS_KEY`）。ローカルは `.dev.vars`（`.dev.vars.example` を参照してコピー）。
- STATS_KEYは2026-08-24にローテーション済み（値は `.dev.vars` と Worker の Secret のみ・EC側旧PHPのキーとは別物になった）。
- 追加3イベント（`exit_no_popup`/`scroll_up_signal`/`lp_click`）を計測対象に含めた（B版が送信するため。旧PHP版では捨てられていた）。
- 推奨: Cloudflare WAF の Rate limiting rule を `/mm/track` に設定（画面操作・任意）。
- 設定は `wrangler.toml` でファイル管理。D1バインディング（`DB` → `mietore-mm`）もここに記載済みのため、Cloudflareダッシュボードの Bindings 画面から追加しても無効化される（file-managed config優先）。変更する場合は `wrangler.toml` を編集すること。
- ローカル確認:
  ```bash
  npm run build && npx wrangler dev --port 8788
  curl -s -X POST http://localhost:8788/mm/track -H 'Content-Type: application/json' \
    -d '{"ts":"2026-08-24T12:00:00+09:00","sid":"local-test","event":"page_view","param":"","url":"http://localhost:8788/mm/","os":"iOS","v":"mailmag-1.0.0","ua_family":"browser"}'
  ```
  ローカルD1の掃除: `npx wrangler d1 execute mietore-mm --local --command "DELETE FROM events"`
- 配信回識別: 配信リンクに `?mm=◯◯` などのクエリを付与すると `url` 列にそのまま残り、配信回別の集計が可能。
- `?mtr_debug=1` を付けると計測イベントを送信せずコンソールに出力する（既存挙動のまま）。
- 元PHP原本: `ecommerce-project/20_実行/新規獲得/メルマガ即スタート版_20260818/`（`php/track.php`・`php/stats.php` など、無改変で保存）。

## /cp/ キャンペーンLP置き場

キャンペーンごとに `/cp/<スラッグ>/` を切る。第1号: `/cp/point202609/` = ふくふく本舗ポイントキャンペーン（2026-09-01〜09-30）のLP。単一HTML（画像はbase64埋め込み）・noindex。
原本: `ecommerce-project/20_実行/ポイント/ポイントキャンペーン_LP_20260815.html`（正はecommerce-project側。更新時はコピーし直す）。
メルマガからのリンク先。計測は行っていない（/mm/trackへの送信なし）。

## /banner 離脱バナー配信

代理店の LP に script タグ1行を入れるだけで、離脱ポップアップとして5本のバナーを出す。本体（出口 js・バナー画像・チェックページ・計測）はすべて mietore.site から配信する。広告と LP は代理店が持ち、fukufuku-honpo.jp には触らない（TASK-I16-20260929-003）。

- 代理店に渡すタグ（この1行だけ）:
  ```html
  <script src="https://mietore.site/banner/mtr-exit.js" defer></script>
  ```
- 5本と計測の版（`v`）・行き先:

  | 本 | `v` | 画像 | 行き先 |
  |---|---|---|---|
  | A1 特徴列挙 | `banner-20260928-A1` | `/banner/img/banner_A1.webp` | `/app`（UA でストアへ振り分け） |
  | A2 症状×運転 | `banner-20260928-A2` | `/banner/img/banner_A2.webp` | `/app` |
  | A3 症状×スマホ | `banner-20260928-A3` | `/banner/img/banner_A3.webp` | `/app` |
  | B 隠れ数字 | `banner-20260928-B` | `/banner/img/banner_BC_20261005_base.webp` ＋ `banner_BC_20261005_num.webp`（層2枚） | `/banner/check/b`（`.html` なし） |
  | C 隠れ数字 | `banner-20260928-C` | `/banner/img/banner_BC_20261005_base.webp` ＋ `banner_BC_20261005_num.webp`（層2枚） | `/banner/check/c`（`.html` なし） |

  B と C は、点の面（土台）と4けたの数字（層）の2枚で、CSS が数字を 2.5秒で浮かび上がらせる（2026-10-08・TASK-I16-20261008-001）。古い1枚の `banner_BC.webp` は、前の版を持ったままの訪問者のために残してある。B と C は同じ画像で、行き先だけが違う。出し分けはクライアント側で、sid を起点に5本から均等に決め、sessionStorage（`mtrb_creative`）に保存する。表示は sid ごとに1回（`mtrb_shown`）。
- イベント（`/banner` 用の10種を `src/lib/mm/validate.ts` の `ALLOWED_EVENTS` に追加済み。`exit_no_popup` は `/mm` 時代から入っている既存のイベントを流用するので、`validate.ts`・`schema/mm.sql`・`functions/mm/track.ts` の変更は無い）:

  | イベント | 送る場面 | `param` の形 |
  |---|---|---|
  | `banner_view` | バナーを出した | `back_cw`（CloseWatcher）／`back`（履歴） |
  | `banner_tap` | バナーをタップ | `app` ／ `check_b` ／ `check_c` |
  | `banner_close` | バナーを閉じた | `x`（×ボタン）／ `back`（表示中の戻る）／ `leave`（バナーごとページ離脱） |
  | `check_start` | チェック開始 | （空） |
  | `check_answer` | 1問ごと | `q=1;ok=1;p=0;s=3.2;t=0` |
  | `check_result` | 結果画面 | `ty=1;lv=5;pen=0;o=111;ts=7.6`（`ty` はタイプの番号1〜4） |
  | `rule_view` | ルール説明（C） | （空） |
  | `trial_start` | ゲーム開始（C） | （空） |
  | `trial_clear` | 全消し（C） | `s=7.6;in=1` |
  | `cta_store` | ストアボタン | `os=ios;ty=1;lv=5;ts=7.6` |
  | `exit_no_popup` | バナーを出せないまま離脱した（1セッション1回） | `seen` ／ `cw_alive` ／ `armed_no_back` ／ `no_activation` |

  `param` は D1 の64文字上限（`validate.ts`）に収まる短い形にしてある（実測の最大は28字）。タイプ名の日本語は入れず番号にする。
- 送信先は `POST /mm/track`（既存の D1 `mietore-mm` の `events` に同居）。送信先と行き先の URL は、js 自身の `src` の origin から組み立てる（本番 `https://mietore.site`、プレビューはプレビューの origin、手元は `wrangler dev` の origin）。`?mtr_debug=1` を付けると送信せずコンソールに出す。
- B/C の行き先は `.html` を付けない（`/banner/check/b`・`/banner/check/c`）。Workers は `.html` 付きの URL を `.html` なしへ 307 で転送するため（Pages では 308。行き先は同じ）、付けると往復が1回増える（2026-09-29・TASK-I16-20260929-004）。
- チェックページ `/banner/check/b.html`・`c.html` は、EC 側の原本から組み立てた派生物（正は EC 側。`/cp/` と同じ運用）。
  - 原本: `ecommerce-project/20_実行/新規獲得/バナー配信/チェックページ試作/template_20260928_BC_v2.html`・`build_20260928_BC_v2.py`（commit `26adcf2`）
  - 組み立て: `python3 tools/banner/build_check.py`（EC 側を読むだけ）。画像の書き出しは `python3 tools/banner/build_images.py`
  - 組み立ての元にした template の sha256: `12480b29081d0c356fa327c913235086c2d61a5b37ea963708a33c2706efee4e`（2026-09-29・TASK-I16-20260929-004）。
    EC 側の `template_20260928_BC_v2.html` と同じであることが、同じ元から組み立てられている証拠になる。
  - template の先頭には `<!doctype html>`・`<meta charset="utf-8">`・`<meta name="viewport" content="width=device-width,initial-scale=1">` が入っている。
    これが無いと実機のスマホが互換モード（`document.compatMode` が `BackCompat`）になり、幅 980px で組まれて文字が約1/3に縮む。
  - 原本との違いは3点だけ。①画像を data URI ではなく `/banner/img/` の外部ファイルにした ②`track()` を `/mm/track` へ送る本物にした ③試作用の入口（バナーをもう一度タップさせる画面）を出さず第1問から始める。判定式（`Q[k].judge`・`ORDER`・`diagnose()`）と3問の出し方は原本のまま。
- 画像は `/banner/img/`。チェックページ第1問の隠れ数字（`q1_dots_20261005.png`。古い `q1_dots.png` も残してある）は非可逆圧縮をかけない（数字の濃さが変わると問題の難しさが変わるため）。バナーの層2枚と第1問の絵は、EC 側の試作の現物を再圧縮せず bytes のまま写す（`tools/banner/build_images.py` が sha256 の一致を表示する）。
- `mtr-exit.js` は ASCII だけで書く（日本語は `\uXXXX`。LP の文字コードに関係なく同じ文字が出るように。2026-09-29・TASK-I16-20260929-005）。
- 出口 js は `public/mm/b/mietore-popup_mailmag.js` の離脱トリガーと送信関数を流用した派生物。保存キーとグローバルは既存（`mtr_*`）と混ざらないよう `mtrb_*` にしてある。7日間の抑制・`page_view`・`lp_click`・`scroll_up_signal`（上方向スクロールの補助シグナル）は持ち込んでいない。抑制は sessionStorage の `mtrb_shown` だけ（sid ごとに1回）。
- 離脱の捕まえ方（2026-09-30・TASK-I16-20260930-003）。fukufuku 側（`ecommerce-project/20_実行/新規獲得/tool/src/exit-trigger.js` v3d-2.5.0）と同じ考え方に揃えてある。
  - **アプリ内ブラウザでは CloseWatcher と履歴方式を併用する**（hybrid）。TikTok・LINE・ゲームアプリの WebView は端末の戻るをアプリ側で処理し、close request をページに渡さないことがある。履歴エントリを積んでおけば、アプリの戻るが「履歴を戻る」になって `popstate` が届く。UA で判定できないブラウザ（通常の Chrome・Chrome Custom Tabs・PC）は CloseWatcher 単独のままで履歴を汚さない。`?mtr_hybrid=off` で併用を切れる。
  - **LINE 向けに navboost（repush）を既定 ON にしている**。初回タップのあと `history.replaceState(history.state, '')` を1回だけ実行する。LINE は画面下の ‹ が使えるかをナビゲーション系イベントのときしか計算し直さないため、これが無いと ‹ がグレーのままになる。`?mtr_navboost=off` で切れる。アプリ内ブラウザ以外では動かない。
  - **ページの中の移動ではバナーを出さない**。`arm()` で履歴を積むとき、出発点のエントリに `mtrb: 0` の目印を付ける（既存の state のキーは残す。URL は変えない）。`popstate` は、戻った先がその目印のときだけ「LP を離れようとした」とみなす。ブラウザ標準のページ内リンク（`<a href="#…">`）は**前へ進むときにも** `popstate`（state は `null`）を出すため、目印が無いと読んでいる最中に出てしまう。出発点の state が文字列など目印を持てない型のときは、その読み込みに限り「自分で積んだことがあり、かつ戻った先が自分の目印でない」という判定に落ちる（バナーが出ない側には倒さない）。
  - **出せなかったときの結末を1回だけ記録する**（`exit_no_popup`）。`visibilitychange`（hidden）と `pagehide` の早い方で送る。バナーを出したページでは送らない。
- 手元で見る用の URL パラメータ: `?mtr_reset=1`（`mtrb_shown` を無視して繰り返し試す）／`?mtr_debug=1`（送信せず、画面の左下に経路のログを出す。`cw: armed`・`hybrid: cw+history`・`arm: pushState (origin tagged)`・`navboost: repush`・`popstate: mtrb=…`・`guard: in-page back`・`show: back`・`pass: history.back`・`exit_no_popup: …`。付けないときは要素を1つも作らない）／`?mtr_cw=off`（CloseWatcher を切って履歴方式だけにする）／`?mtr_hybrid=off`／`?mtr_navboost=off`。
- 社内で確かめるデモページ `/banner/demo/`。記事風のダミー LP に、5本の切り替えバーと、標準のページ内リンク1本を置いてある。`mtrb_sid` を `9909` 始まりにするので、集計から外せる。スマホ（360×640）で開いて、画面を1回タップしてから戻る操作をすると出る。
- `/banner/check/*` と `/banner/demo/*` は `public/_headers` の `X-Robots-Tag: noindex` で検索結果に出さない（チェックページの HTML・`build_check.py` は変えていない）。`.html` 付きの URL は 307 で `.html` なしへ転送されるが、転送先にも noindex が付く。
- 打ち切りの判定（1本 1,000表示・タップ55件以上）は人が Metabase で見る。自動では止めない。

## ドメイン切替（後日）
1. Cloudflare Registrar で mietore.site 取得
2. Pages → Custom domains に追加
3. astro.config.mjs の `site` を https://mietore.site に変更して main へ
4. public/robots.txt の Sitemap 行も https://mietore.site/sitemap-index.xml に変更

## 未確定・中山確認（spec §11）
- [ ] プライバシーポリシー・利用規約の文面（受領後 noindex を外す）
- [ ] フッタの運営会社表記・サプリサイトURL
- [ ] FAQ 3（対象年齢）・7（データ）の表現
- [ ] /evidence の出典（書誌確認）・法務チェック（薬機法・景表法）
- [ ] 大学共同研究の記述可否（現状「準備中」）
- [ ] ゲームルール表現: トップは簡略版（ならんだ縞模様→ぜんぶ消す）、/play/game は実ルール（同じ模様2つ・3直線以内）。粒度差の可否
- [ ] /play/streak クエスト説明（スクショのみから記述）の正確性
- [ ] Lighthouse 実測値: perf 84-93（変動あり） / a11y 92（2026-08-21）

## Cloudflare初期設定（Workers・2026-10-02 移行）
1. GitHub: private リポジトリ `s-nakayama-il/mietore-site`。WSL の SSH 鍵（`~/.ssh/id_ed25519.pub`）を GitHub → Settings → SSH and GPG keys に登録し `git@github.com:s-nakayama-il/mietore-site.git` へ push
2. Worker の作成とデプロイ: 設定は `wrangler.toml`（`main` = `src/worker.ts`、`[assets]` = `./dist`、`[[d1_databases]]` = `mietore-mm`）。`npm run build && npx wrangler deploy` で `https://mietore-site.<subdomain>.workers.dev` に出る（https://developers.cloudflare.com/workers/static-assets/ ）
   - secret: `npx wrangler secret put STATS_KEY`（https://developers.cloudflare.com/workers/configuration/secrets/ ）
   - `compatibility_flags = ["assets_navigation_has_no_effect"]` は外さない。外すと、ブラウザの移動（`Sec-Fetch-Mode: navigate`）で `/app` が Worker を通らず 404 ページになる（https://developers.cloudflare.com/workers/configuration/compatibility-flags/ ）
3. Workers Builds（GitHub連携）: Worker 名は `wrangler.toml` の `name`（`mietore-site`）と同じにする。Build command `npm run build`／Deploy command `npx wrangler deploy`／ビルドの変数 `NODE_VERSION=24`（Pages と違い、実行時の変数とビルド時の変数は別）。`main` push で本番デプロイ（https://developers.cloudflare.com/workers/ci-cd/builds/ ）
4. 本番URL: https://mietore.site （Worker の Custom Domain。https://developers.cloudflare.com/workers/configuration/routing/custom-domains/ ）
5. Web Analytics: Analytics & Logs → Web Analytics → 発行 token を `src/layouts/Base.astro` の beacon タグに設定済み（サイトの hostname は Pages 時代の `mietore-site.pages.dev` で登録してある）
6. 動作確認コマンド:
   ```bash
   U=https://mietore.site
   curl -sL -o /dev/null -w '%{http_code}\n' $U/
   curl -s -o /dev/null -D - -A "Mozilla/5.0 (iPhone)" $U/app | grep -i location   # App Store
   curl -s -o /dev/null -D - -A "Mozilla/5.0 (Linux; Android 14)" $U/app | grep -i location   # Google Play
   curl -s -o /dev/null -D - $U/app | grep -i location   # /download
   ```

## Pages へ戻す手順
Pages プロジェクト `mietore-site` は戻し先として残してある（消さない）。本番が Worker で問題が出たときは、次の順に戻す。
1. Worker `mietore-site` の Custom Domain から `mietore.site` を外す（https://developers.cloudflare.com/workers/configuration/routing/custom-domains/ ）
2. Pages プロジェクト `mietore-site` の Custom domains に `mietore.site` を足し直す（Cloudflare が CNAME を作る。https://developers.cloudflare.com/pages/configuration/custom-domains/ ）
3. 応答が Pages の時と同じに戻ったことを確かめる。Pages の本番 deployment が移行前のもの（`898c8417-0fb1-4f3f-9eea-28c695c14554`）のままであることは `npx wrangler pages deployment list --project-name mietore-site` で見る
4. 戻した時刻と、エラーだった時間を記録する

`functions/` の3ファイルは Workers 移行でも無改変のため、Pages のビルドはそのまま通る（`wrangler.toml` を Pages 用に戻す場合は `pages_build_output_dir = "dist"` を書き、`main`・`[assets]`・`compatibility_flags` を外す）。
