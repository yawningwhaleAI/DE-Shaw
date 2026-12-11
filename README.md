# DataIQ: firmwide data decision console

A small working product for one decision:

> A vendor is offering us a financial dataset. Should we **buy** it, **build** the capability ourselves, or **continue** with what we already have?

The console takes a dataset from discovery through technical validation, financial evaluation and a procurement recommendation. Every module feeds the next, so changing an assumption anywhere changes the recommendation on the overview.

All vendors, instrument counts, corporate events and dollar figures are synthetic and illustrative.

## Run it

No build step and no dependencies. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Run the engine tests with:

```bash
npm test
```

## Modules

| Module | Question it answers | What drives it |
| --- | --- | --- |
| **Overview** | What do we recommend, and can we proceed? | Everything below |
| **01 Coverage & overlap** | What do we already have? What is missing? What is genuinely incremental? | Two CSVs: existing and vendor coverage |
| **02 Point-in-time validator** | Did the vendor know it *then*? | Six planted corporate events, replayed day by day |
| **03 Economics & decision** | Which strategy creates the most value, and what would flip it? | Fees, engineering, exchange fees, savings, research value |
| **04 Governance** | Which approvals are pending? Has a mandatory gate failed? | Sponsors, Legal, Compliance, InfoSec, plus automatic gates |

### 01 Coverage & overlap
Coverage is measured in **instrument-years** (instruments × years of history) for each exchange, asset class and instrument type. Each vendor slice is classified as *held*, *partial* (history or breadth gap) or *new*, and slices we hold that the vendor does not offer are flagged as *ours only*. Clicking cells on the coverage map sets the "genuinely incremental" scope, which feeds the Selective buy and Hybrid strategies.

CSV columns: `exchange, mic, region, asset_class, instrument_type, start_year, end_year, instruments`. Samples are in `data/`.

### 02 Point-in-time validator
Every record is **bitemporal**: `valid_from` (when it became true) and `known_from` (when it was recorded). A backtest on date *d* may only see records with both dates ≤ *d*. The validator compares the firm's point-in-time record with the vendor's history on 337 dates and classifies each mismatch:

| Event | Incorrect vendor history | Finding |
| --- | --- | --- |
| Ticker change ABC → XYZ (effective 1 Jun 2023, recorded 3 Jun) | XYZ back-filled to all of history | Look-ahead bias |
| Delisting after acquisition | Dead company dropped | Survivorship gap |
| Earnings restatement (1.42 → 1.18) | Original overwritten | Silent restatement |
| Index addition (announced 1 Dec, effective 18 Dec 2023) | Today's constituents applied to the past | Look-ahead bias |
| Ticker reused by a new company | Old history mapped to the new entity | Incorrect historical mapping |
| 3-for-1 split | Adjusted close shown before the split | Look-ahead bias |

A vendor that records a change a day or two late is *not* look-ahead: it is a latency, accepted within a configurable tolerance. You can also upload a vendor history CSV (`event, value, valid_from, known_from`; sample in `data/vendor_pit_history.csv`).

### 03 Economics & decision simulator
Five strategies over a monthly discounted cash-flow model: **Buy all, Selective buy, Build, Hybrid** (buy history, build forward) and **Extend existing**. For each one the console shows one-time and run cost, PV of cost and value, NPV, **break-even research value** (the value hurdle), payback and time to value, plus a ±25% sensitivity showing which inputs flip the decision. The evaluation fee is treated as sunk and excluded.

Linked inputs: selective scope comes from Coverage; remediation cost is charged per defective event found by the validator; the share of the legacy feed Buy all can retire comes from the coverage overlap.

With the sample data: **base case → Selective buy**, **bear case → continue with existing**, **bull case → Buy all**.

### 04 Governance & vendor approval tracker
Seven mandatory gates and one advisory gate. Sponsorship, coverage, technical validation and the financial case are computed from the other modules; Legal, Compliance and Information Security are set by hand. Any failed mandatory gate blocks the purchase.

## Demo script (5 minutes)
1. **Overview**: Selective buy, but *cannot proceed*: technical validation failed.
2. **Point-in-time**: on the ticker-change event, drag the backtest date through 2023 and switch *Incorrect history / Correct history*. Flip all three defective events to correct history; accuracy goes to 100%.
3. **Governance**: the technical gate is now approved. Set Legal and Compliance to approved and sign the second sponsor: *cleared for procurement*.
4. **Economics**: try Bear and Bull, or drag research value until the recommendation changes.
5. **Coverage**: click map cells to widen or narrow the selective scope and watch the NPVs move.

## Files
- `index.html`: layout and styles
- `engine.js`: pure decision engine (coverage, point-in-time, economics, governance), shared by the browser and the tests
- `app.js`: interface
- `samples.js`: embedded copy of the sample CSVs, generated by `tools/make-samples.js`
- `data/`: sample CSVs
- `test/engine.test.js`: unit tests
