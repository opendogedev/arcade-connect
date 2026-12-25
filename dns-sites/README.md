# Open dns sites in ARCADE

A patch for `@arcade/arcade-v1`. Take it, change it, or use it as a sketch.

> **Not compiled or tested yet.** It applies cleanly to `f4b40ecc` (2026-12-24) and comes with tests. Please run them
> before merging.

ARCADE already reads Dogecoin names as `{"p":"dns"}`, so we agree on who owns a name. The site for a name is the one part
that differs: ARCADE saves it as `{"p":"deploy"}`, and other dns readers look for it in the name's own records:

```json
{"p":"dns","op":"config","name":"jon.doge","map":{"/":"<inscription id>","/about":"<inscription id>"}}
```

With this patch ARCADE opens both.

- **Every site already deployed keeps working.** Of everything that counts for a name, the newest is its site. That is
  already ARCADE's rule.
- **Only the holder can set one.** The key of the address holding the name has to sign it. A gifted inscription does nothing.
- **Deploys, deploy keys and launches keep their own rules.**
- **Plain name claims are never listed as sites.** Dogecoin has over a million of them, and only the newest 400 site records
  are read.
- The cached list of site records is rebuilt once, so dns sites already on chain are found.

## Try it

```
git am arcade-dns-sites.patch
cargo test -p arcade-ledger --lib dnssites
cargo test -p arcade-ledger --lib ordlaunch
cargo test -p arcade-ledger --test sites_chain
cargo test -p arcade-ledger --test ord_ixfiles
cargo test -p arcaded namesites
```

The new rules are in one file, `crates/arcade-ledger/src/dnssites.rs`. A real name to try is `wizard.dog` on Dogecoin.

## What it leaves alone

- Two claims of one name racing: ARCADE takes the lowest inscription number, dns the earliest commit (spec §5.7).
- A holder who sells a name and buys it back sees their old site again, like a deploy. In dns it starts empty.
- `url` and `cname` aren't followed, and a site that is one inscription opens at `/` only.
- JSON with a trailing comma isn't read, because the ord index doesn't tag it.
- The Inscribe tab still writes `{"p":"deploy"}`. Writing `{"p":"dns","op":"config"}` with the same `map` would make those
  sites open in every dns reader too.

The dns spec: <https://github.com/jonheaven/dns> (§5.8 who may write records, §7.1 site maps, §7.3 what a name opens).
