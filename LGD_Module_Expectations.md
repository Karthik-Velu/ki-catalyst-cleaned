# LGD Module — Key Expectations for the DS Team

Audience: data-science team building the Loss Given Default (LGD) engine
that feeds Loan Tape Analytics → ECL Computation. Best-practice spec for
the module's structure, outputs and validation.

---

## 1. What the module produces

A defensible LGD per segment — net of recoveries, present-valued — that
feeds downstream ECL (= PD × LGD × EAD). The model is trained on the
historical write-off / default population using actual post-default
cashflows, and is produced at **segment level** rather than per loan,
mirroring the PD construct.

Deliverable: a segmented LGD table, a recovery curve and confidence
band per segment, and a validation report.

---

## 2. Recovery channels

LGD is modelled per channel rather than as a single blended curve. The
same nominal recovery rate carries different economics depending on the
cash composition — curve shape, timing and discount-rate sensitivity all
differ. A curve is fit per channel within each segment, then blended at
segment level using that segment's observed channel mix.

| Channel | Typical assets | Timing | PV sensitivity |
|---|---|---|---|
| A. Cash collections | Agri, MSME, Consumer, Group / JLG | 24–48m smooth decay | High — long tail |
| B. Collateral sale / asset recovery | Vehicle, asset-finance, secured MSME, Solar / PAYG | 1–12m lumpy (auction or reactivation) | Low — fast cash |
| C. Settlement / restructure | Anywhere with a workout team | 6–18m step function | Medium |

Loans with zero recovery are not a channel — they are a separate
outcome, captured as a frequency component (§4, frequency × severity)
or as a zero-recovery share alongside the A/B/C mix.

Implications:

- Curve shape diverges: A decays geometrically; B spikes near sale /
  reactivation. A single logistic mis-prices both.
- Discount rate bites A heavily and B barely. Blended discounting biases
  systematically by mix.
- Recovery costs (legal, repo, auction, agent fees, reactivation
  dispatch) are 10–20% of gross for B vs. low single-digits for A — net
  per channel, not as a blanket haircut.
- Stress behaves differently. B haircuts deepen in a downturn (resale
  prices fall); A elongates (borrowers pay slower).

Training data: tag the dominant recovery channel per loan in the
training set, either from the originator's cashflow categorisation or
by inferring from the cashflow pattern.

---

## 3. Curve construction

1. **Anchor at first-default** (DPD ≥ default threshold), not at
   write-off. Anchoring at write-off destroys seasoning — early
   defaulters have more recovery time than late defaulters.
2. **Treat censoring explicitly.** Recent defaults haven't had a full
   recovery window; naïve averages bias low. Use Kaplan–Meier on
   cumulative recovery, or competing risks with events (collected /
   sold / settled / charged-off) and censoring at the data cut-off.
3. **PV-discount at the deal-implied yield**, parameterised. Risk-free
   understates recoveries. Report both nominal LGD (gross recovery as
   % of EAD) and PV LGD (the number that feeds ECL).
4. **Net recovery costs per channel** (see §2).
5. **Exclude cures.** A loan that defaulted and recovered to performing
   is a cure, not a recovery — counting it as 100% recovery inflates
   model fit and distorts curve shape. Cure rate is a separate output
   that feeds PD lifetime modelling.

---

## 4. Methodology options

The cumulative recovery curve (§3) is the default — workout LGD from
observed post-default cashflows. Other approaches are appropriate
depending on data depth and channel mix:

| Method | When it fits | Output |
|---|---|---|
| **Workout / recovery curve** | Default. Enough write-offs with full cashflow histories. | Curve + terminal LGD |
| **Frequency × severity** | Bimodal recoveries — many zero-recoveries plus a long tail of near-full recoveries. | P(any recovery) × conditional recovery rate |
| **Beta / fractional-response regression** | Want cross-sectional drivers (ticket, borrower, geography) at higher resolution than discrete segments. | Continuous LGD predicted from features |
| **Collateral arithmetic** | Channel B dominates — secured / asset-finance / Solar PAYG with predictable repo-and-sale economics. | LGD = max(0, 1 − LTV × haircut) |
| **Market / sale-price** | Charged-off books sold to a recovery agent at observable price. | Sale price ÷ outstanding |
| **Migration / chain-ladder** | Thin write-off data; fall back to performance-bucket transitions. | Implied LGD from bucket-to-bucket flow rates |

Most production setups blend two — a workout curve for time / PV, plus
a collateral-arithmetic or regression overlay where the data supports
it. The output to consumers remains a single LGD number per segment;
the methodology used per segment is annotated for transparency.

---

## 5. Segmentation and thin-segment handling

