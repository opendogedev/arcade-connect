# ARCADE connect kit

Lets any website pair with the **ARCADE app** and ask it to sign: sign-in messages, PSBTs, batches.
doginals.lol uses this to offer the ARCADE app as a wallet. It's yours to take, change and ship. MIT.

It speaks ARCADE's own site-signing protocol (arcade-v1 `crates/arcaded/src/sitesign.rs`, link number from
`siteid.rs`), so the app needs no change. Nothing in it is ours except the code.

| File | What it is |
|---|---|
| [`arcade-connect.ts`](arcade-connect.ts) | The page side. One file, no dependencies (WebCrypto X25519, AES-256-GCM, SHA-256). Pairing code + 6-digit number, sealed requests, answers matched by id. |
| [`id_box.rs`](id_box.rs) | A relay: the two mailboxes (`box_put`, `box_take`) as a standalone axum module, same limits as an ARCADE node. |
| [`DMP-IN-ARCADE.md`](DMP-IN-ARCADE.md) | How ARCADE can show (and buy) ÐMP listings for Dogecoin inscriptions. |
| [`dns-sites/`](dns-sites/) | A patch so ARCADE opens sites saved in a name's own dns records, next to its deploys. |
| [`dmp-listings/`](dmp-listings/) | A patch so ARCADE reads ÐMP listings from its own chain and shows them. Not compiled yet. |

## Get it

```
git clone https://github.com/opendogedev/arcade-connect
```

On Arcade Git, with an arcade running and `scripts/git-remote-arcade` from arcade-v1 on your PATH:

```
git remote add arcade arcade::@<your tag>/arcade-connect
git push arcade main
```

## How it fits together

```
website (arcade-connect.ts) ──box_put / box_take──▶ relay ◀──/api/v1/id/box_*── ARCADE app
```

1. The page makes a one-time X25519 key and shows `arcadesign://<site>/<pairbox>?k=<key>&a=<relay origin>`
   as a QR code, with the 6-digit number. The person checks the app shows the same site and number.
2. The app leaves its hello in the pair box. Both sides derive K, the request box and the answer box.
3. Every request and answer is sealed under K. The relay only holds sealed boxes, ten minutes at most.

We pair without `v=2`, so on Dogecoin the app signs plain signmessage text, which every Dogecoin verifier
already checks. Supporting the bound v2 form (`site:` / `chain:` lines) is a small follow-up on our side.

## Why a relay, and the one change that would remove the need for it

`id.box_put` and `id.box_take` are already **Public** commands on an ARCADE node. What stops a website from
using a public node directly is the browser: the page API answers other websites with no
`Access-Control-Allow-Origin` (`page_cors` in `crates/arcaded/src/http.rs`), so a page can't read the reply.

If `id.box_put` and `id.box_take` answered any origin (`Access-Control-Allow-Origin: *`, plus the `OPTIONS`
preflight for `Content-Type: application/json`), every public ARCADE node could be a relay for every site,
and `id_box.rs` wouldn't be needed. They only ever hold sealed boxes, so opening them to other origins
exposes nothing. That's the one change we'd suggest upstream.

## Use it

```ts
import { createArcadeConnect } from './arcade-connect';

const arcade = createArcadeConnect({
  relay: 'https://api.command.dog/v1/id',     // where the page posts box_put / box_take
  appOrigin: 'https://api.command.dog',        // where the app posts (<origin>/api/v1/id/box_*)
  verifyAddress: (pubkey, address) => p2pkhAddress(pubkey) === address,   // bring your own
});

await arcade.pair({ onCode: ({ code, number }) => showQr(code, number) });
const signature = await arcade.signMessage('example.com sign-in\nTime: …');
const { txHex } = await arcade.signPsbt(psbtHex, { finalize: true });
```

`api.command.dog` runs `id_box.rs` and is open to any site that wants to use it. Running your own relay is just
as fine.

## What the app signs (from sitesign.rs)

Legacy P2PKH coins of its own key, with ALL, ALL|ANYONECANPAY or SINGLE|ANYONECANPAY. Every input it signs needs
`nonWitnessUtxo`. Inscription reveals only when named, with ALL, as a partial signature. Up to 50 PSBTs per `psbts`.

## Names

On doginals.lol, `@` means Dogecoin @ handles (Doginals `p:"at"`). We keep the ARCADE @tag the hello carries
but don't show it as an `@` name, so the two namespaces never collide. We'd love ARCADE to show Dogecoin
@ handles for Dogecoin addresses in the app.

## License

MIT. ARCADE's name and icon belong to ARCADE (arcade-nodes.com); doginals.lol uses the app icon from
arcade-v1 (MIT) with credit.
