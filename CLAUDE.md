# Project conventions for Claude Code

## Git workflow
- After pushing a feature branch and opening a PR, **always merge it into `main` immediately** without asking for confirmation. Vercel production deploys from `main`, so the user expects edits to land there as soon as they're committed.
- Default branch for PRs: `main`.
- Create PRs as ready-for-review (not draft).

## Data conventions
- A canonical database is the single source of truth for every data point shown in the product. Any UI surface must reference fields that exist in the canonical schema.
- Additional derived fields require **explicit approval** from the user and must be implemented in the feature-generation module with a clear, documented formula / logic for how the variable is derived.
- Do not introduce new fields ad-hoc inside UI components.

## Canonical data system

The ingestion layer (Module 1) maps all originator data into a single internal schema before any validation or analytics runs. Downstream modules consume only the canonical schema — never raw originator files.

**Source of truth:** `Module1_DataIngestion_PRD_final.docx` (Section 1.7 — Canonical Internal Schema).

**Six sub-schemas:**

| Sub-schema | Grain | Purpose |
|---|---|---|
| `loan_master` | one row per loan | master reference table; all others join via `loan_id` |
| `loan_performance` | one row per `loan_id` × `period_id` | monthly performance history (DPD, payments, balance) |
| `borrower_profile` | one row per `borrower_id` | borrower attributes; multiple borrowers per loan possible |
| `bureau_tradeline` | one row per tradeline per borrower | external credit-bureau data |
| `transaction_data` | one row per transaction per borrower | M-Pesa / mobile-money / bank-statement data (optional) |
| `asset_class_extension` | one row per loan | dynamic fields defined in originator YAML (Agri, Vehicle, PAYG, MSME, JLG…) |

**Required vs optional** is recorded per field in the PRD. Cross-field rules (e.g. `disbursed_amount ≤ approved_amount`, balance monotonicity, DPD derivation tolerance) are enforced at ingestion.

**Field registry in the prototype:** `src/filter_bar.jsx → FIELD_REGISTRY`. When adding a new analytics view, look up the field there; if it's missing, check the PRD before adding it (it should exist in the canonical schema or be an approved derived feature).

**UI language:** do NOT expose the words "canonical schema" or "derived feature" to end users. Group fields by sub-schema name in the picker (Loan master, Performance, Borrower, Bureau, Transactions, Asset class). Computed features (e.g. `ki_grade`, `ecl_rate`) can appear under "Computed features" without the word "derived".

**PII handling:** raw national IDs, full names, mobile numbers, registration numbers are PII. They live in a PII-segregated vault, NOT in the canonical schema. The canonical schema carries only the non-PII `identity_ref` token. Never surface PII fields in the filter UI.

## Phase 1 scope (summary)

> Phase 1 is a **prototype spec** — no production development has happened yet.

**Goal 1 — Platform validated on two existing deals.** Build Loan Tape Analytics → Pool Construction → Structuring and validate by re-running **Apollo** (risk-ranked well, analytics easy) and **Mophones** (risk-ranked poorly, analytics very difficult) end-to-end with no offline analyst work. Apollo and Mophones are **not** live deals — they are historical transactions used purely as the validation harness across the two ends of the difficulty spectrum. The platform clears the gate when both reproduce end-to-end; only then do we onboard the first live transaction.

**Goal 2 — Sandbox for client onboarding.** For prospective institutional clients:
1. 3–4 curated datasets spanning African + a few Indian securitisation transactions, diverse enough (tenure, asset class) that different funder profiles find a portfolio worth evaluating.
2. At least one upload-and-map path so users can bring their own data into the sandbox and continue analysis.

**Key feedback in scope:**
- Vintage curves need additional analysis the prototype does not yet specify — product to connect with [analytics SME].
- Pool Construction must support a pre-defined pool flow where the pool is supplied and the lender optimises by swapping out ~10–20 % ([business stakeholder]). Prototype shows this as Review mode with segment-level ECL flags + segment swap workflow.

Full doc: `Phase_1_Scope_and_Feedback.md` (Word version: `Phase_1_Scope_and_Feedback.docx`).

## Structuring (Part C) — engine & UI architecture

