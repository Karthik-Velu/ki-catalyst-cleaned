# Reserve Accounts in Real Life — A Practical Guide

How cash reserve accounts actually work in real-world securitisations: what they
are, why they exist, who funds them, how they get used, and what happens to them
at deal end. Anchored to typical Indian and African structured-finance
practice.

---

## 1. What a reserve account is, in one line

A ring-fenced bank account held by the SPV (or trustee), pre-funded at deal
close, whose only job is to plug shortfalls in scheduled investor payments
before those shortfalls become defaults.

If the loan book has a bad month, collections fall short, and senior investors
would otherwise miss a coupon — the reserve gets drawn down to make them whole.

---

## 2. Why reserves exist

In a securitisation, investor coupons are due on fixed dates. But loan
collections are noisy:

- Borrowers pay late
- Some default
- Originators miss their collection cycle
- Holidays and weekends cause administrative lag

Without a reserve, even small operational hiccups can cause a missed investor
payment — which is a **technical default event** in most deal documents and
triggers a cascade of remedies (acceleration, trustee enforcement, downgrade,
etc.) that nobody actually wants.

The reserve absorbs this volatility. As long as the reserve has cash, missed
collections can be smoothed over.

---

## 3. Who funds the reserve

This is the **first thing to understand** — and the question the prototype's
"Option A" answers correctly.

### Three common funding patterns

**1. Originator-funded (most common in Indian / African deals)**

At deal close, the originator deposits the required reserve amount into the
SPV's reserve account. This is a real cash outflow for the originator on day
zero.

```
Originator's day-1 cash =
    + Proceeds from selling notes to external investors
    − Loan book transferred to SPV (at face / negotiated price)
    − Cash reserve posted into SPV escrow
    − Cash FD posted (if junior is Cash FD)
```

The reserve sits at the target level from the start. The `reserve_topup`
waterfall step only fires if the reserve gets drawn down later in the deal.

**2. Funded from senior advance proceeds**

A slice of the senior advance is held back and parked in the reserve account.
In effect, senior investors are partly self-insuring. Cleaner from the
originator's cash perspective but unusual in Indian deals.

**3. Funded from collections in the first few months**

Reserve starts at zero. Each period, a slice of pool collections diverts to
the reserve until it hits the target. This is what the prototype was doing
*before* Option A — it's a valid simplification but doesn't match real-deal
mechanics, and it overstates the cash flowing to senior interest in the early
months.

In practice this pattern only appears for deals where the rating agency
explicitly allows reserve build-up over time (uncommon).

---

## 4. The three reserve bounds

In a well-structured deal there are three numbers that matter:

| Bound | Meaning |
|---|---|
| **Initial funding** | Cash deposited at deal close |
| **Floor** | Minimum maintained throughout the deal (`reserve_topup` defends) |
| **Cap** | Maximum the reserve can hold (excess flows out to originator) |

Typical convention: **initial funding = floor**. So the reserve starts at
target and stays there unless something forces a drawdown.

The cap exists so that reserve doesn't keep accumulating indefinitely. Without
a cap, a Trap-mode cash trap event could send too much cash to reserve and
starve the originator of residual. The cap is the relief valve.

### Sizing the bounds — typical Indian conventions

| Asset class | Floor (% of pool) | Cap (% of pool) |
|---|---|---|
| MSME / SME | 1.0% – 3.0% | 5.0% – 8.0% |
| Microfinance | 2.0% – 5.0% | 6.0% – 10.0% |
| Agri | 1.5% – 4.0% | 5.0% – 8.0% |
| Auto / Vehicle | 0.5% – 2.0% | 3.0% – 5.0% |
| Housing (mortgage) | 0.5% – 1.5% | 2.0% – 4.0% |

Sized larger for asset classes with higher monthly cashflow volatility.
Microfinance and Agri tend to need bigger reserves because seasonal collection
swings are real (harvest cycles, festival borrowing) and missed coupons would
be embarrassing.

---

## 5. How the reserve gets drawn down — and refilled

The reserve isn't decorative. It actively releases cash to plug shortfalls,
then gets refilled.

### Drawdown — when reserve releases cash

The waterfall walks through senior interest, mezz interest, etc. in priority
order. At each step, if there's not enough cash from collections to pay the
amount due, the reserve is drawn to cover the gap.

```
For each step in waterfall:
    due = step's payment formula
    paid = min(due, running_cash)
    shortfall = due - paid

    if shortfall > 0 and reserve > 0:
        draw = min(shortfall, reserve)
        reserve -= draw
        paid += draw
        shortfall -= draw

    # remaining shortfall (if any) is unpaid → recorded as a credit event
```

