/**
 * arcade-connect: let any website pair with the ARCADE app and ask it to sign. MIT.
 *
 * The page side of ARCADE's site-signing protocol (arcade-v1 `crates/arcaded/src/sitesign.rs` and the
 * link number in `siteid.rs`). One file, no dependencies: WebCrypto only (X25519, AES-256-GCM, SHA-256).
 *
 *   const arcade = createArcadeConnect({ relay: 'https://api.example.com/v1/id', appOrigin: 'https://api.example.com' });
 *   const pairing = await arcade.pair({ onCode: ({ code, number }) => showQr(code, number) });
 *   const sig = await arcade.signMessage('hello');                       // Dogecoin signmessage, base64
 *   const { psbtHex, txHex } = await arcade.signPsbt(psbtHex, { finalize: true });
 *
 * `relay` is where this page reaches the two mailboxes (`box_put` / `box_take`, answering `{ok, result}`).
 * `appOrigin` is the bare https origin the app posts to (`<appOrigin>/api/v1/id/box_*`, no path allowed):
 * an ARCADE node that lets websites use its boxes, or your own relay (see id_box.rs).
 *
 * Paired without `v=2`: on Dogecoin the app signs plain signmessage text, which every Dogecoin verifier checks.
 */

export interface ArcadePairing {
  host: string;
  /** K, hex. Lets this page ask the app; every ask still needs a yes in the app. */
  key: string;
  req: string;
  res: string;
  address: string;
  pubkey: string;
  chain: string;
  /** The account's ARCADE @tag, if it has one. */
  tag: string | null;
  pairedAt: number;
}

export interface ArcadeCode {
  /** Show as a QR code and as copyable text. */
  code: string;
  /** The 6-digit number the app must also show. */
  number: string;
  expiresAt: number;
}

export interface InputToSign {
  inputIndex: number;
  sighashType?: number;
}

export interface ArcadeConnectOptions {
  relay: string;
  appOrigin: string;
  /** Chain the hello must be for. Default "doge". */
  chain?: string;
  /** Where the pairing is kept. Default localStorage; pass null to keep it in memory only. */
  storage?: Storage | null;
  storageKey?: string;
  /**
   * Check the app's address belongs to its public key (P2PKH hash160). Strongly recommended; plug in your
   * own Base58Check + RIPEMD-160 (e.g. bitcoinjs-lib `payments.p2pkh`). The pairing is refused on false.
   */
  verifyAddress?: (pubkeyHex: string, address: string, chain: string) => boolean | Promise<boolean>;
  pollMs?: number;
}

const enc = new TextEncoder();
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
function unhex(h: string): Uint8Array {
  const s = h.trim().toLowerCase();
  if (!/^([0-9a-f]{2})*$/.test(s)) throw new Error('ARCADE: bad hex');
  const o = new Uint8Array(s.length / 2);
  for (let i = 0; i < o.length; i++) o[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return o;
}
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
function unb64(s: string): Uint8Array {
  const t = atob(s);
  const o = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i);
  return o;
}
function cat(...p: Uint8Array[]): Uint8Array {
  const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of p) {
    o.set(x, i);
    i += x.length;
  }
  return o;
}
const sha = async (...p: Uint8Array[]) => new Uint8Array(await crypto.subtle.digest('SHA-256', cat(...p) as BufferSource));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** siteid::link_number(pairbox, page key hex). */
export async function linkNumber(pairbox: string, pageKeyHex: string): Promise<string> {
  const h = await sha(enc.encode('ARCADE/link\0'), enc.encode(pairbox), enc.encode('\0'), enc.encode(pageKeyHex.toLowerCase()));
  return String((((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0) % 1_000_000).padStart(6, '0');
}

const box = async (k: Uint8Array, what: 'req' | 'res') => hex((await sha(enc.encode(`ARCADE/sign/${what}\0`), k)).slice(0, 16));
const aes = (k: Uint8Array) => crypto.subtle.importKey('raw', k as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

async function seal(k: Uint8Array, v: unknown) {
  const n = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: n as BufferSource }, await aes(k), enc.encode(JSON.stringify(v)) as BufferSource);
  return { n: hex(n), c: b64(new Uint8Array(c)) };
}

async function open(k: Uint8Array, m: { n?: unknown; c?: unknown }): Promise<Record<string, unknown>> {
  if (typeof m.n !== 'string' || typeof m.c !== 'string') throw new Error('ARCADE: unsealed message');
  const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unhex(m.n) as BufferSource }, await aes(k), unb64(m.c) as BufferSource);
  return JSON.parse(new TextDecoder().decode(p));
}

