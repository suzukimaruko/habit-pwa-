/**
 * security.js
 * アプリ全体のセキュリティユーティリティ
 *
 * ── 中学生向け解説 ──────────────────────────────────────────
 * このファイルは「悪意ある使い方」からアプリを守るための道具箱です。
 * 例えば、名前の欄に <script> みたいな文字を入れられても
 * ちゃんと無効化できるように処理しています。
 * ────────────────────────────────────────────────────────────
 */

/* ─── 1. 入力サニタイズ（悪意ある文字を無害化） ──────────── */

/**
 * テキスト入力から危険な文字を取り除く
 * 例: <script>alert("XSS")</script> → scriptalert("XSS")/script
 *     （< > がなくなってスクリプトとして実行されなくなる）
 */
export const sanitizeText = (str) => {
  if (typeof str !== 'string') return '';

  return str
    .replace(/[<>]/g, '')          // HTMLタグの < > を削除
    .replace(/javascript:/gi, '')  // javascript: スキームを削除
    .replace(/on\w+=/gi, '')       // onclick= などのイベント属性を削除
    .trim()
    .slice(0, 50);                 // 最大50文字に制限（異常な長さを防ぐ）
};

/**
 * 時刻フォーマットの検証（HH:MM 形式かチェック）
 * 例: "08:30" → OK, "99:99" → デフォルト値に戻す
 */
export const sanitizeTime = (str) => {
  if (typeof str !== 'string') return '08:00';
  const match = str.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return match ? str : '08:00';
};

/**
 * 絵文字のみ許可（テキストは入れない）
 * 最大2文字（絵文字は2文字分のスペースを使う）に制限
 */
export const sanitizeIcon = (str) => {
  if (typeof str !== 'string') return '⭐';
  const trimmed = str.trim();
  // 空ならデフォルト絵文字
  if (!trimmed) return '⭐';
  // 絵文字の範囲チェック（Unicode 絵文字ブロック）
  const emojiRegex = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic}){1,2}$/u;
  return emojiRegex.test(trimmed) ? trimmed : '⭐';
};

/**
 * カテゴリが許可リストに含まれているかチェック
 * 許可リスト以外の値は全部デフォルトに戻す
 */
const ALLOWED_CATS = ['work', 'mental', 'health'];
export const sanitizeCat = (str) => {
  return ALLOWED_CATS.includes(str) ? str : 'work';
};

/* ─── 2. localStorageデータの検証 ────────────────────────── */

/**
 * localStorageから読み込んだデータが「正しい形かどうか」を検証する
 * 悪意ある人がlocalStorageを直接書き換えても、アプリが壊れないようにする
 */
export const validateHabits = (data) => {
  // 配列でなければ拒否
  if (!Array.isArray(data)) return false;

  // 多すぎる習慣は拒否（異常データ対策）
  if (data.length > 100) return false;

  return data.every(h => {
    // 必須フィールドが全部あるかチェック
    if (typeof h !== 'object' || h === null) return false;
    if (typeof h.id !== 'string') return false;
    if (typeof h.name !== 'string') return false;
    if (!ALLOWED_CATS.includes(h.cat)) return false;
    if (typeof h.streak !== 'number' || h.streak < 0 || h.streak > 10000) return false;
    if (typeof h.completions !== 'object' || h.completions === null) return false;

    // completionsのキーが日付形式（YYYY-MM-DD）かチェック
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const keys = Object.keys(h.completions);
    if (keys.length > 1000) return false; // 異常に多いデータを拒否
    if (!keys.every(k => datePattern.test(k))) return false;

    return true;
  });
};

export const validateSettings = (data) => {
  if (typeof data !== 'object' || data === null) return false;
  const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;
  if (!timePattern.test(data.quietStart)) return false;
  if (!timePattern.test(data.quietEnd))   return false;
  if (typeof data.voiceEnabled !== 'boolean') return false;
  if (typeof data.voiceVolume !== 'number' || data.voiceVolume < 0 || data.voiceVolume > 1) return false;
  if (typeof data.voiceRate   !== 'number' || data.voiceRate   < 0.1 || data.voiceRate   > 10) return false;
  if (typeof data.voicePitch  !== 'number' || data.voicePitch  < 0   || data.voicePitch  > 2) return false;
  return true;
};

/* ─── 3. localStorageの安全な読み書き ────────────────────── */

/**
 * localStorageに安全に保存する
 * 容量オーバー（QuotaExceededError）も検知する
 */
export const secureSetItem = (key, value) => {
  try {
    // キー名も検証（英数字とハイフン・アンダーバーのみ）
    if (!/^[\w\-]+$/.test(key)) throw new Error('Invalid key');
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    if (e.name === 'QuotaExceededError') {
      console.warn('[Security] localStorage容量オーバー。古いキャッシュを削除します。');
      // 古いキャッシュ系のデータだけ削除（習慣データは保護）
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('cache_')) localStorage.removeItem(k);
      }
    }
    return false;
  }
};

/**
 * localStorageから安全に読み込む
 * JSONパース失敗・検証失敗なら null を返す
 */
export const secureGetItem = (key, validator = null) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw);

    // バリデーター関数が渡された場合は検証する
    if (validator && !validator(parsed)) {
      console.warn(`[Security] ${key} のデータが不正です。リセットします。`);
      localStorage.removeItem(key); // 不正データは削除
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
};

/* ─── 4. レートリミッター（連打対策） ───────────────────── */

/**
 * 同じ操作を短時間に何度もできないようにする
 * 例: 音声ボタンを1秒以内に連打しても1回しか発動しない
 */
export class RateLimiter {
  constructor(limitMs = 1000) {
    this.limitMs = limitMs; // この時間（ミリ秒）は同じ操作をブロック
    this.lastCalled = {};
  }

  canCall(key) {
    const now = Date.now();
    const last = this.lastCalled[key] || 0;
    if (now - last < this.limitMs) return false;
    this.lastCalled[key] = now;
    return true;
  }
}

// グローバルで使うレートリミッターのインスタンス
export const rateLimiter = new RateLimiter(800);

/* ─── 5. 通知テキストのサニタイズ ───────────────────────── */

/**
 * 通知やSpeechで使うテキストを安全にする
 * 制御文字などを除去する
 */
export const sanitizeNotifText = (str) => {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\x00-\x1F\x7F]/g, '') // 制御文字を削除
    .slice(0, 100);                    // 最大100文字
};
