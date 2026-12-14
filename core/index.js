// 共通コアの入口。モバイル（PWA / Android WebView）・デスクトップ・CLI はすべてここから読み込む。
// このフォルダは OS・UI・保存先に依存しない（Node の組み込みもブラウザの API も使わない。乱数 UUID だけ globalThis.crypto）。
export * from './dates.js?v=2c0e8f1e17';
export * from './money.js?v=2c0e8f1e17';
export * from './settings.js?v=2c0e8f1e17';
export * from './tapering.js?v=2c0e8f1e17';
export * from './savings.js?v=2c0e8f1e17';
export * from './stats.js?v=2c0e8f1e17';
export * from './triggers.js?v=2c0e8f1e17';
export * from './effects.js?v=2c0e8f1e17';
export * from './gacha.js?v=2c0e8f1e17';
export * from './haptics.js?v=2c0e8f1e17';
export * from './events.js?v=2c0e8f1e17';
export * from './service.js?v=2c0e8f1e17';
export * from './mask.js?v=2c0e8f1e17';
