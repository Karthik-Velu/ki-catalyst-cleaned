# LGD Module — Key Expectations for the DS Team

Audience: data-science team building the Loss Given Default (LGD) engine that
feeds the Ki Catalyst Loan Tape Analytics → ECL Computation flow.
Status: product spec / direction. The current prototype lives in
`src/lgd_config.jsx` and shows the analyst-facing surface; this doc captures
what the back-end model needs to produce so that surface is honest.

---

## 1. What the module is for, in one paragraph

For every active loan in the tape, produce a defensible loss-given-default
rate — net of recoveries, present-valued — that downstream consumers (ECL
computation, structuring engine, pool optimiser) can multiply by PD × EAD to
get expected loss. The model is trained on the originator's historical
**write-off / default population** with their actual post-default cashflows,
and applied forward to the **active book** via segment lookups.

The deliverable is not a single number. It is a **segmented LGD table + a
recovery-curve object + a confidence band + a validation report**, packaged
behind a stable API.

---

## 2. Recovery channels — the most important structural decision

**Yes — break recoveries up by channel.** A blended curve hides the
economics, and the same nominal recovery rate can mean very different things
depending on how the cash came in. We recommend the following channels:

| Channel | Typical assets | Typical timing | Discount sensitivity |
|---|---|---|---|
| **A. Cash collections (post-default)** | Agri, MSME, Consumer, Group / JLG | 24–48 m, smooth decay | High — long tail, big PV impact |
| **B. Collateral sale / repossession** | Vehicle, asset-finance, secured MSME | 3–12 m, lumpy / bimodal | Low — fast cash, modest PV erosion |
| **C. Settlement / restructure** | Anywhere with originator workout team | 6–18 m, step function | Medium |
| **D. PAYG asset reactivation** (Solar / PAYG only) | Solar / PAYG | 1–6 m, fast if remote-disable works | Low |
| **E. Charge-off / no recovery** | Any | n/a | n/a — pure loss |

**Why this matters operationally**

- Recovery **curve shape** is fundamentally different. Cash collections decay
  geometrically; collateral sale spikes around the auction date and then goes
  flat. Fitting a single logistic to both will mis-price both.
- **Discount rate** bites hardest on Channel A (long tail) and barely matters
  on Channel B (short tail). A single discount applied to a blended curve
  will systematically over- or under-state PV depending on the mix.
- **Recovery costs** (legal, repo, auction, agent fees) differ by channel
  and need to be netted off **per channel**, not as a single haircut. Repo +
  auction commonly eats 10–20 % of gross sale proceeds; cash-collection
  costs are usually a few percent of recovered amount.
- **Stress behaviour** differs. In a downturn, Channel B haircuts deepen
  (collateral resale values fall); Channel A elongates (borrowers pay slower
  but eventually pay). Stress-LGD needs both knobs.

**Practical ask:** for each loan in the training set, tag the dominant
recovery channel based on the originator's recovery cashflow categorisation
(or infer from cashflow pattern if no tag exists). Fit a curve per channel
per segment, then **blend at the loan level using observed channel
probabilities for that segment**.

---

## 3. Recovery curve construction — anchoring and censoring

Three things the prototype already implies but the model must honour:

1. **Anchor at first-default (DPD ≥ default threshold), not at write-off
   date.** The prototype's MOB-at-default histogram exists precisely to
   surface seasoning. Loans that defaulted in months 13–24 have had more
   recovery time than loans that defaulted in months 36+. Anchoring at
   write-off destroys this signal.

2. **Treat censoring explicitly.** Loans that defaulted recently have not
   had a full 48-month observation window. Naïve averages will understate
   terminal recovery. Use Kaplan–Meier on cumulative recovery, or a
   competing-risks framework where the "events" are (collected, sold,
   settled, charged-off) and a loan is censored at the observation cut-off.