export function createArcadeConnect(opts: ArcadeConnectOptions) {
  const relay = opts.relay.replace(/\/$/, '');
  const appOrigin = opts.appOrigin.replace(/\/$/, '');
  if (!/^https:\/\/[^/]+$/.test(appOrigin)) throw new Error('appOrigin must be https://host with no path');
  const chain = opts.chain ?? 'doge';
  const store = opts.storage === undefined ? (typeof localStorage === 'undefined' ? null : localStorage) : opts.storage;
  const storeKey = opts.storageKey ?? 'arcade-connect-pairing-v1';
  const pollMs = opts.pollMs ?? 1500;
  let memory: ArcadePairing | null = null;

  async function call(cmd: 'box_put' | 'box_take', body: Record<string, string>) {
    const r = await fetch(`${relay}/${cmd}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const v = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: Record<string, unknown>; error?: string };
    if (!r.ok || v.ok !== true) throw new Error(`ARCADE relay: ${v.error || r.status}`);
    return v.result ?? {};
  }
  async function take(b: string): Promise<string[]> {
    const m = (await call('box_take', { box: b })).msgs;
    return Array.isArray(m) ? m.filter((x): x is string => typeof x === 'string') : [];
  }

  function pairing(): ArcadePairing | null {
    if (memory) return memory;
    try {
      const p = JSON.parse(store?.getItem(storeKey) || 'null') as ArcadePairing | null;
      return p && p.host === location.host ? p : null;
    } catch {
      return null;
    }
  }

  function forget(): void {
    memory = null;
    store?.removeItem(storeKey);
  }

  /** Show `onCode` to the person, then wait (5 minutes) for the app's hello. */
  async function pair(p: { onCode: (c: ArcadeCode) => void; signal?: AbortSignal }): Promise<ArcadePairing> {
    const kp = (await crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])) as CryptoKeyPair;
    const pk = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const pairbox = hex(crypto.getRandomValues(new Uint8Array(16)));
    const host = location.host;
    const expiresAt = Date.now() + 5 * 60_000;
    p.onCode({ code: `arcadesign://${host}/${pairbox}?k=${hex(pk)}&a=${appOrigin}`, number: await linkNumber(pairbox, hex(pk)), expiresAt });
    while (Date.now() < expiresAt) {
      if (p.signal?.aborted) throw new Error('ARCADE pairing cancelled');
      for (const m of await take(pairbox).catch(() => [] as string[])) {
        const h = JSON.parse(m) as { apk?: string; n?: string; c?: string };
        if (typeof h.apk !== 'string') continue;
        const apk = unhex(h.apk);
        const theirs = await crypto.subtle.importKey('raw', apk as BufferSource, { name: 'X25519' }, false, []);
        const params: EcdhKeyDeriveParams = { name: 'X25519', public: theirs };
        const shared = new Uint8Array(await crypto.subtle.deriveBits(params, kp.privateKey, 256));
        const k = await sha(enc.encode('ARCADE/sign\0'), shared, apk, pk);
        const hello = await open(k, h);
        const address = String(hello.address ?? '');
        const pubkey = String(hello.pubkey ?? '').toLowerCase();
        if (hello.chain !== chain || !address || !/^[0-9a-f]{66}$/.test(pubkey)) throw new Error('ARCADE: the app answered for another chain or without a key');
        if (opts.verifyAddress && !(await opts.verifyAddress(pubkey, address, chain))) {
          throw new Error('ARCADE: the address the app sent does not belong to its key. Not paired.');
        }
        const out: ArcadePairing = {
          host, key: hex(k), req: await box(k, 'req'), res: await box(k, 'res'), address, pubkey, chain,
          tag: typeof hello.tag === 'string' && hello.tag ? hello.tag : null, pairedAt: Date.now(),
        };
        memory = out;
        store?.setItem(storeKey, JSON.stringify(out));
        return out;
      }
      await sleep(pollMs);
    }
    throw new Error('The ARCADE pairing code ran out');
  }

  // One poller per answer box (box_take empties it), answers matched by id.
  const waiting = new Map<string, (v: Record<string, unknown>) => void>();
  const early = new Map<string, Record<string, unknown>>();
  let polling = false;
  async function poll(p: ArcadePairing) {
    if (polling) return;
    polling = true;
    try {
      while (waiting.size) {
        for (const m of await take(p.res).catch(() => [] as string[])) {
          try {
            const a = await open(unhex(p.key), JSON.parse(m));
            const id = String(a.id ?? '');
            const w = waiting.get(id);
            if (w) {
              waiting.delete(id);
              w(a);
            } else if (id) early.set(id, a);
          } catch {
            /* not ours */
          }
        }
        if (waiting.size) await sleep(pollMs);
      }
    } finally {
      polling = false;
    }
  }

  async function ask(body: Record<string, unknown>, label: string, timeoutMs = 9 * 60_000) {
    const p = pairing();
    if (!p) throw new Error('ARCADE: not paired');
    const id = `s${hex(crypto.getRandomValues(new Uint8Array(6)))}`;
    await call('box_put', { box: p.req, msg: JSON.stringify(await seal(unhex(p.key), { ...body, id, label })) });
    const a = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const got = early.get(id);
      if (got) return early.delete(id), resolve(got);
      const t = setTimeout(() => (waiting.delete(id), reject(new Error('ARCADE: no answer from the app'))), timeoutMs);
      waiting.set(id, (v) => (clearTimeout(t), resolve(v)));
      void poll(p);
    });
    if (a.ok !== true) throw new Error(`ARCADE: ${typeof a.error === 'string' ? a.error : 'refused'}`);
    return a;
  }

  return {
    pair,
    pairing,
    forget,
    /** Plain signmessage form (v1 pairing): base64 signature over `message`. */
    async signMessage(message: string, label = 'Sign a message'): Promise<string> {
      const a = await ask({ type: 'message', chain, message }, label);
      if (typeof a.signature !== 'string' || (typeof a.signed === 'string' && a.signed !== message)) {
        throw new Error('ARCADE: unexpected message signature form');
      }
      return a.signature;
    },
    /** PSBT as hex or base64. finalize: true returns txHex as well. */
    async signPsbt(psbt: string, o: { inputsToSign?: InputToSign[]; finalize?: boolean; label?: string } = {}) {
      const a = await ask(
        { type: 'psbt', chain, psbt, finalize: o.finalize ?? false, ...(o.inputsToSign?.length ? { inputToSign: o.inputsToSign } : {}) },
        o.label ?? 'Sign a transaction',
      );
      return { psbtHex: String(a.psbtHex ?? ''), txHex: typeof a.txHex === 'string' ? a.txHex : undefined };
    },
    /** Up to 50 PSBTs on one yes. */
    async signPsbts(items: { psbt: string; inputsToSign?: InputToSign[]; finalize?: boolean }[], label = 'Sign transactions') {
      const psbts = items.map((x) => ({ psbt: x.psbt, finalize: x.finalize ?? false, ...(x.inputsToSign?.length ? { inputToSign: x.inputsToSign } : {}) }));
      const a = await ask({ type: 'psbts', chain, psbts }, label);
      const r = Array.isArray(a.results) ? (a.results as Record<string, unknown>[]) : [];
      return r.map((x) => ({ psbtHex: String(x.psbtHex ?? ''), txHex: typeof x.txHex === 'string' ? x.txHex : undefined }));
    },
  };
}
