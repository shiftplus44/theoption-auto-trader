# theoption-auto-trader

自分専用の theoption お試し（デモ）自動判定ツールです。

## できること
- iPhoneのScriptableで実行
- USD/JPYを200MA・20MA・RSI・ボリンジャーバンド・日足・経済指標で判定
- HIGH / LOW / 見送りを自動判定
- 条件がそろった時だけ、確認後にデモ注文

## 注意
- お試し環境専用です。リアル注文はできません。
- APIキーはコードに書きません。Scriptable実行時にiPhone内へ保存します。
- 勝率を保証するものではありません。

## ファイル
- `scriptable/main.js`: Scriptable用コード
- `safari/index.html`: Safari用HTML
- `docs/strategy.md`: 売買ルール
