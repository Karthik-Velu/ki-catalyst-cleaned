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
