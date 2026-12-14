// ブラウザ用のイベントストア（IndexedDB ＋ WebCrypto）
// 鍵は「取り出せない」AES-GCM の CryptoKey として IndexedDB に置く。JS からも鍵の中身は読めない。
// 平文で残すのはイベント ID だけ。追加は ID が同じなら無視するので、何回入れても1件（冪等）。

const DB_NAME = 'sotsupachi';
const VERSION = 1;
// データの世代。これより古い端末のデータは、次に開いたときに一度だけ消す。
// 1: 2026-12-14 本人の指定（公開直後に試しに入れた記録を消す）
const DATA_EPOCH = 1;

function req(r) {
  return new Promise((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
}

function openDb() {
  const r = indexedDB.open(DB_NAME, VERSION);
  r.onupgradeneeded = () => {
    const db = r.result;
    if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
  };
  return req(r);
}

const enc = new TextEncoder(), dec = new TextDecoder();

export class WebEventStore {
  static async open() {
    const s = new WebEventStore();
    s.db = await openDb();
    s.key = await s.#meta('key');
    if (!s.key) {
      s.key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await s.#setMeta('key', s.key);
    }
    s.device = (await s.#meta('device')) ?? crypto.randomUUID();
    await s.#setMeta('device', s.device);
    if ((await s.#meta('epoch')) !== DATA_EPOCH) {
      s.wiped = (await req(s.#tx('events').count())) > 0;
      await req(s.#tx('events', 'readwrite').clear());
      await s.#setMeta('epoch', DATA_EPOCH);
    }
    return s;
  }

  /** この端末の記録をすべて消す（鍵と端末 ID も作り直す）。元には戻せない */
  async reset() {
    this.db.close();
    await new Promise((ok, ng) => {
      const r = indexedDB.deleteDatabase(DB_NAME);
      r.onsuccess = () => ok();
      r.onerror = () => ng(r.error);
      r.onblocked = () => ng(new Error('ほかのタブで卒パチが開いているので消せない。ほかのタブを閉じてからもう一度'));
    });
    return WebEventStore.open();
  }

  #tx(store, mode = 'readonly') {
    return this.db.transaction(store, mode).objectStore(store);
  }

  #meta(k) { return req(this.#tx('meta').get(k)); }
  #setMeta(k, v) { return req(this.#tx('meta', 'readwrite').put(v, k)); }

  async add(events) {
    let n = 0;
    for (const e of events) {
      const exists = await req(this.#tx('events').getKey(e.id));
      if (exists !== undefined) continue;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(e.id) }, this.key, enc.encode(JSON.stringify(e)));
      try {
        await req(this.#tx('events', 'readwrite').add({ id: e.id, iv, ct: new Uint8Array(ct) }));
        n++;
      } catch (err) {
        if (err?.name !== 'ConstraintError') throw err;
      }
    }
    return n;
  }

  async all() {
    const rows = await req(this.#tx('events').getAll());
    return Promise.all(rows.map(async (r) => {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.iv, additionalData: enc.encode(r.id) }, this.key, r.ct);
      return JSON.parse(dec.decode(pt));
    }));
  }
}

/** 画面の確認・テスト用（保存しない） */
export class MemoryEventStore {
  constructor(events = [], device = 'demo') { this.events = [...events]; this.device = device; }
  async add(events) {
    let n = 0;
    for (const e of events) if (!this.events.some((x) => x.id === e.id)) { this.events.push(e); n++; }
    return n;
  }
  async all() { return [...this.events]; }
  async reset() { return new MemoryEventStore([], this.device); }
}
