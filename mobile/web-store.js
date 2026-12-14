// ブラウザ用のイベントストア（IndexedDB ＋ WebCrypto）
// 鍵は「取り出せない」AES-GCM の CryptoKey として IndexedDB に置く。JS からも鍵の中身は読めない。
// 平文で残すのはイベント ID だけ。追加は ID が同じなら無視するので、何回入れても1件（冪等）。

const DB_NAME = 'sotsupachi';
const VERSION = 1;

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
    return s;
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
}