3. **PV-discount at the deal-implied yield, not the risk-free rate.** The
   prototype defaults the discount rate to the deal yield (18% in mock
   data). Report both **nominal LGD** (gross recovery as % of EAD) and **PV
   LGD** (the number that actually feeds ECL). The platform UI shows the
   discount rate as a first-class input — the model must accept it as a
   parameter, not bake it in.

4. **Net of recovery costs, separately by channel** (see §2).

5. **Exclude cures.** A loan that hit the default threshold and then
   recovered to performing is a **cure**, not a recovery — counting it as
   100 % recovery inflates LGD model fit and distorts the curve shape.
   Cure-rate analysis is a separate output and feeds PD lifetime modelling,
   not LGD.

---

## 4. Segmentation — and the thin-segment problem

The prototype exposes 9 segmentation dimensions
(`PORTFOLIO_DIMS + MOB Band` in `src/atoms.jsx`). The DS module should
produce LGD **per cell of a chosen segmentation**, plus a fallback
hierarchy.

**Required outputs per segment:**

- Loan count in the training population (write-offs only)
- Terminal recovery rate ± standard error
- PV recovery rate ± standard error
- Recovery curve (monthly cumulative, 0…recoveryWindow)
- Channel mix (probabilities for A–E)
- Confidence band (e.g. 85 % is the prototype default for portfolio-level)

**Thin-segment rules — the platform already enforces these visually,
the model must mirror them:**

- **< 5 observations:** suppress entirely — UI shows "no data, use
  fallback".
- **< 20 observations:** flag as thin (⚠) — UI still shows the value but
  warns; the model should also widen the confidence band.
- **Fallback hierarchy:** for any thin / missing cell, fall back to
  (parent segment → asset class → portfolio). The fallback chain must be
  explicit in the API response so the analyst sees *why* a number was
  used.

---

## 5. The model's contract with the platform

The platform consumes a stable JSON contract. The prototype today fakes
this; the real module must produce something like:

```jsonc
{
  "model_version": "lgd_v1.3.0",
  "trained_on": { "write_offs": 280, "as_of": "2026-03-31" },
  "portfolio": {
    "lgd_pv_pct": 62.0,
    "lgd_nominal_pct": 47.5,
    "confidence": 0.85,
    "recovery_window_months": 48,
    "discount_rate_pa": 0.18,
    "curve": [ {"month": 0, "rate": 0.0}, ... ],
    "channel_mix": { "A": 0.55, "B": 0.20, "C": 0.10, "D": 0.0, "E": 0.15 }
  },
  "segments": {
    "Product Type": {
      "Agricultural": { "lgd_pv_pct": 68.0, "n": 92, "thin": false, "curve": [...], ... },
      "Vehicle":      { "lgd_pv_pct": 41.0, "n": 38, "thin": false, "curve": [...], ... },
      "Solar / PAYG": { "lgd_pv_pct": 55.0, "n": 14, "thin": true,  "fallback": "portfolio", ... },
      ...
    },
    "Geography": { ... },
    "MOB Band":  { ... }
  },
  "validation": { /* see §6 */ },
  "downturn": { /* see §7 */ }
}
```

And a per-loan inference endpoint:

```
POST /lgd/predict
body: { loan features: product_type, geography, mob_band, ticket_size, ... }
→ { lgd_pv_pct, channel_mix, confidence, fallback_used: "portfolio"|null }
```

This is the surface the structuring engine, ECL screen and pool optimiser
all call. **Stability of this contract matters more than model accuracy** —
the analyst flow breaks badly if the shape changes between releases.

---

## 6. Validation — what we need to ship the model

The LGD card in the prototype already shows a "Run validation" strip
(predicted vs actual on a held-out test set). The DS team should produce
the back-end equivalent:

- **Out-of-time backtest, not random hold-out.** Train on write-offs from
  before T, predict on write-offs from T → T+12m. Random splits leak
  information because recovery curves drift over time.