In the prototype today, we **don't** model the drawdown step explicitly. The
engine instead records shortfalls and the analyst sees them in the cashflow
schedule. A production engine should drain reserve to cover shortfalls before
declaring a shortfall.

### Refill — when reserve gets topped up

After all scheduled payments are made, if reserve < floor, the next round of
collections refills it via the `reserve_topup` step.

So the loop in normal months is:
1. Reserve at floor
2. Period collections come in
3. Pay scheduled obligations (interest, principal)
4. `reserve_topup` step is a no-op (reserve already at floor)
5. Excess flows to next priority steps (replenishment, cash trap, EIS, residual)

In a bad month:
1. Reserve at floor
2. Period collections insufficient to cover all obligations
3. Reserve drawn down by the shortfall amount
4. Reserve now below floor
5. Next period, `reserve_topup` step pays into reserve from collections — preferentially over later priority steps — until reserve is restored to floor

---

## 6. Position in the waterfall — three conventions

Where the `reserve_topup` step sits in the priority order varies by deal
type. The position determines what the reserve is *for*.

### Convention A: After interest, before principal (most common)

```
expenses → sr_int → mz_int → reserve_topup → sr_principal → mz_principal → ...
```

**The reserve is a senior-interest liquidity backstop.** Interest gets paid
first (highest priority for noteholders); then reserve gets refilled if drawn
down; then principal pays. This is the prototype default and what most rating
agencies expect.

### Convention B: After all interest and principal (subordinated cushion)

```
expenses → sr_int → mz_int → sr_principal → mz_principal → reserve_topup → ...
```

**The reserve is a tail-risk cushion.** All scheduled note payments must come
first; reserve only refills from genuine excess. Used in deals where
investors believe the reserve is excessive padding.

### Convention C: After senior only (senior-specific protection)

```
expenses → sr_int → sr_principal → reserve_topup → mz_int → mz_principal → ...
```

**The reserve protects senior, not mezz.** Less common but appears in
bifurcated-investor deals where the senior tranche is investment-grade and
the mezz is high-yield.

---

## 7. What happens at deal end

At maturity (or earlier amortisation completion), the reserve has remaining
cash. Conventions for releasing it:

**1. Originator gets it back**

Most common. Reserve was originator-funded at close; if not drawn during the
deal, originator gets the residual back as part of their final cashflow.

In our prototype: residual reserve gets included in the originator's final
cashflow at engine end.

**2. Reserve becomes the recovery pool on default**

If the deal hit a default trigger (cum loss kill-switch, ACR breach, etc.),
the reserve may be applied first to make senior whole before any pool
collateral is liquidated.

**3. Released gradually as pool runs off**

In some structures the reserve floor is set as a % of *current pool balance*
rather than initial pool. As pool runs off, floor drops, and excess reserve
flows back to originator each period. Not modelled in the prototype — our
floor is fixed at initial pool size.

---

## 8. Reserve interactions with cash trap and EIS

The reserve account is the **destination** for three different waterfall
mechanics:

| Mechanism | Trigger | When it fills the reserve |
|---|---|---|
| `reserve_topup` | Reserve < floor | Always-on maintenance. Top up to floor. |
| `cash_trap` (Trap mode) | OC < trigger | Stress build. Top up toward cap. |
| `eis_strip` (Trap treatment) | Every period if EIS on | Programmatic build. Top up toward cap. |

The **floor and cap** are sequential bounds:

```
        ┌─ Reserve cap  ────────────────────  excess above this → originator / senior accel
        │       ▲
        │       │ cash_trap fills (when OC < trigger)
        │       │ eis_strip fills (when EIS in Trap mode)
        │       │
        ├─ Reserve floor  ─────────────────  defended by reserve_topup
        │       ▲
        │       │ reserve_topup fills (when reserve drops below floor)
        │       │
        └─ 0
```

In a quiet deal, the reserve sits exactly at the floor. In a deal with
deteriorating OC (cash trap firing), it climbs toward the cap. With EIS in
Trap mode, the climb happens gradually every period regardless of stress.

---

## 9. Worked example — Kwanza Finance pool

Using the prototype default (pool 2,420 M KES):

| Bound | % of pool | KES amount |
|---|---|---|
| Initial funding | 1.0% | 24.2 M |
| Floor | 1.0% | 24.2 M |
| Cap | 5.0% | 121.0 M |

**At deal close (after Option A):**

