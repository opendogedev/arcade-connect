# ÐMP listings in ARCADE

A patch for `@strawberry/arcade-v1`. ARCADE reads doginal listings from its own copy of Dogecoin and shows them, with no
server of ours involved.

**Not compiled or run yet (2026-12-26).** It is code only, written on `d8e21464`, with its tests included. Expect a
compile error or two on the first build. `laptop.py` won't open a pull request until the tests pass.

| File | What it is |
|---|---|
| [`arcade-dmp-listings.patch`](arcade-dmp-listings.patch) | The change: a new index, the reads, the marketplace and Explorer parts, tests, and `docs/DMP.md`. |
| [`laptop.py`](laptop.py) | Gets ARCADE's code, applies the patch, runs the tests, then opens the pull request when you say so. |
| [`PULL-REQUEST.md`](PULL-REQUEST.md) | The text of the pull request. The test results are filled in. |

## Use it

On a computer with ARCADE installed and running:

```
git clone https://github.com/opendogedev/arcade-connect
cd arcade-connect/dmp-listings
python laptop.py test
python laptop.py pr --as @you
```

The first build is long. To build ARCADE, a computer needs git, Python and [Rust](https://rustup.rs). Windows also needs
[Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development with
C++**, and [LLVM](https://github.com/llvm/llvm-project/releases).

`pr` shows the whole text and waits for you to type `yes`. ARCADE signs and pays from its own wallet, so use a new wallet
there, never the words of one you already have.

## What it does and doesn't do

- Reads listings from block 6,500,600 and checks each seller's signature. View only.
- Not yet: bids, auctions, listings written as JSON inscriptions, or buying inside ARCADE.
- No journals, segments or consensus rules are touched, and it is off until somebody turns it on.

The rules are ÐMP's: https://github.com/jonheaven/dmp. The patch is MIT like the rest of this repository; the test cases
in it are ÐMP's own, CC0.