LGD is produced per cell of a chosen segmentation. Per segment:

- Training observation count (write-offs)
- Terminal recovery rate ± standard error
- PV recovery rate ± standard error
- Recovery curve (monthly cumulative)
- Channel mix (probabilities for A–C) and zero-recovery share
- Confidence band

Thin-segment rules:

- **< 5 observations:** suppress; force fallback.
- **< 20 observations:** flag as thin; widen confidence band.
- **Fallback hierarchy:** parent segment → asset class → portfolio. The
  fallback used is annotated per segment so the reasoning is traceable.

---

## 6. Analyst views

The module surfaces enough context for an analyst to interrogate the
output, sanity-check it against intuition, and override where the model
is shaky. Expected views, in priority order:

1. **Cumulative recovery curve** per segment, with portfolio overlay
   and a confidence band — the headline chart.
2. **MOB-at-default histogram** — when defaults occur on the timeline.
   Sets the context for how to read the recovery curves.
3. **Recovery channel mix** per segment — stacked bar showing the
   A / B / C split plus the zero-recovery share. Makes blended LGD
   interpretable.
4. **Segment LGD table** — observation count, terminal recovery,
   platform LGD, override LGD, override rationale. The configuration
   surface.
5. **LGD heatmap** across two dimensions (e.g. Product × Geography)
   — surfaces where the cut matters most.
6. **LGD distribution across segments** — histogram to spot outliers,
   bimodality or thin clusters.
7. **Predicted vs actual** — calibration plot from the backtest
   (decile scatter + bias / std).
8. **LGD by origination vintage** — trend over time; surfaces drift.
9. **Base vs downturn overlay** — side-by-side comparison.
10. **Recovery cost waterfall** — gross recovery → channel-specific
    costs → net recovery. Makes the haircut explicit.
11. **Cure-rate panel** — separately surfaced from LGD so cures are not
    confused with recoveries.
12. **Coverage / fallback indicator** — which segments are thin, which
    fallback was used, and any analyst overrides with an audit trail.

---

## 7. Validation

- **Out-of-time backtest**, not random hold-out. Train on write-offs
  before T, predict on write-offs T → T+12m. Random splits leak
  information because recovery curves drift.
- **Per segment, not just portfolio** — portfolio-level masks segment
  misses.
- Report predicted vs actual recovery, standard deviation, bias, and a
  calibration plot (predicted vs actual deciles).
- Re-train quarterly (or per-deal) and report segment-level drift.

---

## 8. Downturn / stress LGD

A downturn LGD sits alongside the base, for lifetime ECL and stress
scenarios. Priority order:

1. **Through-the-cycle:** worst observed historical cohort.
2. **Channel-specific stress:** deepen Channel B haircuts (e.g. resale
   value −20%); elongate Channel A (terminal −10pp, tail extended).
3. **Macro overlay** where geography-relevant signals exist (FX,
   inflation, rural-income proxies).

Document both rates alongside the stress multiplier so it can be applied
consistently.

---

## 9. Best-practice checklist

| # | Practice | Why |
|---|---|---|
| 1 | Anchor curves at first-default, not write-off | Preserves seasoning |
| 2 | Fit per recovery channel (cash / sale / settlement) + separate zero-recovery share | Shape and PV sensitivity differ by channel; zero-recovery is an outcome, not a channel |
| 3 | Kaplan–Meier / competing risks for censoring | Naïve averages bias low on recent defaults |
| 4 | Report both nominal and PV LGD | Auditors want gross; ECL needs PV |
| 5 | Discount at deal-implied yield, parameterised | Risk-free understates; baked-in breaks reproducibility |
| 6 | Net recovery costs per channel | 10–20% on sale, single-digit on cash |
| 7 | Exclude cures; report cure rate separately | Cures distort the curve; they belong in PD |
| 8 | Annotate thin-segment fallback alongside the value | Reasoning is traceable for consumers |
| 9 | Out-of-time backtest, not random hold-out | Recovery curves drift; random splits leak |
| 10 | Base + downturn LGD with documented multiplier | Required for IFRS 9 lifetime ECL and stress |
| 11 | Confidence band per segment | Override decisions depend on it |

---

## 10. Open questions

1. **Cure-rate definition** — which DPD bucket counts as cured (30 DPD?
   0 DPD sustained for N months?).
2. **Channel tagging** — is recovery cashflow data pre-categorised by
   channel, or does it need pattern-inference from the cashflow series?
3. **Macro overlays** — is there a usable Kenya-specific macro signal
   (FX, agri price index, mobile-money velocity) to feed downturn LGD?
4. **Refresh cadence** — quarterly or per-deal?
