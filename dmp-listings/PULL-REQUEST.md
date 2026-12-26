# Dogecoin: show doginals for sale on ÐMP, read from the arcade's own chain

ÐMP (https://github.com/jonheaven/dmp, CC0) is an open order book kept on Dogecoin itself. A seller's signature goes on
the chain in one 80-byte OP_RETURN, and anybody can read it. An arcade already keeps the blocks, so it can show those
listings and check every one without asking a server, mine included.

**What it adds**

- A new opt-in index, `dmp` (Dogecoin, from block 6,500,600; brings ord with it). One row a listing. Whether a listing
  stands is worked out when asked, from the arcade's own coins, so a sale needs no update and a reorg only takes rows back.
- `explorer.dmp`: the book newest first, one seller's, or the listing of one inscription or up to 500. Asked of the mesh
  when the index isn't kept here, like the others.
- `/r/ords/dmp`, and a `dmp` key on pieces and collections for marketplace apps. Kept apart from `asks` on purpose:
  `swap.take` can't fill a ÐMP listing, so an app must not mistake one for the other.
- The window: Explorer → **For sale**, and a **For sale** line on an inscription's page.

**What it leaves alone**

- No journals, segments or consensus rules. An arcade that doesn't turn it on does nothing new.
- View only: it doesn't buy, list, sign or build a transaction.

**Rules it holds listings to** (`docs/DMP.md` has them all): the key recovered from the signature must be the coin's own;
the coin must be older than the listing; a dearer relisting is refused, since the cheaper signature still works; the
whole coin is sold, so the listing names everything on it.

**Please look hard at**

- Reading a coin checks the signature of every note that names it. Somebody could write many fake notes about one coin
  to slow that read. They never show as listings, but there is no cap yet.
- The whole book is worked out again after each block, on the first read of it.
- New English text isn't in the language files yet (`scripts/i18n.py extract`).

**Not in this pull:** bids and auctions; listings written as a JSON inscription (a cheaper one of those on the same coin
isn't seen); and buying, which I'd like to do next. A listing already carries all a wallet needs for it.

**Tests**

{TESTS}

They cover ÐMP's published cases, a real listing from Dogecoin, and list, relist, sell and reorg on a made-up chain. The
window's pages have no automatic test.

ÐMP is still young, so please have whoever reviews this, people or AIs, be strict. If you keep it, one line of credit is
all I ask: *Order book: ÐMP by Jon Heaven, https://github.com/jonheaven/dmp*.
