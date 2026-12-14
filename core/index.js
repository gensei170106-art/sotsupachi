// 共通コアの入口。モバイル（PWA / Android WebView）・デスクトップ・CLI はすべてここから読み込む。
// このフォルダは OS・UI・保存先に依存しない（Node の組み込みもブラウザの API も使わない。乱数 UUID だけ globalThis.crypto）。
export * from './dates.js';
export * from './money.js';
export * from './settings.js';
export * from './tapering.js';
export * from './savings.js';
export * from './stats.js';
export * from './triggers.js';
export * from './effects.js';
export * from './gacha.js';
export * from './haptics.js';
export * from './events.js';
export * from './service.js';
export * from './mask.js';
