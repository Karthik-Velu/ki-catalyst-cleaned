---
title: "Waterfall Configs & Calculations"
subtitle: "Securitisation engine — canonical specification"
date: "May 2026"
---

# 1. Purpose and scope

This document is the canonical specification for the Securitisation Structuring engine on the ki Catalyst platform. It defines:

- Every configurable field, what it represents, and how the engine uses it.
- What each waterfall step computes and how cash is routed.
- How the credit enhancement constructs (OC, Reserve, EIS, Cash FD, FLG) protect the deal.

Audience: business, investment, structuring, and risk teams. Engineers should implement the calculation layer to match the logic here.

The engine simulates the deal monthly from close (month 0) to maturity. Each period it computes pool collections, absorbs losses against credit enhancement capacity, walks an ordered priority list to pay each waterfall step, and updates balances for the next period.

---

# 2. Pool inputs

These describe the underlying loan book transferred to the SPV. They come from the canonical loan tables produced by Module 1 (Data Ingestion), filtered to the loans selected during Pool Construction.

## `pool.outstandingM` — pool size at close (M KES)

**Definition.** Aggregate principal outstanding across all loans included in the pool at deal close. Computed as the sum of `outstanding_balance` for every loan that survived Pool Construction filters and was tagged for inclusion.

**What is included.** All loans selected by Pool Construction.

**What is excluded.** Loans excluded by Pool Construction filters.

**Important — Cash FD and FLG are not part of the pool.** Pool size is the sum of underlying loans only. Cash FD posted by the originator and FLG buffer commitments are credit enhancements sized and tracked separately — they do not add to `pool.outstandingM`. See §4.

**Where the engine uses it.**

- Seeds `poolBalanceM` (running pool balance) and `poolInitial` (constant reference for percentage-of-pool calculations).
- Drives every percentage-of-pool figure: reserve floor and cap, kill-switch trigger denominator, `pct_pool_pa` expense base.
- Sets the absolute size of every tranche: `tranche.initialM = pool.outstandingM × sizePct / 100`.

## `pool.eclRate` — expected credit loss rate (% p.a.)

**Definition.** Annualised expected credit loss on the pool, as a percentage of outstanding pool balance per year. Computed by the ECL model (Module 2 — Risk Profile) and consumed as a single annualised rate by the structuring engine. The methodology used to derive this rate is owned by the ECL model and is not prescribed by this spec.

**Where the engine uses it.**

- Seeds `effectiveEclRate` — the running monthly ECL the engine applies to compute losses each period.
- Used as the base ECL for replenishment loans during the revolving window: `newReplEcl = pool.eclRate × eligibilityFactor`. See §6.

**Note.** This is an *expected* loss rate, not realised. Scenario overlays apply `lossMult` on top to stress it (e.g. 1.5× = 50% more losses than expected).

## `pool.wacAnnual` — pool weighted-average coupon (% p.a.)

**Definition.** Principal-weighted average of interest rates across the underlying loans, annualised. The gross yield the pool earns.

**Where the engine uses it.** Drives scheduled interest collections:

```
schedInt = poolBalanceM × pool.wacAnnual × (daysInPeriod / dayCountBasis) × wacFactor
```

The implicit deal spread is `WAC − weighted investor coupon − expense rate − losses`. WAC itself is gross of losses; the engine subtracts losses separately each period.

## `pool.tenorMonthsAvg` — pool weighted-average remaining tenor (months)

**Definition.** Principal-weighted average remaining tenor across all loans in the pool at close.

**Where the engine uses it.** Drives the amortising scheduled principal: `schedPr = poolBalanceM / monthsLeft`, where `monthsLeft = max(1, tenorMonthsAvg − m + 1)`. Used only in amortising mode (revolving mode uses a fixed pool turnover assumption — see §6).

## `pool.loans` — loan count

**Definition.** Number of loans in the pool.

**Where the engine uses it.** Base for `per_loan` expense calculations only.

---

# 3. Capital stack and tranches

The tranche table lists the notes issued against the pool. Senior, Mezzanine, and Junior. Other forms of first-loss capital (Cash FD, FLG) are credit enhancements, not tranches, and live in §4.

## Sizing rule

The capital stack and OC cushion together equal the pool:

```
Σ tranche.sizePct + ocPct = 100%
```

Enforced at the UI. The OC cushion is the implicit "pool value above issued notes" — see §4.

## Tranche fields

### `sizePct` — tranche size (% of pool)

**Definition.** Tranche initial notional as a percentage of `pool.outstandingM` at close.

**Where the engine uses it.** Sets `initialM = pool.outstandingM × sizePct / 100`. The running balance `notionalM` starts equal to `initialM` and decreases as principal is paid down.

### `couponPa` — coupon rate (% p.a.)

**Definition.** Coupon payable to noteholders, annualised. Drives the `sr_interest`, `mz_interest`, and `jr_interest` waterfall steps.

