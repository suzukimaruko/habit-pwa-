# 習慣トラッカー ChainHabit - PWA公開手順

## 📁 ファイル構成
```
habit-pwa/
├── public/
│   ├── icon.svg       ← アプリアイコン（SVG）
│   ├── icon-192.png   ← アプリアイコン（小）
│   └── icon-512.png   ← アプリアイコン（大）
├── src/
│   ├── main.jsx       ← エントリーポイント
│   ├── App.jsx        ← ルートコンポーネント
│   └── ChainHabit.jsx ← メインアプリ
├── index.html
├── vite.config.js
└── package.json
```

---

## 🚀 デプロイ手順（Vercel・無料）

### ステップ1：Node.js をインストール（まだの場合）
https://nodejs.org から LTS版をダウンロード

### ステップ2：依存パッケージをインストール
```bash
cd habit-pwa
npm install
```

### ステップ3：ローカルで動作確認
```bash
npm run dev
```
→ http://localhost:5173 で確認できる

### ステップ4：GitHubにアップロード
```bash
git init
git add .
git commit -m "first commit"
git branch -M main
git remote add origin https://github.com/あなたのユーザー名/habit-pwa.git
git push -u origin main
```

### ステップ5：Vercelでデプロイ（無料）
1. https://vercel.com にアクセスしてGitHubでログイン
2. 「Add New Project」→ habit-pwa リポジトリを選択
3. そのまま「Deploy」ボタンを押す
4. 1〜2分でURLが発行される（例: habit-pwa.vercel.app）

---

## 📱 スマホへのインストール方法

### Androidの場合
1. Chromeで発行されたURLを開く
2. 右上メニュー「…」→「ホーム画面に追加」

### iPhoneの場合
1. Safariで発行されたURLを開く
2. 下の共有ボタン → 「ホーム画面に追加」

---

## ✅ PWAの主な機能
- オフラインでも動く（Service Worker）
- ホーム画面からアプリとして起動できる
- データはブラウザのlocalStorageに保存（消えない）
- 音声リマインド・ブラウザ通知対応
- 静音タイム自動判定

---

## 🔧 カスタマイズしたい場合
- アプリ名の変更 → `vite.config.js` の `name` を編集
- テーマカラー変更 → `theme_color` の `#6C8EFF` を変更
- 習慣のデフォルトを変える → `ChainHabit.jsx` の `DEFAULT_HABITS` を編集
