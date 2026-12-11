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

## How it follows the case solution

The app implements the approach in the written case solution: treat the prepaid evaluation as buying information; build an identifier layer and point-in-time archive in every scenario; keep **Extend existing** as the default; test only what could be new (dated links between related instruments) on history; and buy only what passes, when two sponsors commit and the countable value is at least **twice the extra cost** over the cheapest option that passes.

| Tab | Question it answers |
| --- | --- |
| **Overview** | What do we recommend, and why? Where are we in decision points 0 to 3? |
| **Coverage & overlap** | Discovery: what do we already hold, what is missing, what would a selective buy cover? |
| **Validation** | No hindsight: did the vendor know it then? Accuracy and real gain by link type |
| **Money test** | Which option clears the 2× countable-value hurdle, and what would flip it? |
| **Governance** | Decision points, gates and vetoes, sponsors and who pays |
| **Vendor terms** | Ideal, fall-back and must-have terms; walk-away conditions; counter-offer ceiling |

### Coverage & overlap (discovery)
Coverage is measured in **instrument-years** (instruments × years of history) for each exchange, asset class and instrument type. Each vendor slice is *held*, *partial* (history or breadth gap) or *new*; slices only we hold are *ours only*. Venue and history coverage is also sold by incumbents, so this is a discovery check, not the case for buying. Map cells set the scope of a selective buy.

CSV columns: `exchange, mic, region, asset_class, instrument_type, start_year, end_year, instruments`. Samples are in `data/`.

### Validation
**No hindsight.** Every record is bitemporal: `valid_from` (when it became true) and `known_from` (when it was recorded). A backtest on date *d* may only see records with both dates ≤ *d*. Six known corporate events are replayed on 337 dates:

| Event | Incorrect vendor history | Finding |
| --- | --- | --- |
| Ticker change ABC → XYZ (effective 1 Jun 2023, recorded 3 Jun) | XYZ back-filled to all of history | Look-ahead bias |
| Delisting after acquisition | Dead company dropped | Survivorship gap |
| Earnings restatement (1.42 → 1.18) | Original overwritten | Silent restatement |
| Index addition (announced 1 Dec, effective 18 Dec 2023) | Today's constituents applied to the past | Look-ahead bias |
| Ticker reused by a new company | Old history mapped to the new entity | Incorrect historical mapping |
| 3-for-1 split | Adjusted close shown before the split | Look-ahead bias |

A recording lag within tolerance is not hindsight. **Any failed check fails the test outright and removes every vendor option.** You can upload a vendor history CSV (`event, value, valid_from, known_from`; sample in `data/vendor_pit_history.csv`).

**Accuracy by link type.** Option to underlying, futures roll chain, ADR to home share, ETF to tracked index, same instrument across venues, and links through corporate actions. For each: precision and recall, judged on the low end of the Wilson 95% interval against targets set before testing (98% precision for option-to-underlying). Results are pass, fail or **inconclusive**, which means more data and is never a pass. **Real gain** counts only correct links our data and providers miss; unchecked links are not paid for. The value weight of types that pass with real gain sets what vendor options deliver.

### Money test
Options are ranked by full annual cost (one-time costs spread over a 5-year horizon). Starting from the cheapest option that passes the technical, operational and compliance checks, each step up in cost must earn at least **2× its extra cost** in countable value: researcher time saved, errors avoided and blocked research unlocked. Engineering is already in each option's cost; alpha is noted but not counted. The evaluation fee and the central identifier layer are tracked separately.

With the memo's illustrative figures (half the needed history already archived, $100k a year of extra incumbent venue costs under Extend): Extend costs $370k a year; Hybrid costs $260k more and so needs $520k of countable value; Build costs $135k more; Buy all costs about 2.4× Hybrid. At $350k of Extend venue costs the Hybrid gap nearly vanishes. The page also shows what flips the decision and the counter-offer ceiling (the price at which the option just passes).

- Vendor history with hindsight (the default sample): **Extend existing**.
- Clean vendor history: **Hybrid** clears the test ($552k delivered vs $520k needed). It is a close call by design.

### Governance
Decision points: **0** discovery (stop and Extend if no sponsor commits; one sponsor means a narrow, self-funded case), **1** sign the capped evaluation once Legal, Compliance and InfoSec agree, **2** week-5 midpoint (continue, narrow or exit on hindsight and accuracy), **3** purchase decision. Gates: business sponsorship, data quality sign-off and the money test are automatic; Legal, Compliance and InfoSec each hold a veto; market-data administration checks exchange licences venue by venue. Sponsors pay in proportion to the value they claim. Live data is a separate track.

### Vendor terms
The asks table (evaluation, payment, pricing, rights, licensing and quality) with ideal, fall-back and must-have positions. A refused must-have, a manual walk-away condition, or hindsight in the history means walk away and stay with Extend.

## Demo script (5 minutes)
1. **Overview**: the answer is *Extend existing*, because the vendor's history shows hindsight.
2. **Validation**: on the ticker change, drag the backtest date through 2023 and switch *Incorrect / Correct history*. Make all three defective events correct; then look at the link table, where corporate-action links are inconclusive and so not paid for.
3. **Money test**: Hybrid now clears 2× its $260k extra cost. Try *Extend venue costs $350k* and *Archives complete*, or raise the hurdle to 2.5×.
4. **Governance**: approve Legal, Compliance and exchange licences and sign the second sponsor: *proceed to contract*. Decline a sponsor to see the narrow, single-sponsor path.
5. **Vendor terms**: refuse a must-have and watch the recommendation return to Extend.

## Files
- `index.html`: layout and styles
- `engine.js`: pure decision engine (coverage, hindsight test, link accuracy, money test, governance, vendor terms), shared by the browser and the tests
- `app.js`: interface
- `samples.js`: embedded copy of the sample CSVs, generated by `tools/make-samples.js`
- `data/`: sample CSVs
- `test/engine.test.js`: unit tests