### `tenorMonths` — tranche maturity (months)

**Definition.** Months from close to final maturity. Drives both the principal repayment schedule and the maturity date.

### `repayment` — repayment shape

Defines the *shape* of principal repayment (distinct from `paymentFrequency` which defines *cadence* — see §7):

- **Amortising.** Tranche pays principal in equal periodic chunks across remaining cycles. With Monthly payment frequency this is straight-line; with Quarterly or Annual the chunks are larger but less frequent.
- **Bullet.** Tranche pays no principal until `tenorMonths`, then pays full remaining notional in one shot. Interest accrues normally throughout.

### `retained` — originator retains the tranche

**Definition.** Boolean. True if the originator holds this tranche on its own balance sheet rather than selling it to external investors.

**Impact on cashflows.**

- Month 0: cash advance from external investors excludes this tranche. Originator self-funds the retained slice.
- Each period: this tranche's coupon and principal payments fold into the originator's cashflow stream rather than leaving the SPV.

## Junior tranche form (`juniorForm`)

The Junior tranche, if present, has two forms:

- **Sold Subordinated Note.** Junior is a real note sold to an external first-loss investor. They bear first-loss directly via reduced principal repayment.
- **Retained Subordinated Note.** Same structural treatment, but the originator holds the junior note. Originator self-funds at month 0; junior cashflows fold back into the originator's stream.

In both forms, the junior tranche:

- Counts toward `currentNotes` for `pct_notes_pa` expense calculations.
- Pays junior coupon via the `jr_interest` waterfall step.
- Pays junior principal via the `jr_principal` waterfall step.
- Absorbs first-loss by writing down `juniorTr.notionalM`.

A deal may have no Junior tranche at all — in which case first-loss protection comes from credit enhancements alone (Cash FD, FLG, OC, Reserve). See §4.

### Side-by-side comparison

| Aspect | Sold Sub Note | Retained Sub Note |
|---|---|---|
| Issued to external investor | Yes | No (originator holds) |
| Month-0 cash advance to originator | Includes junior proceeds | Excludes junior (self-funded) |
| Counts in `currentNotes` (expense base) | Yes | Yes |
| `jr_interest` and `jr_principal` waterfall steps active | Yes | Yes |
| Loss absorption | Junior note balance writes down | Junior note balance writes down |
| Who bears first-loss | External junior investor | Originator (via reduced repayment) |

---

# 4. Credit enhancements

All five constructs below protect the deal but are not part of the issued capital stack. None of them are tranches; none add to `pool.outstandingM` or tranche notional. They are sized and configured separately.

A single deal can stack multiple credit enhancements — OC plus Reserve plus EIS plus Cash FD or FLG. Each operates independently.

## 4.1 Over-collateralisation (OC)

**Definition.** The structural cushion of pool value above the total issued notes. If `pool.outstandingM = 2,420 M` and total notes issued sum to 2,130 M, the OC cushion is the implicit 290 M (12% of pool) drawn from the same underlying loans.

**Configuration.** `ocPct` — OC sizing as a percentage of pool. Enforced at the UI such that `Σ tranche.sizePct + ocPct = 100%`.

**How it protects.** The OC cushion provides a buffer between pool losses and the notes. As long as `poolBalance > seniorOutstanding + mezzOutstanding`, senior is covered. The engine tracks this dynamically as the OC ratio:

```
ocRatio = poolBalanceM / (seniorOutstanding + mezzOutstanding)
```

**Where it shows up in the waterfall.** The OC ratio is the trigger for the cash trap (§5). It is not a separate waterfall step.

## 4.2 Reserve account

**Definition.** A dedicated cash account held by the SPV. Sized as a percentage of initial pool, with three configured parameters: initial funding, floor, and cap.

### Initial reserve funding (`initialReservePct`)

Percentage of pool funded into the reserve at deal close. A real cash outflow from the originator at month 0:

```
reserveM(at close) = poolInitial × initialReservePct / 100
originator month-0 cashflow -= reserveM(at close)
```

### Reserve floor (`reserveFloor`)

Minimum reserve balance, as a percentage of initial pool. Defended each period by the `reserve_topup` step: if the reserve has been drawn below floor, this step diverts collections to restore it.

### Reserve cap (`cashTrap.reserveCapPct`)

Maximum reserve balance, as a percentage of initial pool. Enforced by the cash trap (Trap or Both behaviour) and by the EIS strip — neither will push the reserve above the cap.

### Fillers

The reserve grows through three mechanisms:

1. **`reserve_topup` step** — restores to floor whenever the reserve has been drawn down.
2. **`cash_trap` (Trap or Both behaviour)** — diverts cash into the reserve when the cash trap fires (OC < trigger). Fills toward cap.
3. **`eis_strip`** — routes the strip into the reserve each period. Fills toward cap.

### Releases

