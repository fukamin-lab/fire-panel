# Fireのホーム用アプリ

「時計＆天気」と「KOTODAMA」をホームから1回タップで、横向きの全画面として開く小さなAndroidアプリです。Amazon WebViewを使い、時計＆天気1.1.0は画面をAPKに内蔵してFire単体で動きます。KOTODAMAは既存のPC側Webページを表示します。バージョン1.0.1から、アプリが表示されている間は自動消灯を防ぎます。OSの通常の画面消灯時間・自動起動・Tailscale設定は変更しません。

| アプリ | パッケージ | 保存するAPK |
| --- | --- | --- |
| 時計＆天気 | `local.fukamin.weatherdesk` | `.runtime/android-apps/clock-weather.apk` |
| KOTODAMA | `local.fukamin.kotodamadesk` | `.runtime/android-apps/kotodama.apk` |

ホームへ戻るには画面の下端から上へ短くスワイプして、丸いホームボタンを押します。接続できない場合はアプリ内の再試行ボタンを使います。

画面保持にはAndroidの [`FLAG_KEEP_SCREEN_ON`](https://developer.android.com/develop/background-work/background-tasks/awake/screen-on) を使います。ホームや別アプリへ移動すると通常の消灯設定が適用されます。電源ボタンによる手動消灯はできます。

## 接続とデータの扱い

- 時計＆天気1.1.0は、アプリ内に組み込んだ画面を `https://appassets.androidplatform.net/weather` として扱います。この固定originと許可した5ファイルだけをアプリが返し、未知のパスは404とします。ファイルURLや端末のファイルアクセスは使いません。PCのアドレス・サーバー・登録Cookieに依存しません。
- 天気はFireからOpen-Meteoへ設定した代表地点で直接取得します（初期値は東京駅周辺。ビルド時に `.runtime/weather-location.json` があれば、その地点をアプリへ組み込みます）。CSPで通信先を同APIに限定し、HTTPを許可しません。直近の公開天気データだけをアプリ内のlocalStorageへ保存し、再起動時に型・時刻・日付を再検証します。破損、未来、6時間経過、昨日のデータを現在値として扱いません。
- KOTODAMAは既存のprivate-accessステータスから得た非公開HTTPS入口だけを開きます。アカウント登録・公開設定・PC側のコードは変更しません。
- URLはビルド時に各APKへ固定し、外から渡すIntentで変更できません。私的ホスト名を含むKOTODAMA生成ファイルは `.runtime` または当該ビルド用のOS一時領域内だけに保存します。
- アプリの権限はINTERNETのみ。JavaScriptブリッジ・端末ファイルアクセス・コンテンツアクセス・第三者Cookieは使いません。証明書エラーを無視せず、HTTPは許可しません。
- 外部のWebリンクを本人がタップした場合はSilkを開きます。専用アプリにはファイル選択・ダウンロード処理を実装していません。KOTODAMAのファイル転送は既存のSilk入口を使ってください。
- 起動時の表示とPC接続、デッキ切替は実機で確認済みです。音量・ファイル転送・全タイル・長時間点灯は未検証です。電卓タップは受付表示が出ましたが、今回PC側のプロセスは確認できていません。

## ビルド

PowerShell 7、PATH上のJDK 17 (`java` / `javac` / `keytool`) が必要です。KOTODAMAを含める場合は既存private-accessステータスが正常であることも確認します。Android Studio、Gradle、追加npm依存は使いません。

```powershell
pwsh -NoProfile -File .\scripts\prepare-android-tools.ps1
pwsh -NoProfile -File .\scripts\build-home-apps.ps1
```

時計＆天気だけをビルドする場合は `-App weather` を付けます。この場合はKOTODAMA・Tailscale・PCのWi-Fi設定を読みません。

公式Google MavenからAAPT2 8.10.1-12782657、R8 8.10.21、apksig 8.10.1を、AOSPからAndroid API 28のスタブを取得します。配布チェックサム／Git blobと照合し、ビルド前にも固定SHA-256を確認します。依存と出典記録は `.tools/android-build` に保存します。

`build-home-apps.ps1` はURL許可境界テスト、Java 8向けのコンパイル、DEX・リソース生成、APK署名と検証を行います。最低API 26、ターゲットAPI 28。ネイティブライブラリーを含まないため、この32bit Fireで動きます。

## 更新・再登録

接続した対象端末を確認してから、各APKを `adb -s <確認した端末ID> install -r <APKの絶対パス>` で更新します。同じ署名を保持するため、アプリの保存情報を消すアンインストールは不要です。

時計＆天気1.1.0は端末登録が不要です。次のスクリプトは旧版との互換用で、1.1.0以降を検出すると登録不要と案内して終了します。

```powershell
pwsh -NoProfile -File .\scripts\connect-home-apps.ps1
```

時計＆天気1.1.0はPCのWi-Fiアドレス変更の影響を受けません。KOTODAMAの非公開入口が変わった場合は、そのAPKだけ再ビルドが必要です。スクリプトは設定不一致を自動的に書き換えません。

## 保存物

- `.runtime/android-apps`: インストール済みAPKとハッシュの記録。納品物として保持します。非公開の接続先を含むためGitに追加しません。
- `.runtime/android-signing`: 継続更新に必要な署名鍵。パスワードは現在のWindowsユーザーのDPAPIで保護します。**削除・共有・Git追加をしないでください。**
- `.tools/android-build`: 再利用する公式ビルド依存。ライセンス通知と出典記録を保持します。
- OS一時領域の `codex-fire-desk-build-*`: 実行ごとに作成される一時ビルド出力。作成記録・中身・範囲外参照がないことを確認してから通常削除できます。旧ビルドの `.runtime/android-build/work-*` は自動削除しません。
- `.runtime/verification`: 端末の表示証拠。KOTODAMA画像には個人のデッキ内容があるためローカル保存のみです。

アプリの停止後も登録を保持したホームからの再起動、時計の最新データ表示、KOTODAMAのデッキとPC接続表示を、2026-10-19の実機で確認しました。Web側の自動テスト17件と、ビルド時のURL許可境界テストが通っています。

2026-10-20の1.0.1更新では、次を実機で確認しました。

- 両APKを同じ署名で上書き更新し、インストール後のバージョン名1.0.1・コード2を読取。
- 消灯時間15秒に対し、各アプリを25秒以上無操作で表示。画面がONのままで、表示中のアプリが画面保持を所有していることを画面とOS状態で確認。充電中の常時点灯設定は0（オフ）。
- ホームへの遷移完了後は画面保持の所有者がなくなり、時計＆天気へ戻ると同アプリが保持。
- 通常の消灯時間1800000ms（30分）へ復元。長時間の連続点灯は未検証。

読取記録は `.runtime/verification/screen-on-weather.json`、`screen-on-kotodama.json`、`screen-on-settings.json`、表示証拠は同フォルダーの `fire-weather-screen-on.png` と `fire-kotodama-screen-on.png` にローカル保存しています。

2026-10-26の時計＆天気1.1.0では、署名・梱包ファイル・URL許可境界と自動テスト20件を確認して上書き更新しました。本人がホームから開いた後、PC側サーバー停止中のFire実画面でも天気の表示と時計の進行、画面保持を確認しました。記録は `.runtime/verification/weather-repair-20261026.json`、画像は `fire-weather-standalone.png` と `fire-weather-standalone-after2min.png` です。Fire自体のWi-Fiを切断した試験と、長時間の連続運転は未実施です。