- **Report:** predicted recovery %, actual observed %, standard deviation,
  bias (mean error), and a calibration plot (predicted vs actual deciles).
- **Per segment, not just portfolio**. Portfolio-level can mask large
  segment misses.
- **Stability over time**: re-train every quarter (or per-deal) and report
  drift in segment-level LGDs.

---

## 7. Downturn / stress LGD — first-class, not an afterthought

For IFRS 9 lifetime ECL and for the structuring engine's stress scenarios,
we need a **downturn LGD** alongside the base LGD. Approaches in priority
order:

1. **Through-the-cycle**: use the worst observed cohort in the history.
2. **Channel-specific stress**: deepen Channel B haircuts (e.g. resale
   value −20 %) and elongate Channel A (e.g. terminal rate −10 pp, tail
   −12 m). The structuring engine already runs `lossMult` breakeven; the
   downturn LGD is the corresponding rate-side multiplier.
3. **Macro overlay**: if FX/inflation/rural-income signals are available
   for the geography, parameterise.

Output the **base LGD, downturn LGD, and the multiplier** so the
structuring engine can apply it consistently.

---

## 8. Best-practice checklist (one-page summary)

| # | Practice | Why it matters |
|---|---|---|
| 1 | Anchor curves at **first-default**, not write-off | Preserves seasoning signal; matches the prototype's MOB histogram |
| 2 | Fit per **recovery channel** (cash / sale / settlement / PAYG / charge-off) | Curve shape and discount sensitivity differ; blending hides economics |
| 3 | Use **Kaplan–Meier / competing risks** for censoring | Recent defaults haven't finished recovering — naïve averages bias low |
| 4 | Report **both nominal and PV** LGD | Auditors / investors want gross; ECL needs PV |
| 5 | Discount at **deal-implied yield**, parameterised | Risk-free understates recoveries; bake-in breaks reproducibility |
| 6 | **Net recovery costs** per channel | Repo + auction costs are material (10–20 %) and uneven across channels |
| 7 | **Exclude cures** from LGD; report cure rate separately | Cures distort the curve and belong in PD modelling |
| 8 | **Thin-segment fallback** explicit in API response | Analyst must see *why* a number was used, not just the value |
| 9 | **Out-of-time backtest**, not random hold-out | Recovery curves drift; random splits leak information |
| 10 | Ship **base + downturn** LGD with a documented multiplier | Required for IFRS 9 lifetime ECL and structuring stress |
| 11 | **Stable JSON contract** versioned across releases | The platform UI depends on shape stability more than on accuracy |
| 12 | Confidence band per segment | Analyst override decisions depend on knowing where the model is shaky |

---

## 9. Open questions for the DS team

Things product would like a view on before the first model spec:

1. **Cure-rate definition** — what DPD bucket counts as cured? 30 DPD?
   0 DPD for N consecutive months?
2. **Channel tagging** — does the originator's recovery cashflow data
   come pre-categorised, or do we need to infer channels from pattern
   matching on the cashflow series?
3. **PAYG remote-disable** — for Solar / PAYG, do we treat reactivation
   revenue as recovery (Channel D) or as a separate "salvage" line?
4. **Macro overlays for downturn** — is there a usable Kenya-specific
   macro signal (FX, agri price index, mobile-money velocity) that we
   should bake into the downturn LGD?
5. **Refresh cadence** — quarterly re-train, or per-deal? The structuring
   engine pulls LGD at pool-construction time, so a stale model could be
   visible to investors.

---

## 10. References

- Prototype surface: `src/lgd_config.jsx`
- Shared segmentation dims: `src/atoms.jsx` → `LGD_FILTER_DIMS`
- Downstream consumer: `src/ecl.jsx` (PD × LGD × EAD)
- Stress consumer: `src/structuring.jsx` → `runBreakeven` (rate-side stress)
- Canonical schema reference: Module 1 PRD, §1.7 (sub-schemas
  `loan_master`, `loan_performance`, `asset_class_extension`)
