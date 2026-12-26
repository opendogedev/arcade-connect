# Showing ÐMP listings in ARCADE

ÐMP is an open, on-chain order book for Dogecoin inscriptions. Every listing and bid is a Dogecoin
transaction, the spec is CC0, and any wallet or indexer can show and fill orders without asking anyone.
ARCADE users can already buy ÐMP listings on doginals.lol with the ARCADE app. This page is how ARCADE can
show those listings itself, from the quickest step to the one that needs no trust in us at all.

Spec, reference code and test vectors: https://github.com/jonheaven/dmp (start with `IMPLEMENTERS.md`).

## 1. Link out (an afternoon)

When the app or explorer shows a Dogecoin inscription, add **Buy on doginals.lol**:

```
https://doginals.lol/inscription/<inscription id>
```

The person pairs the ARCADE app there and approves the purchase in the app. No ÐMP code in ARCADE.

## 2. Read the book from an index (a few days)

dogex, our open Dogecoin index, serves the book:

| Call | Answer |
|---|---|
| `GET https://dogex.command.dog/api/doginals/dmp/listings?status=active&page_size=50&offset=0` | Live listings. Also `owner=<address>`, `min_price`, `max_price` (koinu). |
| `GET https://dogex.command.dog/api/doginals/dmp/listing/<inscription id>` | The listing on one inscription, if any. |
| `GET https://dogex.command.dog/api/dmp/psdt/<inscription id>` | The canonical seller PSDT for a live compact order (the listed dog's id or the list's id), rebuilt from dogex's own node. |
| `GET https://dogex.command.dog/api/dmp/bids/<inscription id>` | Live bids on an inscription. |

Each listing has `listed_inscription_id`, `seller`, `price_koinu`, `status`, `block_height` and the fee terms.
This is fine for showing a book, but it trusts our server, so it should be treated as a stepping stone.

## 3. Index ÐMP from the chain (the real answer)

ARCADE already keeps its own Dogecoin chain and walks ord, so it can read ÐMP itself and trust nobody. A patch that does
this for binary listings is in [`dmp-listings/`](dmp-listings/) (view only, not compiled yet). The whole job:

- **Compact orders** (`compact-orders.md`): a `list` inscription carries the seller's SINGLE|ANYONECANPAY
  (`0x83`) signature, key, dog outpoint, price and payout. The indexer rebuilds the same seller PSDT
  byte-for-byte from its own node and checks the signature.
- **Binary orders** (§18, §20): asks and bids in one 80-byte OP_RETURN, read from block 6,500,600.
- **Location is ord FIFO**, and fills are layout-agnostic: only `in[1]`/`out[1]` (the seller's binding) are
  fixed; where the dog lands decides sale vs cancel.
- Check against `vectors/` with `reference/dmp_binary.py` and `reference/dmp_v2_reconstruct.py`.

**Buying inside ARCADE.** A fill keeps the seller's `in[1]`/`out[1]` and adds the buyer's coins and an output
for the dog at the buyer's address. The ARCADE app already signs ALL on its own P2PKH coins, so it can sign
the buyer's side of a fill as it is today. ARCADE would only need the builder (§8.2, §8.4).

**Fees on the wire are always paid in full.** Each output under 0.01 Ð adds 0.01 Ð to the required fee on
Dogecoin (Core's soft-dust rule), on top of 0.01 Ð/kB. Inscription outputs (0.001 Ð) hit this every time.

## Why

Listings shouldn't live on one marketplace's server. If ARCADE, doginals.lol and anyone else all read the
same chain with the same rules, a listing made anywhere can be bought anywhere, and nobody can switch it off.