```
Originator's day-1 cash =
    + 1,815 M  (Senior notes sold)
    + 194 M    (Mezz notes sold)
    + 121 M    (Junior notes, if Sub Note sold externally; subtract if retained)
    − 2,420 M  (Loan book transferred to SPV at face)
    − 24.2 M   (Reserve funded into SPV escrow)
    ─────────
    = −314.2 M  (Net outflow before any retention adjustment)
```

The reserve is at 24.2 M from period 0. The `reserve_topup` step does
nothing each period because reserve is already at floor.

**Under Severe Stress (loss multiplier 2.5×):**

Say in month 18, collections fall 12 M short of senior interest due. Reserve
is drawn down: `reserve = 24.2 − 12 = 12.2 M`. Month 19, `reserve_topup`
step pays 12 M from collections to bring it back to 24.2 M floor. This 12 M
comes preferentially before principal payments — interest gets paid in
month 18 (no shortfall recorded) and reserve gets topped up in month 19.

**EIS strip in Trap mode:**

EIS rate 2%. Each period: `gross = poolBalance × 2% / 12 ≈ 4 M`. Net of
period losses: maybe 3 M flows into reserve each period. Over 18 months of
revolving: reserve climbs from 24.2 M floor to ~78 M (under cap). Cash trap
firing in a stressed scenario would push it higher, up to the 121 M cap.

**At deal end:**

If reserve ends at 95 M, originator gets that 95 M back as part of their
final cashflow. They posted 24.2 M at close, so the net additional return is
~71 M from EIS-strip accumulation.

---

## 10. Common variations not modelled (yet)

The prototype's reserve model is sufficient for most deal types but
simplifies a few real-world variations:

**a. Dynamic floor (% of current pool)**

Real deals often scale the floor down as the pool amortises. e.g. floor at
1% of *current* outstanding rather than 1% of initial. As pool shrinks,
floor drops, excess reserve flows to originator each period.

Prototype: floor is fixed at `1% × poolInitial` throughout.

**b. Step-down dates**

Reserve floor steps down at predefined dates (e.g. month 12: floor drops to
0.5%, month 24: drops to 0.25%). Releases reserve back to originator at
each step-down.

Prototype: single fixed floor.

**c. Separate interest reserve vs principal reserve**

Some deals maintain two separate reserves with different purposes — one for
interest shortfalls, one for principal. Each has its own floor / cap.

Prototype: single physical reserve account.

**d. Liquidity facility instead of (or alongside) reserve**

Bank line that can be drawn instead of a pre-funded reserve. Cheaper for the
originator (no upfront cash outlay) but adds a third-party dependency.

Prototype: no liquidity facility modelling.

**e. Reserve as collateral for hedging**

In USD-denominated deals with INR receivables, reserve sometimes posts as
margin for FX hedges. Different mechanic entirely.

Prototype: single-currency deals only.

---

## 11. What changed in the prototype (Option A summary)

Before:

- Reserve starts at 0 at deal close
- `reserve_topup` step fills it from collections over the first 1–3 months
- Misleading: senior interest coverage in early months looked tighter than
  it really is in a real deal

After:

- New config field **Initial funding (% of pool)** — defaults to floor
- Engine starts `reserve = initialFunding × poolInitial` at month 0
- Originator's month-0 cash advance reduces by the initial funding amount
  (real cash outflow — they posted the reserve)
- `reserve_topup` step is mostly a no-op now (reserve already at floor)
- Step only fires if reserve gets drawn below floor by a shortfall

This matches real-deal mechanics: reserve is funded at close, lives at
floor, replenishes if drawn.

---

## 12. Bottom line for the analyst

When you configure a securitisation in the prototype:

1. **Initial funding** = how much cash the originator posts at deal close
   into the reserve account. Reduces their day-1 cash. Most deals: set this
   equal to the floor.

2. **Reserve floor** = minimum maintained throughout. If the reserve gets
   drawn down during the deal (e.g. to cover a missed coupon), the
   `reserve_topup` step refills it from subsequent collections.

3. **Reserve cap** = maximum the reserve can hold. Once full, excess
   diverted cash (from cash trap or EIS strip) flows to the originator
   (Trap mode) or to senior pay-down (Both mode).

4. **Position of `reserve_topup` in waterfall** = what the reserve is *for*.
   After interest = liquidity backstop. After principal = tail cushion.

The reserve is one of the strongest signals to investors and rating agencies
about how seriously a deal is being structured. A well-sized reserve at
appropriate floor / cap bounds, funded at close, signals that the originator
has skin in the game and the deal is built to weather collection volatility.