> Detailed gap-closure history: `Structuring_Engine_Gaps_Plan.md`. Six chunks shipped (PRs #48–57). The engine now drives every UI configuration field — no theatrical inputs.

### Where the logic lives — `src/structuring.jsx`

- **`runWaterfallEngine(cfg)`** — securitisation per-period engine. Reads pool, tranches, OC/EIS/reserve config, expense list, priority lists (revolving + amortising), cash-trap config, eligibility rules, scenario overlays. Returns periods array + tranche cashflows + originator cashflows + summary metrics.
- **`runTermLoanEngine(cfg)`** — Term Loan engine. Charge type (Fixed/Floating), ACR floor + breach action (Cash sweep / Top-up / Default trigger), origination fee, prepay penalty, repayment frequency, NPV at cost of funds. Engine recovers pool collateral on default-trigger end.
- **`runBreakeven(baseCfg, trancheType, baseEngine)`** — binary search on `lossMult` for the smallest multiple at which tranche IRR ≤ 0. Uses the full engine config (not simplified defaults).
- **`computeNPV(cashflows, ratePa)` / `computeIRR(cashflows)`** — shared financial helpers.
- **`computeEligibilityFactor(rules)`** — translates filter-rule density into a 0.70–1.00 quality factor applied to replenishment pool ECL.

### Reserve account semantics

There is **one physical reserve account** (`reserveM` in the engine) with two configured bounds:
- **Reserve floor (% of pool)** — minimum. `reserve_topup` waterfall step keeps reserve ≥ floor by diverting collections.
- **Reserve cap (% of pool)** — maximum. Limits how much `cash_trap` (in Trap or Both mode) and `eis_strip` (in Trap treatment) can add.

Three waterfall steps fill the same account: `reserve_topup`, `cash_trap`, `eis_strip`. The UI exposes floor and cap as separate fields but they're bounds on the same `reserveM`.

### Cash trap mechanic

Activates when `OC ratio < OC trigger`. Once active, stays active until `OC ≥ Cure OC ratio` for `Cure periods` consecutive periods (closed-loop, not text). Behaviour controls where trapped cash goes:
- **Trap to reserve until cured** — adds to reserve up to cap
- **Accelerate senior amortisation** — pays down senior principal early (senior WAL shortens)
- **Both** — fills reserve to cap first, then accelerates senior with remainder

Separately, a **cumulative loss kill-switch** forces amortising mode once `cumLosses / poolInitial ≥ trigger %` — replenishment stops, deal winds down.

### Junior form mechanics (three distinct cashflow profiles)

Selector lives on the **junior tranche row** as a single 4-state inline dropdown (no separate "Junior form" global field):

- **Sold (Sub Note)** — junior is a real note sold externally. Originator gets no junior cashflow. Note balance writes down by losses.
- **Retained · Sub Note** — junior held by originator. Cash advance reduced by junior notional. Junior coupon + principal fold into originator cashflows.
- **Retained · Cash FD** — originator posts FD at month 0 (real outflow). FD account drains by losses. Residual FD released at maturity. No periodic coupon.
- **Retained · First-Loss Guarantee** — no month-0 outflow (contingent). FLG buffer drains by losses; each drain triggers a **negative** originator cashflow (FLG call). No release at maturity for unused capacity.

### Waterfall priority order — structural constraints enforced

The drag-drop priority list blocks moves that violate real-world seniority:

- Expenses must be first
- Senior interest before Mezz interest before Junior principal
- Senior principal before Mezz principal before Junior principal
- Interest before principal within the same tranche
- Cash trap before EIS strip before Residual
- Residual must be the very last line

Illegal drops are blocked at the drop handler with an inline error banner naming the specific pair.

### Eligibility rules — drive replenishment quality

`computeEligibilityFactor(rules)` returns 0.70–1.00 based on the count of active conditions in the eligibility rule set. Tighter rules → lower factor → lower-ECL replenishment pool → `effectiveEclRate` drifts down period-by-period during the revolving window. This makes the eligibility rules **drive the engine**, not just decorate the UI.

### Methodology flowchart

`WaterfallFlowchart` component (in `src/structuring.jsx`) renders a config-aware per-period flow diagram. Reads live state (priority list, junior form, EIS, cash trap, structure mode) and shows:

- Only the priority steps that are actually active under the current config (filters out replenishment for static, jr_principal for Cash FD/FLG, eis_strip when disabled)
- Cumulative-loss kill-switch diamond only for revolving deals
- Live numbers traced to config source (`from OC trigger`, `from Cum loss trigger`, `from Cure OC ratio`)
- Loss-absorption side-bar that adapts to the active junior form

The flowchart is the analyst-facing explanation of what the engine does.

## UI conventions for the structuring screens

- **InfoTip atom** (`src/atoms.jsx`) — small (i) icon next to jargon labels. Use it next to every term that a financial-newcomer might not know: OC trigger, EIS rate, cash trap behaviour, ACR floor, etc. Containers must have `overflow: visible` so the tooltip isn't clipped.
- **Structured over free-text**: any config that feeds the engine must be structured fields (numbers, dropdowns), not textareas. Free-text fields don't drive engine logic and create the appearance of theatre.
- **Trace numbers to source**: when a number appears in derived UI (flowchart, summary, viability tests), annotate it with its config source — e.g. `8% (from Cum loss trigger)`.
- **Selects in narrow grids**: default `.tt-select { min-width: 165px }`. For columns with long option text (junior retention selector with "Retained · First-Loss Guarantee"), apply `min-width: 190px` via a `tt-select--wide` class or column-specific CSS — table-scoped overrides will compete with these.
- **Capital stack is a "what you just built" preview** that lives **inside** the tranche table section (not as a standalone block). It's a visual recap, not a configuration unit.

## Shared reusable components

| Component | File | Purpose |
|---|---|---|
| `InfoTip` | `src/atoms.jsx` | Tooltip on jargon labels |
| `FilterBar` | `src/filter_bar.jsx` | Page-level filter chips with `pageId` scoping |
| `SuggestCohortsPanel` | `src/suggest_cohorts.jsx` | Analytics-side cohort discovery (Cross-dim + Cohort list) for TM, Vintage, LGD |
| `SuggestKnockoutsPanel` | `src/suggest_knockouts.jsx` | Pool-side exclusion-rule generator (Cohort knock-out + Cross-dim knock-out) with objective + constraint + greedy auto-select; used by Pool Optimizer, Pool Workbench, Pool Review (review mode) |
| `WaterfallFlowchart` | `src/structuring.jsx` | Config-aware methodology diagram for the securitisation waterfall |

## Hard-won lessons

- **The prototype is the spec** — for the Module 2 design doc, lift the engine semantics straight from `runWaterfallEngine` / `runTermLoanEngine`. The Jira C-series tickets reference both PR numbers (#48–57) and this engine implementation.
- **CSS specificity gotchas** — `.struct .struct-summary` at high line numbers will override `.struct-summary` rules above; always grep all occurrences when changing a styled component.
- **Branch hygiene** — rebase onto origin/main before opening a PR; the auto-merge will conflict on overlapping commits otherwise.