- Cash that would route to reserve but cannot because the cap is full flows through to the residual step instead.
- At deal end, the residual reserve balance is released back to the originator as a final cashflow.

## 4.3 Excess Interest Strip (EIS)

**Definition.** A defined-rate carve-out of pool yield, routed into the reserve account each period. EIS lets the structurer convert natural deal spread into reserve buildup faster than `reserve_topup` alone would achieve.

**Configuration.**

- `eisEnabled` — master toggle. When false, both `eis_strip` and `reserve_topup` are skipped.
- `eisRate` — annualised carve-out rate as % p.a.

**Per-period amount.** The strip is the pool yield in excess of the configured rate, net of period losses:

```
stripGross = poolBalanceM × eisRate × (daysInPeriod / dayCountBasis)
stripDue   = max(0, stripGross − periodLosses)
```

The strip absorbs a thin first layer of losses (the period's `lossesM`) before paying anything into the reserve.

**Routing.** EIS always routes into the reserve, capped at `reserveCapPct`. Excess flows through to subsequent steps (effectively residual to originator).

**Why have EIS as a distinct mechanism?** Without EIS, natural deal spread leaks out lumpily via residual each period, going straight to the originator. With EIS, that spread is captured into the reserve first — providing extra protection while the deal seasons. The originator still eventually receives the spread (via residual reserve release at deal end), but with stronger interim protection for senior/mezz.

## 4.4 Cash FD

**Definition.** A fixed deposit posted by the originator at deal close, held in a separate credit enhancement account, sized to provide first-loss capacity.

**Not a tranche.** Cash FD does not issue a note. Its amount is not added to `pool.outstandingM` or to any tranche's notional. The capital stack (Senior + Mezzanine + optional Junior + OC) remains the basis for sizing the issued notes.

**Configuration.** `cashFdAmountM` — the amount of cash to post, in M KES. Configured independently from any tranche.

**Behaviour.**

- **Month 0.** Originator posts `cashFdAmountM` into the FD account. Month-0 originator cashflow includes `− cashFdAmountM` as a real outflow.
- **Each period.** Losses are first absorbed against the FD before flowing into the SPV's loss chain: `juniorFD -= min(periodLosses, juniorFD)`.
- **Deal end.** Residual FD balance — `cashFdAmountM` less cumulative absorbed losses — is released back to the originator as a final cashflow.

**Effect on the waterfall.** The Cash FD shields the cash side of the SPV from the first `cashFdAmountM` of cumulative losses. Senior and mezz coverage improves directly; originator receives a partial FD refund at the end of the deal proportional to losses not absorbed.

**Cashflow profile for originator.** Large outflow at close, residual refund at maturity.

## 4.5 First-Loss Guarantee (FLG)

**Definition.** A contingent guarantee from the originator to cover losses up to a defined buffer. Distinct from Cash FD: no cash is posted upfront. Originator pays into the SPV only when losses occur.

**Not a tranche.** FLG does not issue a note and is not added to `pool.outstandingM` or any tranche's notional.

**Configuration.** `flgBufferM` — the maximum total amount the originator commits to cover, in M KES.

**Behaviour.**

- **Month 0.** No cash outflow. The guarantee is contingent capacity only.
- **Each period.** Losses are first absorbed against the buffer: `absorbed = min(periodLosses, flgBuffer)`. For each absorption:
  - `flgBuffer -= absorbed`
  - The originator pays `absorbed` into the SPV that period: a negative entry of size `absorbed` appears in the originator's cashflow stream.
- **Deal end.** No release for unused buffer — the commitment was contingent and never funded upfront, so there is nothing to refund.

**Effect on the waterfall.** Same protective effect as Cash FD — the first `flgBufferM` of cumulative losses is borne by the originator and never touches the SPV's cash side.

**Cashflow profile for originator.** Zero outflow at close, pay-as-you-go losses, no terminal release. Smaller NPV cost than Cash FD under positive discount rate; introduces an off-balance-sheet contingent liability.

## Combining credit enhancements

A deal can stack credit enhancements: typical Kenyan structures have OC + Reserve + EIS, plus either Cash FD *or* FLG (rarely both, since they overlap). The waterfall handles each one independently in the per-period algorithm.

The protection stack from the most senior tranche's perspective is:

1. Excess deal spread (residual flow that doesn't reach originator) absorbs first.
2. Reserve account absorbs next (if losses exceed period spread).
3. Cash FD or FLG buffer absorbs next.
4. Junior Sub Note (if present) absorbs next.
5. OC cushion erodes as pool shrinks faster than notes.
6. Mezzanine takes losses.
7. Senior takes losses.

---

# 5. Cash trap and kill-switch

Two protective mechanisms that activate when the deal's loss performance deteriorates.

## 5.1 Cash trap

**Purpose.** Protect senior when the OC cushion erodes. When the OC ratio falls below the trigger, the cash trap diverts cash that would otherwise flow to subordinate steps (residual, junior payments) into either the reserve or senior principal acceleration.

**Configuration.**

- `ocTrigger` — OC ratio below which the trap activates.
- `cashTrap.behaviour` — where trapped cash routes: Trap to reserve / Accelerate senior amortisation / Both.
- `cashTrap.cureOcRatio` — OC ratio that, sustained for `curePeriods`, releases the trap.
- `cashTrap.curePeriods` — consecutive periods of OC ≥ cure threshold required to release.

**Activation and cure (plain English).**

When the OC ratio falls below the trigger, the trap activates *immediately*. While active, it diverts cash each period per the chosen behaviour.

To release the trap, OC must recover and stay at or above the cure ratio (typically set higher than the trigger) for a defined number of consecutive periods. This hysteresis prevents the trap from flickering on and off if OC oscillates around the trigger level.

If OC recovers briefly but then dips below the cure ratio again, the cure-period counter resets. The trap only releases once the cure has been sustained.

**Behaviour modes.**

- **Trap to reserve until cured.** Trapped cash flows into the reserve up to the cap. Once cap is reached, additional trapped cash flows through to subsequent steps (effectively residual).
- **Accelerate senior amortisation.** All trapped cash pays down senior principal directly. Senior tranche WAL shortens; OC ratio recovers more aggressively because the denominator (senior + mezz outstanding) shrinks.
- **Both.** Fills the reserve to cap first, then applies any remainder to senior principal acceleration.

## 5.2 Cumulative-loss kill-switch

**Purpose.** Force the deal into wind-down once losses cross an unacceptable threshold.

**Configuration.** `cashTrap.cumLossTriggerPct` — cumulative loss percentage at which the deal is forced into amortising mode for the remainder.

**Activation (plain English).**

The engine tracks total cumulative losses each period. Once those losses cross the trigger percentage of the initial pool, the kill-switch fires. From that period onwards:

- The deal can no longer revolve. Replenishment stops.
- The amortising priority list applies for the rest of the deal.
- The pool only shrinks.

The kill-switch is one-way. It does not reset if losses stabilise.

---

# 6. Static vs revolving structure

## `structureMode`

- **Static.** Pool amortises from period 1. Principal collections flow through to noteholders. The pool only shrinks.
- **Revolving.** During the revolving window, scheduled principal collections are reinvested into new pool loans rather than passing through to noteholders. Senior and mezz balances stay flat through the window; OC and reserve build via the cash trap and EIS strip. After the window closes, the deal amortises normally.

## Revolving window

`revolvingStart`, `revolvingEnd` — months bracketing the revolving period. Outside this window the amortising priority list applies.

## Replenishment

When revolving, the `replenishment` step buys new loans into the pool. The cap on per-period replenishment is configured as either a percentage of scheduled principal or a flat amount:

- `replenishmentMode = pct_principal` → `cap = schedPr × replenishmentPct / 100`
- `replenishmentMode = fixed` → `cap = replenishmentFixed`

The cash routed to replenishment grows `poolBalanceM` for the next period.

## Eligibility rules

`eligibilityRules` is a filter rule tree defining the criteria new loans must meet to be eligible for replenishment. The same filter mechanism used elsewhere on the platform.

### Eligibility factor

The engine converts the rule tree into a single quality factor:

```
count  = total active conditions across eligibilityRules
factor = 1.0 − min(0.30, count × 0.03)
```

Each active condition tightens replenishment quality by 3 percentage points, capped at 30% improvement.

| Active conditions | Factor | Replenishment ECL relative to original pool |
|---|---|---|
| 0 | 1.00 | Same ECL |
| 3 | 0.91 | ~9% lower |
| 5 | 0.85 | ~15% lower |
| 8+ | 0.76 | ~24% lower (capped) |

### ECL drift

The engine maintains `effectiveEclRate` — the running ECL applied to the pool each month. At close it equals `pool.eclRate`. Each time replenishment runs:

```
newReplEcl       = pool.eclRate × eligibilityFactor
effectiveEclRate = (remainingAfter × effectiveEclRate
                   + replenish × newReplEcl) / poolBalanceM
```

**In plain English.** New loans bought during replenishment carry a lower expected loss rate than the original pool average (because tighter eligibility filtering selects better-quality loans). Each period of replenishment blends those better-quality loans into the pool, pulling the pool's overall ECL down. The longer the revolving window runs with tight eligibility rules, the more the pool's effective loss rate improves.

---

# 7. Conventions

## Payment frequency (`paymentFrequency`)

- **Monthly** — tranches pay every month.
- **Quarterly** — tranches pay every 3 months.
- **Annual** — tranches pay every 12 months.

**Distinction from repayment shape.** `paymentFrequency` defines the *cadence* of payments; `repayment` (Amortising / Bullet) defines the *shape* of principal repayment.

A quarterly amortising Senior pays 4 equal principal chunks per year. A monthly amortising Senior pays 12 smaller chunks per year. A quarterly bullet Senior pays interest 4 times a year and full principal at maturity.

The engine accrues interest internally every month regardless, but only releases payments on cycle months.

## Day count (`dayCount`)

The convention used to compute interest accrual fractions per period.

**Canonical formula** for interest accrued in a period:

```
interest = balance × ratePa × (daysInPeriod / dayCountBasis)
```

Where `daysInPeriod` and `dayCountBasis` differ per convention:

| Convention | `daysInPeriod` | `dayCountBasis` | Notes |
|---|---|---|---|
| **Act/365** | Actual calendar days in the period | 365 | Jan has 31/365, Feb has 28/365, etc. Reflects real-world day counts. |
| **Act/360** | Actual calendar days in the period | 360 | Same actual days but smaller divisor — accrues ~1.39% more interest per year than Act/365. |
| **30/360** | 30 (each month treated as exactly 30 days) | 360 | All months treated equally as 30 days. Each period accrues 30/360 = 1/12 of the annual rate. |

The same formula applies to both pool yield (`schedInt`) and tranche coupons (`sr/mz/jr_interest`).

## Collection lag (`collectionLagDays`)

Real-world delay between a borrower payment and the SPV receiving the cash.

`lagPeriods = ceil(collectionLagDays / 30)`. Collections from period `t` arrive in period `t + lagPeriods`. The first `lagPeriods` of the deal have no cash to walk through the waterfall.

## First payment date

The calendar date of the first investor payment. Used by downstream payment schedule rendering; does not affect engine math.

---

# 8. Expenses

The deal carries two distinct kinds of fees: periodic expenses that flow through the waterfall each period, and one-time upfront fees paid at deal close.

## 8.1 Periodic expenses (`expenses[]`)

Each periodic expense is a `{ basis, rate }` pair. The `expenses` step in the waterfall sums all enabled lines each period.

| Basis | Per-period formula | Typical use |
|---|---|---|
| `fixed_per_period` | `rate` | Trustee retainer, audit fee per cycle |
| `pct_pool_pa` | `poolBalanceM × rate × (daysInPeriod / dayCountBasis)` | Servicing fee at X% of pool p.a. |
| `pct_collections` | `netColl × rate / 100` | Collection fee as % of cash collected |
| `pct_notes_pa` | `currentNotes × rate × (daysInPeriod / dayCountBasis)` | Rating agency fee, paying agent fee |
| `per_loan` | `pool.loans × rate / 1,000,000` | Per-loan trustee fee scaled to loan count |

Where `currentNotes` = sum of outstanding notional across all tranches.

## 8.2 Upfront fees at close (`upfrontFees[]`)

One-time fees paid at deal close: legal fees, structuring fees, arranger fees, rating agency setup fees, etc.

**Treatment.** Upfront fees do **not** flow through the waterfall. They are deducted from the originator's month-0 cash advance:

```
originator month-0 cashflow = externalNotesM
                              − poolInitial
                              − cashFdAmountM
                              − initialReserveM
                              − Σ upfrontFees
```

**Configuration.** Each upfront fee is a `{ name, amount }` pair. Sum is `Σ upfrontFees`.

This treatment keeps the SPV waterfall clean — the SPV never sees upfront fees as a periodic obligation — and correctly captures that originator's economic cost at close is higher than just the pool minus notes.

---

# 9. Priority list

The order in which the waterfall pays steps each period. Configured separately for revolving and amortising modes (`priorityRevolving`, `priorityAmortising`). Each entry is `{ id, enabled }`.

## Standard order

1. `expenses` — SPV operating costs (trustee, servicer, audit, rating agency)
2. `sr_interest` — senior coupon
3. `mz_interest` — mezzanine coupon
4. `jr_interest` — junior coupon (Sub Note only)
5. `sr_principal` — senior principal
6. `mz_principal` — mezzanine principal
7. `jr_principal` — junior principal (Sub Note only)
8. `reserve_topup` — restore reserve toward floor
9. `replenishment` — buy new loans (revolving mode only)
10. `cash_trap` — divert cash when OC < trigger
11. `eis_strip` — excess interest carve-out into reserve
12. `residual` — everything left over → originator

## Order constraints

Enforced at the UI drop handler:

| Constraint |
|---|
| `expenses` must precede every payment step |
| `sr_interest` before `mz_interest` before `jr_interest` |
| All interest before any principal (within the same tranche, interest before principal) |
| `sr_principal` before `mz_principal` before `jr_principal` |
| `cash_trap` before `eis_strip` before `residual` |
| `reserve_topup` and `replenishment` before `residual` |
| `residual` must be the very last line |

Toggling a step off is always allowed.

---

# 10. Scenario overlays

Modifiers applied on top of the base configuration to run stress and sensitivity scenarios.

| Field | Effect |
|---|---|
| `lossMult` | Multiplies the periodic ECL rate. 1.5× = 50% more losses than expected |
| `cprPct` | Annualised constant prepayment rate. Converted to per-period: `1 − (1 − cpr/100)^(1/12)`. Reduces pool balance each period |
| `haircutBps` | Reduces pool WAC by N basis points |
| `timing` | Loss timing profile across deal life. Uniform / Front-loaded / Back-loaded |
| `timingPivotMonth` | Pivot month for Front/Back loss timing |

## `haircutBps` — what it models and why it differs from loss rate

`haircutBps` reduces the pool's gross yield (`pool.wacAnnual`). It models scenarios where the interest the pool earns is compressed without the pool's principal balance being directly hit. Examples: floating-rate loans where rates have been cut, prepayment-driven yield drag (prepaid loans removed the higher-rate balance), or mid-deal rate renegotiation.

`lossMult` (and the underlying ECL rate) reduces pool *principal balance* — modelling defaults and write-offs.

The two stress different parts of the cashflow. Yield compression reduces the interest collected; losses reduce the principal collected. A deal can be stressed on one or both axes independently.

## Loss timing profiles

```
Uniform: timingF = 1.0  (constant across the deal)
Front:   m ≤ pivot → 1.6, m > pivot → 0.4  (front-loaded losses)
Back:    m ≤ pivot → 0.4, m > pivot → 1.6  (back-loaded losses)
```

Multiplies the base period loss amount. Pivot month is configurable.

---

# 11. Per-period algorithm

For each month `m` from 1 to deal maturity, the engine runs the following sequence. Each numbered step is followed by a plain-English explanation.

```
1. Kill-switch evaluation
   if !killSwitchHit and cumLossesM / poolInitial × 100 ≥ cumLossTriggerPct:
       killSwitchHit = true
```

*Check whether the deal has crossed the cumulative-loss kill-switch threshold. If yes, the deal is now in forced wind-down mode for the rest of its life — no more revolving, no replenishment.*

```
2. Mode resolution
   isRevolving = !killSwitchHit
              and structureMode == 'revolving'
              and revolvingStart ≤ m ≤ revolvingEnd
   order = isRevolving ? priorityRevolving : priorityAmortising
```

*Decide whether this period is revolving or amortising, and pick the corresponding priority list for the waterfall walk.*

```
3. Gross pool cashflows
   monthsLeft     = max(1, pool.tenorMonthsAvg − m + 1)
   periodYield    = pool.wacAnnual × wacFactor × (daysInPeriod / dayCountBasis)
   schedInt       = poolBalanceM × periodYield
   schedPr        = isRevolving ? poolBalanceM × 0.04 : poolBalanceM / monthsLeft
   timingF        = 1.0 (Uniform) | 1.6 or 0.4 per Front/Back rules
   periodEclRate  = effectiveEclRate × (daysInPeriod / dayCountBasis) × lossMult
   lossesM        = poolBalanceM × periodEclRate × timingF
   prepayM        = poolBalanceM × monthlyCPR
```

*Compute what the pool produces this period: interest at the pool yield, scheduled principal repayments, prepayments at the CPR, and expected losses at the running ECL rate. In revolving mode, scheduled principal is taken as a fixed 4% of pool turnover; in amortising mode, principal repays the pool linearly over its average remaining tenor.*

```
4. Credit enhancement first-loss absorption
   Cash FD:  juniorFD   -= min(lossesM, juniorFD)
   FLG:      flgBuffer  -= min(lossesM, flgBuffer)
             originatorCashflows.push({ month: m, amount: -absorbed })
   Sub Note: juniorTr.notionalM -= min(lossesM, juniorTr.notionalM)
```

*Losses are first absorbed against credit enhancement capacity in the order Cash FD → FLG → Junior Sub Note. Cash FD drains its FD balance. FLG drains its buffer and triggers a real cash call (originator pays into the SPV that period). Sub Note junior takes losses as a write-down of its note balance.*

```
5. Net cash available to the waterfall
   grossThisM = max(0, schedInt + schedPr + prepayM − lossesM)
   netColl    = lagPeriods == 0 ? grossThisM
                                : collections from period (m − lagPeriods)
```

*The cash actually available to walk through the waterfall this period: gross collections minus losses, then adjusted for collection lag — money collected this month doesn't arrive in the SPV's account until a few periods later.*

```
6. Walk the priority list top-down
   cash = netColl
   for step in order where step.enabled:
       due       = formula for step.id (see §12)
       paid      = min(due, cash)
       shortfall = max(0, due − paid)
       cash     -= paid
       route paid per step rules
```

*Pay each waterfall step in priority order, taking what the step is owed from the available cash. If there isn't enough cash to pay the full amount, the shortfall is recorded against that tranche/step. The remaining cash carries to the next step.*

```
7. Update balances for next period
   remainingAfter = max(0, poolBalanceM − schedPr − prepayM − lossesM)
   poolBalanceM   = remainingAfter + replenish
   if replenish > 0 and poolBalanceM > 0:
       effectiveEclRate = blend(remaining ECL, new replenishment ECL)
```

*Reduce the pool balance by scheduled principal, prepayments, and losses. Add any cash routed to replenishment. If replenishment ran this period, recompute the pool's running ECL as a weighted average of the existing pool and the incoming loans (which carry the eligibility-adjusted ECL).*

```
8. Record period state
   periods.push({ month, poolBalanceM, collectionsM, lossesM, ocRatio, reserveM, ... })
```

*Snapshot this period's full state for downstream reporting and IRR computation.*

After the loop completes:

- **Residual reserve release.** Any reserve balance remaining at deal end is released to the originator as a final cashflow.
- **Cash FD residual release.** Unused Cash FD balance is released to the originator.
- **Retained tranches.** All cashflows from retained tranches are folded into the originator's stream.

---

# 12. Waterfall step formulas

For each enabled step, the engine computes `due`, sets `paid = min(due, cash)`, decrements `cash`, then routes `paid` per the step's rule. Any unmet amount is `shortfall = due − paid` and recorded for that tranche / step.

## `expenses`

```
due = sum over expenses[] (periodic only — see §8.1)
route: cumServicerM += paid
```

**Plain English.** Pays the SPV's recurring operating fees: trustee, servicer, audit, paying agent, rating agency. The cash leaves the SPV to those service providers. In typical Kenyan securitisations the originator also acts as servicer, so a portion of these fees economically flows back to the originator's books — the engine reflects this by folding `cumServicerM` into the originator's cashflow stream at deal end.

## `sr_interest`, `mz_interest`, `jr_interest`

```
if m not on payment cycle: due = 0
else: due = trancheNotional × couponPa × (daysInPeriod / dayCountBasis)
route: tranche.cumIntPaidM += paid
       tranche.cumIntShortM += shortfall
       if paid > 0: tranche.cashflowsM.push({ month: m, amount: paid })
```

**Plain English.** Pays the period's coupon to each tranche in seniority order. Interest accrues every month internally but is only released on payment-cycle months (every month for Monthly frequency, every 3rd month for Quarterly, every 12th for Annual). If there isn't enough cash, the shortfall is recorded but does not roll forward to next period.

For Junior, this step only runs when a Junior Sub Note tranche exists (Sold or Retained).

## `sr_principal`, `mz_principal`, `jr_principal`

```
if repayment == 'Bullet':
    due = (m == tenorMonths) ? notionalM : 0
else:
    if m not on payment cycle: due = 0
    else:
        periodsRemaining = max(1, remaining cycles to maturity)
        due = notionalM / periodsRemaining
route: tranche.notionalM -= paid
       tranche.cumPrPaidM += paid
       tranche.cumPrShortM += shortfall
       if paid > 0: tranche.cashflowsM.push({ month: m, amount: paid })
```

**Plain English.** Pays down each tranche's principal. Amortising tranches pay equal chunks across remaining cycles. Bullet tranches pay nothing until maturity, then full notional in one shot.

For Junior, this step only runs when a Junior Sub Note tranche exists.

## `reserve_topup`

```
if !eisEnabled: due = 0
target = poolInitial × reserveFloor / 100
due    = max(0, target − reserveM)
route: reserveM += paid
```

**Plain English.** If the reserve has been drawn below its configured floor (e.g. by absorbing losses or paying senior shortfalls), divert collections back into the reserve to restore it to floor. Skipped when EIS is disabled.

## `replenishment`

```
if !isRevolving: due = 0
if replenishmentMode == 'fixed': due = replenishmentFixed
else: due = schedPr × replenishmentPct / 100
route: replenish = paid    (added to poolBalanceM in algorithm step 7)
```

**Plain English.** During the revolving window, use available cash to buy new loans into the pool. The quality of those new loans is governed by `eligibilityRules` (see §6). Disabled outside the revolving window or once the kill-switch has fired.

## `cash_trap`

State and routing fully covered in §5.1.

**Plain English.** When the OC ratio is below the trigger, divert what would otherwise reach subordinate steps into reserve, senior principal acceleration, or both — depending on the configured behaviour. While active, the trap also blocks junior payments and residual flows.

## `eis_strip`

```
if !eisEnabled: due = 0
stripGross = poolBalanceM × eisRate × (daysInPeriod / dayCountBasis)
due        = max(0, stripGross − periodLosses)
route: paidIntoReserve = min(paid, max(0, reserveCap − reserveM))
       reserveM += paidIntoReserve
       remainder (if any) flows through to subsequent steps
```

**Plain English.** Carve out the configured EIS rate from pool yield, net of period losses, and route it into the reserve up to the cap. EIS always routes to reserve — there is no separate "release to originator" mode. If the reserve is already at cap, EIS contributes nothing and the strip flows through to residual instead.

## `residual`

```
due  = cash    (whatever remains)
route: cumOriginatorM += paid
       if paid > 0: originatorCashflows.push({ month: m, amount: paid })
```

**Plain English.** The catch-all line. Any cash left after every other step has been paid goes to the originator. This is the line that captures natural deal excess spread each period.

---

# 13. Originator economics

The originator's cashflow stream is the basis for originator IRR and NPV. It is constructed during and after the engine loop.

## Month-0 cashflow

```
originator month-0 = externalNotesM
                     − poolInitial
                     − cashFdAmountM
                     − initialReserveM
                     − Σ upfrontFees
```

Where:

- `externalNotesM` = sum of non-retained tranche notionals (the cash investors actually pay the SPV at close)
- `poolInitial` = the loan book the originator transferred into the SPV (its lost value to the originator)
- `cashFdAmountM` = Cash FD posted at close (if Cash FD chosen as credit enhancement)
- `initialReserveM` = initial reserve funded by originator at close
- `Σ upfrontFees` = sum of all upfront fees paid by originator at close (legal, structuring, arranger, etc.)

## During-deal cashflows

| Source | Timing | Sign |
|---|---|---|
| Residual step | Each period | Positive (cash to originator) |
| Retained tranches — coupon + principal | Each period | Positive |
| Servicer distribution | Each period | Positive |
| FLG calls (if FLG chosen) | Each period buffer drains | Negative (cash originator pays in) |

## End-of-deal cashflows

| Source | Timing | Sign |
|---|---|---|
| Residual reserve release | Last period | Positive |
| Cash FD residual release | Last period | Positive (if Cash FD chosen, unused buffer) |

## IRR and NPV

```
originatorIRR = IRR of the originator cashflow stream (annualised)
originatorNPV = NPV at the originator's cost of funds
```

Month-0 entry already nets all initial outflows, so no upfront add-back is required when computing NPV.

---

# 14. Engine outputs

`runWaterfallEngine(cfg)` produces:

| Field | Meaning |
|---|---|
| `periods[]` | Per-month state: pool balance, collections, losses, OC ratio, reserve, tranche outstandings, per-step due / paid / shortfall, residual paid, shortfall flag |
| `tranches[]` | Per-tranche outputs: initial / final notional, cumulative interest paid + short, cumulative principal paid + short, cashflow stream, IRR, worst shortfall month |
| `originatorCashflows[]` | Full originator stream as described in §13 |
| `originatorIRR` | IRR of the originator stream |
| `cumLossesM` | Total losses across the deal |
| `cumOriginatorM` | Total cash to originator |
| `cumServicerM` | Total servicer fees collected |
| `trapEvents` | Number of periods the cash trap fired |
| `juniorFDRemainingM` | Cash FD residual at deal end (only if Cash FD chosen) |
| `flgBufferRemainingM`, `flgCalledM` | FLG state (only if FLG chosen) |
| `cumEisM` | Total EIS strip paid across the deal |
| `srAccelM` | Senior principal accelerated via cash trap |
| `killSwitchHit` | Whether the kill-switch fired |
| `eligibilityFactor` | Final replenishment quality factor |
| `finalPoolEclRate` | Final running ECL on the pool |

## Break-even

`runBreakeven(baseCfg, trancheType)` — binary search on `lossMult` to find the smallest stress multiple at which the named tranche's IRR turns non-positive.

```
lo = 1.0, hi = 10.0
for 20 iterations (or until hi − lo < 0.05):
    mid = (lo + hi) / 2
    rerun engine with lossMult = mid
    if tranche IRR is null or ≤ 0: hi = mid
    else:                            lo = mid
return (lo + hi) / 2
```

Output reads: "Senior breaks at 3.2× base ECL". Uses the full base configuration.

## NPV and IRR helpers

```
NPV(cashflows, annualRate):
    monthlyRate = annualRate / 12
    return Σ cf.amount / (1 + monthlyRate)^cf.month     (month=0 not discounted)

IRR(cashflows):
    Newton-Raphson on annualised rate, with t = cf.month / 12
```

## Viability tests

Per scenario, six binary tests:

| Test | Pass criterion |
|---|---|
| Senior interest never short | Senior cumulative interest shortfall < 0.01 |
| Senior principal repaid by maturity | Senior final notional < 0.5 |
| Senior break-even ≥ 2× base ECL | Senior break-even multiplier ≥ 2.0 |
| Senior realised yield ≥ target | Senior IRR ≥ Senior coupon − 0.001 |
| Originator residual positive | Total originator cash > 0 |
| Cash trap events ≤ 6 | Number of periods trap fired ≤ 6 |

Verdict:

- All 6 pass → **Viable**
- Senior tests (1–4) all pass, others fail → **Marginal**
- Any senior test fails → **Not viable**

"Lock structure for Deal Note" is enabled only when the Base scenario verdict is Viable.
