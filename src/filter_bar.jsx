/* global React, Icon, Button, Tag, DATA */
// ============ Configurable Filters & Bins ============
// Single source of truth for the filter+bin UI used across all analytics pages.
// View-layer only: feature generation owns its own canonical bins (DPD bands,
// vintage bands, etc). Filter state never writes back to feature-gen tables.
//
// Variable typology:
//   boolean             — Yes/No/(Unknown)
//   categorical-small   — ≤12 distinct values; multi-select checklist
//   categorical-large   — >12 distinct; multi-select + grouping
//   ordinal             — small ordered set (e.g. risk grade A→F)
//   numeric             — continuous; range bins with histogram
//   date                — period bins (day/week/month/quarter/year) + custom
//   hierarchical        — drill-down tree (region → country → state)
//   identifier          — excluded from filter picker
//   free-text           — search/contains only (no binning)

const { useState, useEffect, useMemo, useRef, useCallback } = React;

// ============================================================
// 1. FIELD REGISTRY — full canonical schema + computed features
// ============================================================
// Mirrors Module 1 PRD §1.7 (Canonical Internal Schema). Six sub-schemas:
//   loan_master · loan_performance · borrower_profile · bureau_tradeline
//   transaction_data · asset_class_extension
// PII fields (full_name, mobile_number, registration_number, raw national ID)
// are intentionally excluded — they live in a PII-segregated vault, not the
// canonical schema.
//
// `subSchema` groups fields in the field picker. Computed features live under
// subSchema = 'computed' and are surfaced without the word "derived".

const SUB_SCHEMAS = [
  { id: 'loan_master',           label: 'Loan master' },
  { id: 'loan_performance',      label: 'Performance history' },
  { id: 'borrower_profile',      label: 'Borrower profile' },
  { id: 'bureau_tradeline',      label: 'Bureau tradelines' },
  { id: 'transaction_data',      label: 'Transactions' },
  { id: 'asset_class_extension', label: 'Asset class extension' },
  { id: 'computed',              label: 'Computed features' },
];

const FIELD_REGISTRY = [
  // ═══════════ loan_master ═══════════
  { id: 'loan_id', label: 'Loan ID', type: 'identifier', subSchema: 'loan_master',
    description: 'Primary key — unique within the tape' },

  { id: 'product_type', label: 'Product type', type: 'categorical-small', subSchema: 'loan_master',
    description: 'Originator product classification',
    values: [
      { value: 'Agricultural', count: 980, pct: 53.1 },
      { value: 'MSME',         count: 612, pct: 33.1 },
      { value: 'Consumer',     count: 255, pct: 13.8 },
    ], nullCount: 0 },

  { id: 'geography', label: 'Geography', type: 'categorical-small', subSchema: 'loan_master',
    description: 'Country or region',
    values: [
      { value: 'Western Kenya', count: 440, pct: 23.8 },
      { value: 'Nairobi',       count: 385, pct: 20.8 },
      { value: 'Rift Valley',   count: 340, pct: 18.4 },
      { value: 'Nyanza',        count: 290, pct: 15.7 },
      { value: 'Coast',         count: 240, pct: 13.0 },
      { value: 'Eastern',       count: 152, pct: 8.2  },
    ], nullCount: 0 },

  { id: 'currency', label: 'Currency', type: 'categorical-small', subSchema: 'loan_master',
    description: 'ISO 4217 currency code',
    values: [
      { value: 'KES', count: 1847, pct: 100.0 },
    ], nullCount: 0 },

  { id: 'interest_rate_type', label: 'Interest rate type', type: 'categorical-small', subSchema: 'loan_master',
    description: 'Fixed / Floating / Reducing-balance',
    values: [
      { value: 'Reducing-balance', count: 1410, pct: 76.3 },
      { value: 'Fixed',            count: 372,  pct: 20.1 },
      { value: 'Floating',         count: 65,   pct: 3.5  },
    ], nullCount: 0 },

  { id: 'acquisition_channel', label: 'Acquisition channel', type: 'categorical-small', subSchema: 'loan_master',
    description: 'Channel through which the loan was acquired',
    values: [
      { value: 'Field officer',     count: 712, pct: 38.6 },
      { value: 'Branch walk-in',    count: 426, pct: 23.1 },
      { value: 'Digital app',       count: 318, pct: 17.2 },
      { value: 'Partner / DSA',     count: 224, pct: 12.1 },
      { value: 'Referral',          count: 104, pct: 5.6  },
      { value: 'Cooperative group', count: 63,  pct: 3.4  },
    ], nullCount: 0 },

  { id: 'interest_rate', label: 'Interest rate', type: 'numeric', subSchema: 'loan_master',
    description: 'Annual interest rate (% p.a.)',
    unit: '%', range: [0, 50],
    histogram: [
      { lo: 0,  hi: 10, count: 142 },
      { lo: 10, hi: 15, count: 386 },
      { lo: 15, hi: 20, count: 712 },
      { lo: 20, hi: 25, count: 458 },
      { lo: 25, hi: 35, count: 121 },
      { lo: 35, hi: 50, count: 28  },
    ], nullCount: 0 },

  { id: 'approved_amount', label: 'Approved amount', type: 'numeric', subSchema: 'loan_master',
    description: 'Sanctioned loan amount in originator currency',
    unit: 'KES', range: [0, 6000000],
    histogram: [
      { lo: 0,       hi: 100000,  count: 260 },
      { lo: 100000,  hi: 500000,  count: 660 },
      { lo: 500000,  hi: 1000000, count: 530 },
      { lo: 1000000, hi: 2000000, count: 290 },
      { lo: 2000000, hi: 6000000, count: 107 },
    ], nullCount: 0 },

  { id: 'disbursed_amount', label: 'Disbursed amount', type: 'numeric', subSchema: 'loan_master',
    description: 'Actual disbursed amount (≤ approved_amount)',
    unit: 'KES', range: [0, 5000000],
    histogram: [
      { lo: 0,       hi: 100000,  count: 280 },
      { lo: 100000,  hi: 500000,  count: 690 },
      { lo: 500000,  hi: 1000000, count: 510 },
      { lo: 1000000, hi: 2000000, count: 270 },
      { lo: 2000000, hi: 5000000, count: 97  },
    ], nullCount: 0 },

  { id: 'loan_term_months', label: 'Loan term', type: 'numeric', subSchema: 'loan_master',
    description: 'Contractual tenor in months',
    unit: 'months', range: [0, 84],
    histogram: [
      { lo: 0,  hi: 6,  count: 124 },
      { lo: 6,  hi: 12, count: 354 },
      { lo: 12, hi: 24, count: 712 },
      { lo: 24, hi: 36, count: 446 },
      { lo: 36, hi: 60, count: 178 },
      { lo: 60, hi: 84, count: 33  },
    ], nullCount: 0 },

  { id: 'recovery_amount', label: 'Recovery amount', type: 'numeric', subSchema: 'loan_master',
    description: 'Cumulative recovered after write-off',
    unit: 'KES', range: [0, 2000000],
    histogram: [
      { lo: 0,      hi: 50000,   count: 198 },
      { lo: 50000,  hi: 200000,  count: 56  },
      { lo: 200000, hi: 500000,  count: 18  },
      { lo: 500000, hi: 2000000, count: 8   },
    ], nullCount: 1567 },

  { id: 'disbursement_date', label: 'Disbursement date', type: 'date', subSchema: 'loan_master',
    description: 'Date the loan was originated',
    range: ['2021-03-14', '2026-02-28'],
    histogram: [
      { period: '2021', count: 320 },
      { period: '2022', count: 410 },
      { period: '2023', count: 618 },
      { period: '2024', count: 499 },
    ], nullCount: 0 },

  { id: 'restructure_date', label: 'Restructure date', type: 'date', subSchema: 'loan_master',
    description: 'Date the loan was restructured (if applicable)',
    range: ['2022-01-15', '2025-12-30'],
    histogram: [
      { period: '2022', count: 12 }, { period: '2023', count: 31 },
      { period: '2024', count: 38 }, { period: '2025', count: 13 },
    ], nullCount: 1753 },

  { id: 'write_off_date', label: 'Write-off date', type: 'date', subSchema: 'loan_master',
    description: 'Date the loan was written off',
    range: ['2022-04-20', '2026-02-12'],
    histogram: [
      { period: '2022', count: 38 }, { period: '2023', count: 89 },
      { period: '2024', count: 96 }, { period: '2025', count: 57 },
    ], nullCount: 1567 },

  { id: 'top_up_flag', label: 'Top-up loan', type: 'boolean', subSchema: 'loan_master',
    description: 'True if this row represents a top-up disbursement',
    values: [
      { value: 'Yes', count: 142,  pct: 7.7  },
      { value: 'No',  count: 1705, pct: 92.3 },
    ], nullCount: 0 },

  { id: 'restructured_flag', label: 'Restructured', type: 'boolean', subSchema: 'loan_master',
    description: 'Loan terms modified post-disbursement',
    values: [
      { value: 'Yes', count: 94,   pct: 5.1  },
      { value: 'No',  count: 1753, pct: 94.9 },
    ], nullCount: 0 },

  { id: 'write_off_flag', label: 'Written off', type: 'boolean', subSchema: 'loan_master',
    description: 'Loan has been written off',
    values: [
      { value: 'Yes', count: 280,  pct: 15.2 },
      { value: 'No',  count: 1567, pct: 84.8 },
    ], nullCount: 0 },

  { id: 'disbursement_tranche_number', label: 'Tranche number', type: 'ordinal', subSchema: 'loan_master',
    description: 'Sequential tranche number for multi-tranche disbursements',
    values: [
      { value: '1', count: 1705, pct: 92.3 },
      { value: '2', count: 108,  pct: 5.8  },
      { value: '3', count: 28,   pct: 1.5  },
      { value: '4+',count: 6,    pct: 0.3  },
    ], nullCount: 0 },

  { id: 'branch_code', label: 'Branch code', type: 'categorical-large', subSchema: 'loan_master',
    description: 'Originator branch / disbursement unit',
    values: [
      { value: 'NBO-CBD',     count: 218, pct: 11.8 }, { value: 'NBO-WEST',    count: 167, pct: 9.0  },
      { value: 'NBO-EAST',    count: 142, pct: 7.7  }, { value: 'KSM-MAIN',    count: 130, pct: 7.0  },
      { value: 'ELD-MAIN',    count: 118, pct: 6.4  }, { value: 'NKR-MAIN',    count: 108, pct: 5.8  },
      { value: 'MSA-NYALI',   count: 96,  pct: 5.2  }, { value: 'KKG-MAIN',    count: 84,  pct: 4.5  },
      { value: 'KSI-MAIN',    count: 76,  pct: 4.1  }, { value: 'KTL-MAIN',    count: 68,  pct: 3.7  },
      { value: 'NYE-MAIN',    count: 60,  pct: 3.2  }, { value: 'EMB-MAIN',    count: 52,  pct: 2.8  },
      { value: 'MRA-MAIN',    count: 48,  pct: 2.6  }, { value: 'GRG-MAIN',    count: 44,  pct: 2.4  },
      { value: 'BMB-MAIN',    count: 40,  pct: 2.2  }, { value: 'KSM-DUNGA',   count: 36,  pct: 1.9  },
      { value: 'NKR-PIPELINE',count: 32,  pct: 1.7  }, { value: 'KCA-MAIN',    count: 28,  pct: 1.5  },
      { value: 'MGD-MAIN',    count: 24,  pct: 1.3  }, { value: 'WJR-MAIN',    count: 20,  pct: 1.1  },
      { value: 'Other (24)',  count: 256, pct: 13.9 },
    ], nullCount: 0 },

  // ═══════════ loan_performance ═══════════
  { id: 'period_id', label: 'Period (month)', type: 'date', subSchema: 'loan_performance',
    description: 'Reporting period end date (typically month-end)',
    range: ['2021-03-31', '2026-02-28'],
    histogram: [
      { period: '2024-Q1', count: 4180 }, { period: '2024-Q2', count: 4220 },
      { period: '2024-Q3', count: 4260 }, { period: '2024-Q4', count: 4290 },
      { period: '2025-Q1', count: 4320 }, { period: '2025-Q2', count: 4350 },
      { period: '2025-Q3', count: 4380 }, { period: '2025-Q4', count: 4410 },
      { period: '2026-Q1', count: 2940 },
    ], nullCount: 0 },

  { id: 'days_past_due', label: 'Days past due', type: 'numeric', subSchema: 'loan_performance',
    description: 'DPD as computed by the platform (derived if not supplied)',
    unit: 'days', range: [0, 365],
    histogram: [
      { lo: 0,   hi: 1,   count: 1148 },
      { lo: 1,   hi: 30,  count: 306  },
      { lo: 30,  hi: 60,  count: 190  },
      { lo: 60,  hi: 90,  count: 121  },
      { lo: 90,  hi: 180, count: 56   },
      { lo: 180, hi: 365, count: 26   },
    ], nullCount: 0 },

  { id: 'outstanding_principal', label: 'Outstanding principal', type: 'numeric', subSchema: 'loan_performance',
    description: 'Remaining principal balance at period end',
    unit: 'KES', range: [0, 5000000],
    histogram: [
      { lo: 0,       hi: 100000,  count: 280 },
      { lo: 100000,  hi: 500000,  count: 690 },
      { lo: 500000,  hi: 1000000, count: 510 },
      { lo: 1000000, hi: 2000000, count: 270 },
      { lo: 2000000, hi: 5000000, count: 97  },
    ], nullCount: 0 },

  { id: 'total_due', label: 'Total due (period)', type: 'numeric', subSchema: 'loan_performance',
    description: 'Total scheduled repayment for the period (principal + interest + fees)',
    unit: 'KES', range: [0, 200000],
    histogram: [
      { lo: 0,     hi: 10000,  count: 412 }, { lo: 10000, hi: 25000, count: 612 },
      { lo: 25000, hi: 50000,  count: 486 }, { lo: 50000, hi: 100000,count: 246 },
      { lo: 100000,hi: 200000, count: 91  },
    ], nullCount: 0 },

  { id: 'total_paid', label: 'Total paid (period)', type: 'numeric', subSchema: 'loan_performance',
    description: 'Total amount actually collected in the period',
    unit: 'KES', range: [0, 200000],
    histogram: [
      { lo: 0,     hi: 10000,  count: 538 }, { lo: 10000, hi: 25000, count: 596 },
      { lo: 25000, hi: 50000,  count: 432 }, { lo: 50000, hi: 100000,count: 198 },
      { lo: 100000,hi: 200000, count: 83  },
    ], nullCount: 0 },

  { id: 'prepayment_amount', label: 'Prepayment amount', type: 'numeric', subSchema: 'loan_performance',
    description: 'Amount paid above total_due (early repayment indicator)',
    unit: 'KES', range: [0, 500000],
    histogram: [
      { lo: 0,     hi: 5000,   count: 1542 },
      { lo: 5000,  hi: 25000,  count: 184  },
      { lo: 25000, hi: 100000, count: 89   },
      { lo: 100000,hi: 500000, count: 32   },
    ], nullCount: 0 },

  { id: 'restructured_this_period', label: 'Restructured this period', type: 'boolean', subSchema: 'loan_performance',
    description: 'True if the loan was restructured in this reporting period',
    values: [
      { value: 'Yes', count: 31,   pct: 1.7  },
      { value: 'No',  count: 1816, pct: 98.3 },
    ], nullCount: 0 },

  // ═══════════ borrower_profile ═══════════
  { id: 'borrower_role', label: 'Borrower role', type: 'categorical-small', subSchema: 'borrower_profile',
    description: 'primary / co_borrower / guarantor',
    values: [
      { value: 'primary',     count: 1847, pct: 64.2 },
      { value: 'co_borrower', count: 712,  pct: 24.7 },
      { value: 'guarantor',   count: 319,  pct: 11.1 },
    ], nullCount: 0 },

  { id: 'borrower_type', label: 'Borrower type', type: 'categorical-small', subSchema: 'borrower_profile',
    description: 'individual / business',
    values: [
      { value: 'individual', count: 1318, pct: 71.4 },
      { value: 'business',   count: 529,  pct: 28.6 },
    ], nullCount: 0 },

  { id: 'gender', label: 'Gender', type: 'categorical-small', subSchema: 'borrower_profile',
    description: 'Borrower gender (where collected)',
    values: [
      { value: 'M',     count: 781, pct: 59.3 },
      { value: 'F',     count: 512, pct: 38.8 },
      { value: 'Other', count: 25,  pct: 1.9  },
    ], nullCount: 529 },

  { id: 'date_of_birth', label: 'Date of birth', type: 'date', subSchema: 'borrower_profile',
    description: 'Used for age-based eligibility rules (individuals only)',
    range: ['1955-01-01', '2005-12-31'],
    histogram: [
      { period: '1955-1969', count: 124 }, { period: '1970-1979', count: 286 },
      { period: '1980-1989', count: 412 }, { period: '1990-1999', count: 380 },
      { period: '2000-2005', count: 116 },
    ], nullCount: 529 },

  { id: 'entity_type', label: 'Entity type', type: 'categorical-small', subSchema: 'borrower_profile',
    description: 'Sole proprietor / Partnership / Limited (business borrowers)',
    values: [
      { value: 'Sole proprietor', count: 296, pct: 56.0 },
      { value: 'Partnership',     count: 142, pct: 26.8 },
      { value: 'Limited',         count: 91,  pct: 17.2 },
    ], nullCount: 1318 },

  { id: 'industry_code', label: 'Industry code', type: 'categorical-large', subSchema: 'borrower_profile',
    description: 'Industry classification (business borrowers)',
    values: [
      { value: 'Agri-crops',       count: 94 }, { value: 'Agri-livestock', count: 62 },
      { value: 'Retail',           count: 88 }, { value: 'Food services',  count: 54 },
      { value: 'Transport',        count: 48 }, { value: 'Manufacturing',  count: 41 },
      { value: 'Construction',     count: 38 }, { value: 'Personal services',count: 32 },
      { value: 'Wholesale',        count: 28 }, { value: 'Education',      count: 18 },
      { value: 'Healthcare',       count: 14 }, { value: 'Other',          count: 12 },
    ], nullCount: 1318 },

  // ═══════════ bureau_tradeline ═══════════
  { id: 'total_credit_facilities', label: 'Total credit facilities', type: 'numeric', subSchema: 'bureau_tradeline',
    description: 'Total facilities across all lenders (borrower-level)',
    unit: 'count', range: [0, 20],
    histogram: [
      { lo: 0, hi: 2,  count: 612 }, { lo: 2, hi: 5,  count: 798 },
      { lo: 5, hi: 10, count: 326 }, { lo: 10,hi: 20, count: 111 },
    ], nullCount: 0 },

  { id: 'total_outstanding_bureau', label: 'Total outstanding (bureau)', type: 'numeric', subSchema: 'bureau_tradeline',
    description: 'Total outstanding across all bureau-reported facilities',
    unit: 'KES', range: [0, 10000000],
    histogram: [
      { lo: 0,       hi: 100000,   count: 412 },
      { lo: 100000,  hi: 500000,   count: 698 },
      { lo: 500000,  hi: 2000000,  count: 526 },
      { lo: 2000000, hi: 10000000, count: 211 },
    ], nullCount: 0 },

  { id: 'current_dpd_bureau', label: 'Current DPD (bureau)', type: 'numeric', subSchema: 'bureau_tradeline',
    description: 'DPD on this tradeline as of bureau report date',
    unit: 'days', range: [0, 365],
    histogram: [
      { lo: 0,   hi: 30,  count: 1280 }, { lo: 30,  hi: 60, count: 168 },
      { lo: 60,  hi: 90,  count: 124 },  { lo: 90,  hi: 180,count: 76 },
      { lo: 180, hi: 365, count: 32 },
    ], nullCount: 167 },

  { id: 'worst_dpd_ever_tradeline', label: 'Worst DPD ever', type: 'numeric', subSchema: 'bureau_tradeline',
    description: 'Historical maximum DPD ever recorded for this tradeline',
    unit: 'days', range: [0, 720],
    histogram: [
      { lo: 0,   hi: 30,  count: 982 }, { lo: 30,  hi: 90, count: 412 },
      { lo: 90,  hi: 180, count: 286 }, { lo: 180, hi: 360,count: 124 },
      { lo: 360, hi: 720, count: 43 },
    ], nullCount: 0 },

  { id: 'account_status_bureau', label: 'Bureau account status', type: 'categorical-small', subSchema: 'bureau_tradeline',
    description: 'Current / Written_off / Restructured / Closed',
    values: [
      { value: 'Current',     count: 1380, pct: 74.7 },
      { value: 'Restructured',count: 184,  pct: 10.0 },
      { value: 'Written_off', count: 167,  pct: 9.0  },
      { value: 'Closed',      count: 116,  pct: 6.3  },
    ], nullCount: 0 },

  { id: 'lender_name', label: 'Lender name', type: 'categorical-large', subSchema: 'bureau_tradeline',
    description: 'Lender holding the tradeline',
    values: [
      { value: 'KCB Bank',         count: 312 }, { value: 'Equity Bank',     count: 286 },
      { value: 'Co-op Bank',       count: 198 }, { value: 'NCBA',            count: 174 },
      { value: 'Family Bank',      count: 142 }, { value: 'Stanbic',         count: 118 },
      { value: 'Absa',             count: 96  }, { value: 'I&M',             count: 82  },
      { value: 'M-Shwari',         count: 78  }, { value: 'KCB M-Pesa',      count: 62  },
      { value: 'Branch',           count: 54  }, { value: 'Tala',            count: 48  },
      { value: 'Faulu',            count: 42  }, { value: 'SMEP',            count: 36  },
      { value: 'Other (18)',       count: 119 },
    ], nullCount: 0 },

  { id: 'bureau_report_date', label: 'Bureau report date', type: 'date', subSchema: 'bureau_tradeline',
    description: 'Date the bureau report was generated',
    range: ['2024-01-15', '2026-04-30'],
    histogram: [
      { period: '2024', count: 482 }, { period: '2025', count: 786 },
      { period: '2026', count: 579 },
    ], nullCount: 0 },

  // ═══════════ transaction_data (optional sub-schema) ═══════════
  { id: 'transaction_type', label: 'Transaction type', type: 'categorical-small', subSchema: 'transaction_data',
    description: 'M-Pesa / bank_transfer / cash / other',
    values: [
      { value: 'M-Pesa',        count: 18420, pct: 62.1 },
      { value: 'bank_transfer', count: 6840,  pct: 23.1 },
      { value: 'cash',          count: 3260,  pct: 11.0 },
      { value: 'other',         count: 1140,  pct: 3.8  },
    ], nullCount: 0 },

  { id: 'channel', label: 'Payment channel', type: 'categorical-small', subSchema: 'transaction_data',
    description: 'MPESA / Airtel Money / ATM / Branch / etc.',
    values: [
      { value: 'MPESA',        count: 16210 }, { value: 'Airtel Money',  count: 2210 },
      { value: 'ATM',          count: 3140 },  { value: 'Branch',        count: 4280 },
      { value: 'Online banking',count: 2620 }, { value: 'POS',           count: 1200 },
    ], nullCount: 0 },

  { id: 'transaction_amount', label: 'Transaction amount', type: 'numeric', subSchema: 'transaction_data',
    description: 'Positive for credits, negative for debits',
    unit: 'KES', range: [-200000, 200000],
    histogram: [
      { lo: -200000, hi: -10000, count: 4280 }, { lo: -10000, hi: 0,     count: 8120 },
      { lo: 0,       hi: 10000,  count: 9840 }, { lo: 10000,  hi: 50000, count: 5460 },
      { lo: 50000,   hi: 200000, count: 1960 },
    ], nullCount: 0 },

  { id: 'transaction_date', label: 'Transaction date', type: 'date', subSchema: 'transaction_data',
    description: 'Date of the transaction',
    range: ['2024-01-01', '2026-05-12'],
    histogram: [
      { period: '2024', count: 9820 }, { period: '2025', count: 12140 },
      { period: '2026', count: 7700 },
    ], nullCount: 0 },

  // ═══════════ asset_class_extension ═══════════
  { id: 'collateral_type', label: 'Collateral type', type: 'categorical-small', subSchema: 'asset_class_extension',
    description: 'Type of security pledged against the loan',
    values: [
      { value: 'Land title', count: 620, pct: 33.6 },
      { value: 'Chattel',    count: 480, pct: 26.0 },
      { value: 'Guarantor',  count: 410, pct: 22.2 },
      { value: 'Unsecured',  count: 337, pct: 18.2 },
    ], nullCount: 0 },

  { id: 'crop_type', label: 'Crop type (Agri)', type: 'categorical-small', subSchema: 'asset_class_extension',
    description: 'Primary crop — agri extension only',
    values: [
      { value: 'Maize',     count: 312 }, { value: 'Tea',        count: 184 },
      { value: 'Coffee',    count: 142 }, { value: 'Horticulture',count: 168 },
      { value: 'Dairy',     count: 96  }, { value: 'Sugarcane',  count: 78  },
    ], nullCount: 867 },

  { id: 'cooperative_member_flag', label: 'Cooperative member', type: 'boolean', subSchema: 'asset_class_extension',
    description: 'Borrower is a member of a recognised cooperative',
    values: [
      { value: 'Yes', count: 612,  pct: 33.1 },
      { value: 'No',  count: 1235, pct: 66.9 },
    ], nullCount: 0 },

  { id: 'group_loan_flag', label: 'Group loan (JLG)', type: 'boolean', subSchema: 'asset_class_extension',
    description: 'Joint-liability group loan',
    values: [
      { value: 'Yes', count: 184,  pct: 10.0 },
      { value: 'No',  count: 1663, pct: 90.0 },
    ], nullCount: 0 },

  // ═══════════ computed features ═══════════
  { id: 'ki_grade', label: 'ki grade', type: 'ordinal', subSchema: 'computed',
    description: 'ML risk grade (A best → F worst) — ki score PD model output, banded',
    values: [
      { value: 'A', count: 312, pct: 16.9 }, { value: 'B', count: 480, pct: 26.0 },
      { value: 'C', count: 498, pct: 27.0 }, { value: 'D', count: 320, pct: 17.3 },
      { value: 'E', count: 180, pct: 9.7  }, { value: 'F', count: 57,  pct: 3.1  },
    ], nullCount: 0 },

  { id: 'dpd_bucket', label: 'DPD bucket', type: 'ordinal', subSchema: 'computed',
    description: 'Locked DPD bucket from the ECL definition (M2-A8)',
    values: [
      { value: 'Current (0)', count: 1148, pct: 62.2 },
      { value: '1–30d',       count: 306,  pct: 16.6 },
      { value: '31–60d',      count: 190,  pct: 10.3 },
      { value: '61–90d',      count: 121,  pct: 6.5  },
      { value: '90+d',        count: 82,   pct: 4.4  },
    ], nullCount: 0, canonicalBins: true },

  { id: 'origination_year', label: 'Origination year', type: 'ordinal', subSchema: 'computed',
    description: 'Calendar year of disbursement',
    values: [
      { value: '2021', count: 320, pct: 17.3 }, { value: '2022', count: 410, pct: 22.2 },
      { value: '2023', count: 618, pct: 33.5 }, { value: '2024', count: 499, pct: 27.0 },
    ], nullCount: 0 },

  { id: 'ticket_size_band', label: 'Ticket size band', type: 'ordinal', subSchema: 'computed',
    description: 'Outstanding balance banded into 5 ranges',
    values: [
      { value: '< 100K',    count: 280, pct: 15.2 }, { value: '100K–500K', count: 690, pct: 37.4 },
      { value: '500K–1M',   count: 510, pct: 27.6 }, { value: '1M–2M',     count: 270, pct: 14.6 },
      { value: '> 2M',      count: 97,  pct: 5.3  },
    ], nullCount: 0 },

  { id: 'is_par30', label: 'Is PAR30', type: 'boolean', subSchema: 'computed',
    description: 'DPD ≥ 30 at the cut-off date',
    values: [
      { value: 'Yes', count: 263,  pct: 14.2 },
      { value: 'No',  count: 1584, pct: 85.8 },
    ], nullCount: 0 },

  { id: 'is_default', label: 'Is in default', type: 'boolean', subSchema: 'computed',
    description: 'Meets the locked default definition (DPD ≥ 90 OR special status)',
    values: [
      { value: 'Yes', count: 138,  pct: 7.5  },
      { value: 'No',  count: 1709, pct: 92.5 },
    ], nullCount: 0 },

  { id: 'ecl_rate', label: 'ECL rate (loan-level)', type: 'numeric', subSchema: 'computed',
    description: 'Expected Credit Loss as % of outstanding · PD × LGD × EAD',
    unit: '%', range: [0, 100],
    histogram: [
      { lo: 0,  hi: 1,   count: 821 }, { lo: 1,  hi: 4,   count: 562 },
      { lo: 4,  hi: 8,   count: 244 }, { lo: 8,  hi: 15,  count: 121 },
      { lo: 15, hi: 100, count: 99  },
    ], nullCount: 0 },

  { id: 'age_on_book_months', label: 'Age on book', type: 'numeric', subSchema: 'computed',
    description: 'Months elapsed since disbursement (cut-off minus disbursement_date)',
    unit: 'months', range: [0, 60],
    histogram: [
      { lo: 0,  hi: 6,  count: 264 }, { lo: 6,  hi: 12, count: 411 },
      { lo: 12, hi: 24, count: 612 }, { lo: 24, hi: 36, count: 386 },
      { lo: 36, hi: 60, count: 174 },
    ], nullCount: 0 },

  { id: 'remaining_tenure', label: 'Remaining tenure', type: 'numeric', subSchema: 'computed',
    description: 'Months remaining until maturity (loan_term_months − age_on_book)',
    unit: 'months', range: [0, 60],
    histogram: [
      { lo: 0,  hi: 6,  count: 198 }, { lo: 6,  hi: 12, count: 411 },
      { lo: 12, hi: 18, count: 542 }, { lo: 18, hi: 24, count: 386 },
      { lo: 24, hi: 36, count: 244 }, { lo: 36, hi: 60, count: 66  },
    ], nullCount: 0 },
];

window.FIELD_REGISTRY = FIELD_REGISTRY;

const getField = (id) => FIELD_REGISTRY.find(f => f.id === id);

const filterableFields = () =>
  FIELD_REGISTRY.filter(f => f.type !== 'identifier' && f.type !== 'free-text');

// ============================================================
// 2. DEFAULT BASE BINNING ENGINE
// ============================================================
// On dataset load, every field gets default bins:
//  • numeric → quantile bins (rounded to readable cutoffs)
//  • date    → monthly bins (with year/quarter/week alternatives precomputed)
//  • categorical-large → top 10 by population + "Other"
//  • categorical-small / ordinal → values as-is
//  • boolean → Yes/No(/Unknown)
//  • hierarchical → top level expanded
//  • null/missing → always a separate bucket, toggleable hide

const quantileCutpoints = (histogram, k = 5) => {
  // Convert histogram into cumulative weight, place k-1 cutpoints at equal-frequency boundaries
  const total = histogram.reduce((s, b) => s + b.count, 0);
  if (total === 0) return [];
  const targets = Array.from({ length: k - 1 }, (_, i) => total * ((i + 1) / k));
  const cuts = [];
  let cum = 0;
  let ti = 0;
  for (const b of histogram) {
    const before = cum;
    cum += b.count;
    while (ti < targets.length && cum >= targets[ti]) {
      // Linear interpolation within this histogram bucket
      const frac = (targets[ti] - before) / (b.count || 1);
      const cut = b.lo + frac * (b.hi - b.lo);
      cuts.push(roundReadable(cut));
      ti++;
    }
  }
  return cuts.filter((c, i, a) => i === 0 || c > a[i - 1]); // ensure strictly increasing
};

const roundReadable = (n) => {
  if (n === 0) return 0;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - 1);
  return Math.round(n / mag) * mag;
};

const formatBinEdge = (n, unit) => {
  if (unit === 'KES' || unit === 'INR' || unit === 'USD') {
    if (Math.abs(n) >= 1e6) return `${unit} ${(n / 1e6).toFixed(1)}M`;
    if (Math.abs(n) >= 1e3) return `${unit} ${(n / 1e3).toFixed(0)}K`;
    return `${unit} ${n}`;
  }
  if (unit === '%') return `${n}%`;
  if (unit === 'days') return `${n}d`;
  if (unit === 'months') return `${n}mo`;
  return String(n);
};

const computeDefaultBins = (field) => {
  if (field.type === 'numeric') {
    const cuts = quantileCutpoints(field.histogram, 5);
    const edges = [field.range[0], ...cuts, field.range[1]];
    const bins = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const lo = edges[i], hi = edges[i + 1];
      const count = field.histogram
        .filter(h => h.lo >= lo && h.hi <= hi)
        .reduce((s, h) => s + h.count, 0)
        || estimateCount(field.histogram, lo, hi);
      bins.push({
        id: `bin-${i}`,
        label: `${formatBinEdge(lo, field.unit)} – ${formatBinEdge(hi, field.unit)}`,
        lo, hi, count,
      });
    }
    return { method: 'quantile', k: 5, bins };
  }
  if (field.type === 'date') {
    return { method: 'period', period: 'year', bins: field.histogram.map(h => ({
      id: `bin-${h.period}`, label: h.period, period: h.period, count: h.count,
    }))};
  }
  if (field.type === 'categorical-large') {
    const sorted = [...field.values].sort((a, b) => b.count - a.count);
    const top = sorted.slice(0, 10);
    const tail = sorted.slice(10);
    const bins = top.map(v => ({ id: `bin-${v.value}`, label: v.value, values: [v.value], count: v.count }));
    if (tail.length > 0) {
      bins.push({
        id: 'bin-other',
        label: `Other (${tail.length})`,
        values: tail.map(v => v.value),
        count: tail.reduce((s, v) => s + v.count, 0),
        isOther: true,
      });
    }
    return { method: 'top-n', n: 10, bins };
  }
  if (field.type === 'categorical-small' || field.type === 'ordinal') {
    return { method: 'as-is', bins: field.values.map(v => ({
      id: `bin-${v.value}`, label: v.value, values: [v.value], count: v.count,
    }))};
  }
  if (field.type === 'boolean') {
    return { method: 'as-is', bins: field.values.map(v => ({
      id: `bin-${v.value}`, label: v.value, values: [v.value], count: v.count,
    }))};
  }
  if (field.type === 'hierarchical') {
    return { method: 'hierarchy-top', bins: field.tree.flatMap(node =>
      (node.children || [node]).map(c => ({
        id: `bin-${c.value}`, label: c.value, values: [c.value], count: c.count,
      })))};
  }
  return { method: 'none', bins: [] };
};

const estimateCount = (histogram, lo, hi) => {
  let total = 0;
  for (const h of histogram) {
    const overlap = Math.max(0, Math.min(h.hi, hi) - Math.max(h.lo, lo));
    const width = h.hi - h.lo || 1;
    total += h.count * (overlap / width);
  }
  return Math.round(total);
};

window.computeDefaultBins = computeDefaultBins;

// ============================================================
// 3. VIEW PERSISTENCE (per-user, per-deal, in localStorage)
// ============================================================
const STORAGE_KEY  = (dealId, userId) => `kc_views_${dealId}_${userId}`;
const GLOBAL_KEY   = (dealId, userId) => `kc_global_filters_${dealId}_${userId}`;
const COLLAPSE_KEY = (dealId, userId, pageId) => `kc_filter_collapsed_${dealId}_${userId}_${pageId}`;
const CURRENT_USER = 'karthik.velu';
const CURRENT_DEAL = (typeof DATA !== 'undefined' && DATA.deal && DATA.deal.id) ? DATA.deal.id : 'KF-2024-087';

const loadViews = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY(CURRENT_DEAL, CURRENT_USER));
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
};

const saveViews = (views) => {
  try { localStorage.setItem(STORAGE_KEY(CURRENT_DEAL, CURRENT_USER), JSON.stringify(views)); } catch {}
};

// ── Global filters: same set of filters applied across every page ──
const loadGlobal = () => {
  try {
    const raw = localStorage.getItem(GLOBAL_KEY(CURRENT_DEAL, CURRENT_USER));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
};

const saveGlobal = (filters) => {
  try { localStorage.setItem(GLOBAL_KEY(CURRENT_DEAL, CURRENT_USER), JSON.stringify(filters)); } catch {}
  window.dispatchEvent(new CustomEvent('kc-global-filters-changed'));
};

const useGlobalFilters = () => {
  const [g, setG] = useState(() => loadGlobal());
  useEffect(() => {
    const sync = () => setG(loadGlobal());
    window.addEventListener('kc-global-filters-changed', sync);
    window.addEventListener('storage', e => { if (e.key && e.key.startsWith('kc_global_filters_')) sync(); });
    return () => window.removeEventListener('kc-global-filters-changed', sync);
  }, []);
  return [g, (next) => { saveGlobal(next); setG(next); }];
};

// ============================================================
// 4. BIN CONFIGURATOR — per variable type
// ============================================================

const DistroBar = ({ pct, tone = 'default' }) => (
  <div className={`fb-distro-bar fb-distro-bar--${tone}`}>
    <div className="fb-distro-bar__fill" style={{ width: `${Math.min(100, pct)}%` }} />
  </div>
);

const CategoricalSmallConfig = ({ field, filter, onChange }) => {
  const selected = filter.values || field.values.map(v => v.value);
  const total = field.values.reduce((s, v) => s + v.count, 0);
  const toggle = (v) => {
    const next = selected.includes(v) ? selected.filter(x => x !== v) : [...selected, v];
    onChange({ ...filter, values: next });
  };
  const allOn = selected.length === field.values.length;
  return (
    <div className="fb-config">
      <div className="fb-config__actions">
        <button className="fb-mini-btn" onClick={() => onChange({ ...filter, values: field.values.map(v => v.value) })}>
          Select all
        </button>
        <button className="fb-mini-btn" onClick={() => onChange({ ...filter, values: [] })}>
          Clear
        </button>
      </div>
      <div className="fb-value-list">
        {field.values.map(v => (
          <label key={v.value} className={`fb-value-row ${selected.includes(v.value) ? 'is-selected' : ''}`}>
            <input type="checkbox" checked={selected.includes(v.value)} onChange={() => toggle(v.value)} />
            <span className="fb-value-row__label">{v.value}</span>
            <span className="fb-value-row__count">{v.count.toLocaleString()}</span>
            <span className="fb-value-row__pct">{v.pct}%</span>
            <DistroBar pct={(v.count / total) * 100} />
          </label>
        ))}
        {field.nullCount > 0 && (
          <label className={`fb-value-row fb-value-row--null ${(filter.includeNull ?? true) ? 'is-selected' : ''}`}>
            <input type="checkbox" checked={filter.includeNull ?? true} onChange={e => onChange({ ...filter, includeNull: e.target.checked })} />
            <span className="fb-value-row__label"><em>(Missing)</em></span>
            <span className="fb-value-row__count">{field.nullCount.toLocaleString()}</span>
          </label>
        )}
      </div>
    </div>
  );
};

const OrdinalConfig = ({ field, filter, onChange }) => {
  // Adjacency grouping: user can merge adjacent values into a group.
  // For prototype we expose the same checklist as small categorical but preserve order.
  return <CategoricalSmallConfig field={field} filter={filter} onChange={onChange} />;
};

const BooleanConfig = ({ field, filter, onChange }) => {
  const selected = filter.values || field.values.map(v => v.value);
  const toggle = (v) => {
    const next = selected.includes(v) ? selected.filter(x => x !== v) : [...selected, v];
    onChange({ ...filter, values: next });
  };
  return (
    <div className="fb-config">
      <div className="fb-bool-grid">
        {field.values.map(v => (
          <button key={v.value} type="button"
            className={`fb-bool-pill ${selected.includes(v.value) ? 'is-on' : ''}`}
            onClick={() => toggle(v.value)}>
            <span className="fb-bool-pill__label">{v.value}</span>
            <span className="fb-bool-pill__count">{v.count.toLocaleString()} · {v.pct}%</span>
          </button>
        ))}
      </div>
    </div>
  );
};

const CategoricalLargeConfig = ({ field, filter, onChange }) => {
  const groups = filter.groups || computeDefaultBins(field).bins.map(b => ({ name: b.label, values: b.values, count: b.count }));
  const ungrouped = useMemo(() => {
    const grouped = new Set(groups.flatMap(g => g.values));
    return field.values.filter(v => !grouped.has(v.value));
  }, [groups, field.values]);
  const total = field.values.reduce((s, v) => s + v.count, 0);

  const recomputeGroupCount = (g) => ({
    ...g,
    count: g.values.reduce((s, val) => {
      const fv = field.values.find(v => v.value === val);
      return s + (fv ? fv.count : 0);
    }, 0),
  });

  const suggestGroups = () => {
    // Equal-frequency: split sorted-by-count values into 5 groups so each group ≈ total/5
    const sorted = [...field.values].sort((a, b) => b.count - a.count);
    const target = total / 5;
    const newGroups = [];
    let bucket = [];
    let cum = 0;
    for (const v of sorted) {
      bucket.push(v.value);
      cum += v.count;
      if (cum >= target && newGroups.length < 4) {
        newGroups.push({ name: `Group ${newGroups.length + 1}`, values: bucket, count: cum });
        bucket = []; cum = 0;
      }
    }
    if (bucket.length) newGroups.push({ name: `Group ${newGroups.length + 1}`, values: bucket, count: cum });
    onChange({ ...filter, groups: newGroups });
  };

  const addToGroup = (gi, value) => {
    const next = groups.map((g, i) => i === gi ? recomputeGroupCount({ ...g, values: [...g.values, value] }) : {
      ...g, values: g.values.filter(v => v !== value),
    }).map(recomputeGroupCount);
    onChange({ ...filter, groups: next });
  };

  const renameGroup = (gi, name) =>
    onChange({ ...filter, groups: groups.map((g, i) => i === gi ? { ...g, name } : g) });

  const removeGroup = (gi) =>
    onChange({ ...filter, groups: groups.filter((_, i) => i !== gi) });

  const addEmptyGroup = () =>
    onChange({ ...filter, groups: [...groups, { name: `Group ${groups.length + 1}`, values: [], count: 0 }] });

  return (
    <div className="fb-config">
      <div className="fb-config__actions">
        <button className="fb-mini-btn" onClick={suggestGroups}>
          <Icon name="sparkles" size={10} /> Suggest groups (quantile)
        </button>
        <button className="fb-mini-btn" onClick={addEmptyGroup}>+ Empty group</button>
      </div>
      <div className="fb-large-grid">
        <div className="fb-large-col">
          <div className="fb-large-col__title">Ungrouped values ({ungrouped.length})</div>
          <div className="fb-value-list">
            {ungrouped.map(v => (
              <div key={v.value} className="fb-value-row">
                <span className="fb-value-row__label">{v.value}</span>
                <span className="fb-value-row__count">{v.count.toLocaleString()}</span>
                <DistroBar pct={(v.count / total) * 100} />
                <select className="fb-mini-select" value="" onChange={e => {
                  const gi = parseInt(e.target.value, 10);
                  if (!Number.isNaN(gi)) addToGroup(gi, v.value);
                }}>
                  <option value="">→ group…</option>
                  {groups.map((g, i) => <option key={i} value={i}>{g.name}</option>)}
                </select>
              </div>
            ))}
            {ungrouped.length === 0 && <div className="fb-empty-note">All values grouped.</div>}
          </div>
        </div>
        <div className="fb-large-col">
          <div className="fb-large-col__title">Groups ({groups.length})</div>
          {groups.map((g, gi) => (
            <div key={gi} className="fb-group-card">
              <div className="fb-group-card__head">
                <input className="fb-group-card__name" value={g.name} onChange={e => renameGroup(gi, e.target.value)} />
                <span className="fb-group-card__count">{g.count.toLocaleString()} · {((g.count / total) * 100).toFixed(1)}%</span>
                <button className="fb-mini-btn fb-mini-btn--danger" onClick={() => removeGroup(gi)}><Icon name="x" size={10} /></button>
              </div>
              <div className="fb-group-card__values">
                {g.values.length === 0 && <span className="fb-empty-note">empty</span>}
                {g.values.map(val => (
                  <span key={val} className="fb-chip-mini" onClick={() => addToGroup(-1, val)} title="Remove from group">
                    {val} ×
                  </span>
                ))}
              </div>
              <DistroBar pct={(g.count / total) * 100} tone="accent" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const NumericConfig = ({ field, filter, onChange }) => {
  const def = useMemo(() => computeDefaultBins(field), [field.id]);
  const bins = filter.bins || def.bins;
  const total = bins.reduce((s, b) => s + b.count, 0);
  const maxCount = Math.max(...bins.map(b => b.count));
  const selectedIds = filter.selectedBins || bins.map(b => b.id);

  const toggleBin = (id) => {
    const next = selectedIds.includes(id) ? selectedIds.filter(x => x !== id) : [...selectedIds, id];
    onChange({ ...filter, bins, selectedBins: next });
  };

  const applyPreset = (preset) => {
    let newBins = def.bins;
    if (preset === 'equal-width') {
      const [lo, hi] = field.range;
      const k = 5;
      const w = (hi - lo) / k;
      newBins = Array.from({ length: k }, (_, i) => {
        const bLo = roundReadable(lo + i * w);
        const bHi = roundReadable(lo + (i + 1) * w);
        return {
          id: `bin-${i}`,
          label: `${formatBinEdge(bLo, field.unit)} – ${formatBinEdge(bHi, field.unit)}`,
          lo: bLo, hi: bHi,
          count: estimateCount(field.histogram, bLo, bHi),
        };
      });
    } else if (preset === 'quantile') {
      newBins = computeDefaultBins(field).bins;
    }
    onChange({ ...filter, bins: newBins, selectedBins: newBins.map(b => b.id) });
  };

  const editCutpoint = (idx, newVal) => {
    const v = roundReadable(parseFloat(newVal) || 0);
    const next = [...bins];
    if (idx > 0) next[idx - 1] = { ...next[idx - 1], hi: v, label: `${formatBinEdge(next[idx - 1].lo, field.unit)} – ${formatBinEdge(v, field.unit)}` };
    next[idx] = { ...next[idx], lo: v, label: `${formatBinEdge(v, field.unit)} – ${formatBinEdge(next[idx].hi, field.unit)}` };
    next[idx - 1].count = estimateCount(field.histogram, next[idx - 1].lo, next[idx - 1].hi);
    next[idx].count = estimateCount(field.histogram, next[idx].lo, next[idx].hi);
    onChange({ ...filter, bins: next, selectedBins: filter.selectedBins || next.map(b => b.id) });
  };

  return (
    <div className="fb-config">
      <div className="fb-config__actions">
        <span className="fb-config__label">Preset:</span>
        <button className="fb-mini-btn" onClick={() => applyPreset('quantile')}>Quantile (recommended)</button>
        <button className="fb-mini-btn" onClick={() => applyPreset('equal-width')}>Equal-width</button>
      </div>
      <div className="fb-num-bins">
        {bins.map((b, i) => (
          <div key={b.id} className={`fb-num-bin ${selectedIds.includes(b.id) ? 'is-on' : ''}`}>
            <label className="fb-num-bin__check">
              <input type="checkbox" checked={selectedIds.includes(b.id)} onChange={() => toggleBin(b.id)} />
              <span className="fb-num-bin__label">{b.label}</span>
            </label>
            <div className="fb-num-bin__bar">
              <div className="fb-num-bin__bar-fill" style={{ width: `${(b.count / maxCount) * 100}%` }} />
            </div>
            <div className="fb-num-bin__count">{b.count.toLocaleString()} · {total ? ((b.count / total) * 100).toFixed(1) : 0}%</div>
            {i > 0 && (
              <input type="number" className="fb-num-bin__cut" defaultValue={b.lo}
                onBlur={e => editCutpoint(i, e.target.value)} title="Edit cutpoint" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

const DateConfig = ({ field, filter, onChange }) => {
  const period = filter.period || 'year';
  // Synthetic histograms for the alternative periods (prototype: derived from year buckets)
  const periodOptions = [
    { id: 'year',    label: 'Year' },
    { id: 'quarter', label: 'Quarter' },
    { id: 'month',   label: 'Month' },
    { id: 'week',    label: 'Week' },
  ];
  const synth = (p) => {
    const base = field.histogram;
    if (p === 'year') return base;
    if (p === 'quarter') return base.flatMap(b => [1,2,3,4].map(q => ({ period: `${b.period} Q${q}`, count: Math.round(b.count/4) })));
    if (p === 'month') return base.flatMap(b => Array.from({length:12}, (_,i) => ({ period: `${b.period}-${String(i+1).padStart(2,'0')}`, count: Math.round(b.count/12) })));
    if (p === 'week') return base.flatMap(b => Array.from({length:52}, (_,i) => ({ period: `${b.period} W${i+1}`, count: Math.round(b.count/52) })));
    return base;
  };
  const bins = synth(period);
  const total = bins.reduce((s, b) => s + b.count, 0);
  const maxCount = Math.max(...bins.map(b => b.count));
  const selected = filter.periods || bins.map(b => b.period);
  const toggle = (p) => {
    const next = selected.includes(p) ? selected.filter(x => x !== p) : [...selected, p];
    onChange({ ...filter, period, periods: next });
  };
  return (
    <div className="fb-config">
      <div className="fb-config__actions">
        <span className="fb-config__label">Period:</span>
        {periodOptions.map(p => (
          <button key={p.id}
            className={`fb-mini-btn ${period === p.id ? 'is-on' : ''}`}
            onClick={() => onChange({ ...filter, period: p.id, periods: synth(p.id).map(x => x.period) })}>
            {p.label}
          </button>
        ))}
        <span className="fb-config__label" style={{ marginLeft: 12 }}>Quick:</span>
        <button className="fb-mini-btn" onClick={() => onChange({ ...filter, period, periods: bins.slice(-1).map(b => b.period) })}>Latest only</button>
        <button className="fb-mini-btn" onClick={() => onChange({ ...filter, period, periods: bins.slice(-3).map(b => b.period) })}>Last 3</button>
      </div>
      <div className="fb-date-bins">
        {bins.map(b => (
          <label key={b.period} className={`fb-date-bin ${selected.includes(b.period) ? 'is-on' : ''}`}>
            <input type="checkbox" checked={selected.includes(b.period)} onChange={() => toggle(b.period)} />
            <span className="fb-date-bin__label">{b.period}</span>
            <div className="fb-date-bin__bar"><div className="fb-date-bin__bar-fill" style={{ width: `${(b.count / maxCount) * 100}%` }} /></div>
            <span className="fb-date-bin__count">{b.count.toLocaleString()}</span>
          </label>
        ))}
      </div>
      <div className="fb-config__hint">Total in selection: {total.toLocaleString()}</div>
    </div>
  );
};

const HierarchicalConfig = ({ field, filter, onChange }) => {
  const selected = new Set(filter.selectedNodes || []);
  const toggle = (val) => {
    const next = new Set(selected);
    if (next.has(val)) next.delete(val); else next.add(val);
    onChange({ ...filter, selectedNodes: [...next] });
  };
  const renderNode = (n, depth = 0) => (
    <div key={n.value} style={{ marginLeft: depth * 14 }}>
      <label className={`fb-tree-node ${selected.has(n.value) ? 'is-on' : ''}`}>
        <input type="checkbox" checked={selected.has(n.value)} onChange={() => toggle(n.value)} />
        <span className="fb-tree-node__label">{n.value}</span>
        <span className="fb-tree-node__count">{n.count.toLocaleString()}</span>
      </label>
      {n.children && n.children.map(c => renderNode(c, depth + 1))}
    </div>
  );
  return <div className="fb-config">{field.tree.map(n => renderNode(n))}</div>;
};

const BinConfigurator = ({ field, filter, onChange }) => {
  switch (field.type) {
    case 'boolean':            return <BooleanConfig          field={field} filter={filter} onChange={onChange} />;
    case 'categorical-small':  return <CategoricalSmallConfig field={field} filter={filter} onChange={onChange} />;
    case 'categorical-large':  return <CategoricalLargeConfig field={field} filter={filter} onChange={onChange} />;
    case 'ordinal':            return <OrdinalConfig          field={field} filter={filter} onChange={onChange} />;
    case 'numeric':            return <NumericConfig          field={field} filter={filter} onChange={onChange} />;
    case 'date':               return <DateConfig             field={field} filter={filter} onChange={onChange} />;
    case 'hierarchical':       return <HierarchicalConfig     field={field} filter={filter} onChange={onChange} />;
    default:                   return <div className="fb-empty-note">No configurator for this field type.</div>;
  }
};

// ============================================================
// 5. FILTER BAR — chip-based, with field picker + view library
// ============================================================

const FilterChipSummary = (filter) => {
  const f = getField(filter.fieldId);
  if (!f) return '';
  switch (f.type) {
    case 'boolean':
    case 'categorical-small':
    case 'ordinal': {
      const vals = filter.values || [];
      if (vals.length === 0) return 'none';
      if (vals.length === f.values.length) return 'all';
      if (vals.length <= 2) return vals.join(', ');
      return `${vals.length} of ${f.values.length}`;
    }
    case 'categorical-large': {
      const groups = filter.groups || [];
      return groups.length ? `${groups.length} group${groups.length > 1 ? 's' : ''}` : 'all';
    }
    case 'numeric': {
      const sel = filter.selectedBins;
      const bins = filter.bins || [];
      if (!sel || sel.length === bins.length) return 'all bins';
      return `${sel.length} of ${bins.length} bins`;
    }
    case 'date': {
      const sel = filter.periods || [];
      return `${sel.length} ${filter.period || 'year'}${sel.length === 1 ? '' : 's'}`;
    }
    case 'hierarchical': {
      const sel = filter.selectedNodes || [];
      return sel.length ? `${sel.length} node${sel.length > 1 ? 's' : ''}` : 'all';
    }
    default: return '';
  }
};

const FieldPicker = ({ onPick, onClose, excludeIds = [] }) => {
  const [query, setQuery] = useState('');
  const match = (f) => !query
    || f.label.toLowerCase().includes(query.toLowerCase())
    || f.id.toLowerCase().includes(query.toLowerCase())
    || (f.description || '').toLowerCase().includes(query.toLowerCase());
  const available = filterableFields().filter(f => !excludeIds.includes(f.id) && match(f));

  return (
    <div className="fb-picker" onClick={e => e.stopPropagation()}>
      <div className="fb-picker__head">
        <input autoFocus className="fb-picker__search" placeholder="Search fields…" value={query} onChange={e => setQuery(e.target.value)} />
        <button className="fb-picker__close" onClick={onClose}><Icon name="x" size={12} /></button>
      </div>
      <div className="fb-picker__body">
        {SUB_SCHEMAS.map(sub => {
          const fields = available.filter(f => f.subSchema === sub.id);
          if (fields.length === 0) return null;
          return (
            <div key={sub.id} className="fb-picker__group">
              <div className="fb-picker__group-title">{sub.label}</div>
              {fields.map(f => (
                <button key={f.id} className="fb-picker__row" onClick={() => onPick(f)}>
                  <span className="fb-picker__row-label">{f.label}</span>
                  <span className={`fb-type-pill fb-type-pill--${f.type}`}>{f.type}</span>
                  <span className="fb-picker__row-desc">{f.description}</span>
                </button>
              ))}
            </div>
          );
        })}
        {available.length === 0 && <div className="fb-empty-note">No matching fields</div>}
      </div>
    </div>
  );
};

const FilterChip = ({ filter, onEdit, onRemove }) => {
  const f = getField(filter.fieldId);
  if (!f) return null;
  const isGlobal = filter.scope === 'global';
  return (
    <div className={`fb-chip ${isGlobal ? 'fb-chip--global' : ''}`} onClick={onEdit}
         title={isGlobal ? 'Applied to all pages' : 'Applied to this page only'}>
      {isGlobal && <span className="fb-chip__pin" aria-label="global"><Icon name="pin" size={9} /></span>}
      <span className="fb-chip__label">{f.label}</span>
      <span className="fb-chip__value">{FilterChipSummary(filter)}</span>
      <button className="fb-chip__remove" onClick={e => { e.stopPropagation(); onRemove(); }} title="Remove filter">
        <Icon name="x" size={10} />
      </button>
    </div>
  );
};

const BinEditorPanel = ({ filter, onChange, onClose, onRemove, onScopeChange }) => {
  const f = getField(filter.fieldId);
  if (!f) return null;
  const scope = filter.scope || 'page';
  return (
    <div className="fb-editor" onClick={e => e.stopPropagation()}>
      <div className="fb-editor__head">
        <div>
          <div className="fb-editor__title">
            <span className="fb-editor__field-label">{f.label}</span>
            <span className={`fb-type-pill fb-type-pill--${f.type}`}>{f.type}</span>
          </div>
          <div className="fb-editor__desc">{f.description}</div>
        </div>
        <button className="fb-editor__close" onClick={onClose}><Icon name="x" size={13} /></button>
      </div>
      <div className="fb-editor__body">
        <BinConfigurator field={f} filter={filter} onChange={onChange} />
      </div>
      <div className="fb-editor__foot">
        <div className="fb-scope-toggle">
          <span className="fb-scope-toggle__label">Apply to:</span>
          <button type="button"
            className={`fb-scope-toggle__opt ${scope === 'page' ? 'is-on' : ''}`}
            onClick={() => onScopeChange('page')}>
            This page only
          </button>
          <button type="button"
            className={`fb-scope-toggle__opt ${scope === 'global' ? 'is-on' : ''}`}
            onClick={() => onScopeChange('global')}>
            <Icon name="pin" size={10} /> All pages
          </button>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="fb-mini-btn fb-mini-btn--danger" onClick={onRemove}>
            <Icon name="trash" size={11} /> Remove filter
          </button>
          <Button variant="primary" size="sm" onClick={onClose}>Done</Button>
        </div>
      </div>
    </div>
  );
};

// Inline dropdown selector for views — sits in the bar header.
const ViewDropdown = ({ activeViewName, filters, onLoad, onClose }) => {
  const [views, setViews] = useState(() => loadViews());
  const [name, setName] = useState('');
  const saveCurrent = () => {
    if (!name.trim()) return;
    const next = [...views, { id: Date.now(), name: name.trim(), filters, savedAt: new Date().toISOString() }];
    setViews(next); saveViews(next); setName('');
  };
  const remove = (id) => {
    const next = views.filter(v => v.id !== id);
    setViews(next); saveViews(next);
  };
  return (
    <div className="fb-viewdrop" onClick={e => e.stopPropagation()}>
      <div className="fb-viewdrop__list">
        <button className={`fb-viewdrop__item ${activeViewName === 'Default' ? 'is-active' : ''}`}
          onClick={() => { onLoad(null); onClose(); }}>
          <Icon name="refresh" size={11} /> Default starter filters
        </button>
        {views.length > 0 && <div className="fb-viewdrop__sep">SAVED</div>}
        {views.map(v => (
          <div key={v.id} className={`fb-viewdrop__row ${activeViewName === v.name ? 'is-active' : ''}`}>
            <button className="fb-viewdrop__item" onClick={() => { onLoad(v); onClose(); }}>
              <Icon name="bookmark" size={11} /> {v.name}
              <span className="fb-viewdrop__count">{v.filters.length}</span>
            </button>
            <button className="fb-viewdrop__del" onClick={() => remove(v.id)} title="Delete view">
              <Icon name="trash" size={10} />
            </button>
          </div>
        ))}
      </div>
      <div className="fb-viewdrop__save">
        <input className="fb-viewdrop__name" placeholder="Save current as new view…" value={name} onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') saveCurrent(); }} />
        <button className="fb-mini-btn fb-mini-btn--primary" disabled={!name.trim()} onClick={saveCurrent}>
          Save
        </button>
      </div>
    </div>
  );
};

// Default starter filters loaded on every page (covering the core analytics
// dimensions across all six sub-schemas). Each starts as "all values selected"
// — the user can edit cuts, remove what's not needed, or add more.
const DEFAULT_STARTER_FIELDS = [
  'product_type',
  'geography',
  'acquisition_channel',
  'disbursement_date',
  'disbursed_amount',
  'days_past_due',
  'ki_grade',
  'dpd_bucket',
];

const makeStarterFilters = () =>
  DEFAULT_STARTER_FIELDS
    .filter(id => getField(id))
    .map((id, i) => ({ id: `flt-default-${i}-${id}`, fieldId: id }));

// Public component used by every page.
// pageId scopes initial filters; user-controlled state is shared via context-like pattern
// (per-page useState is sufficient for the prototype).
const FilterBar = ({ pageId = 'default', initialFilters = null, compact = false }) => {
  // Per-page filters (scope: 'page')
  const [pageFilters, setPageFilters] = useState(
    () => (initialFilters && initialFilters.length > 0) ? initialFilters : makeStarterFilters()
  );
  // Cross-page filters (scope: 'global') — stored in localStorage, synced everywhere
  const [globalFilters, setGlobalFiltersState] = useGlobalFilters();
  const globalArr = globalFilters || [];

  const [editingId, setEditingId] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [viewDropOpen, setViewDropOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY(CURRENT_DEAL, CURRENT_USER, pageId)) === '1'; }
    catch { return false; }
  });
  const [activeViewName, setActiveViewName] = useState('Default');
  const containerRef = useRef(null);

  const setCollapsedPersisted = (v) => {
    setCollapsed(v);
    try { localStorage.setItem(COLLAPSE_KEY(CURRENT_DEAL, CURRENT_USER, pageId), v ? '1' : '0'); } catch {}
  };

  // ── Merged view: global pinned filters first, then page filters ──
  // De-dup by fieldId — if a field is global, it overrides any page-local one.
  const filters = useMemo(() => {
    const globalFieldIds = new Set(globalArr.map(f => f.fieldId));
    const pageOnly = pageFilters.filter(f => !globalFieldIds.has(f.fieldId));
    return [
      ...globalArr.map(f => ({ ...f, scope: 'global' })),
      ...pageOnly.map(f => ({ ...f, scope: 'page' })),
    ];
  }, [pageFilters, globalArr]);

  const addFilter = (field) => {
    const id = `flt-${Date.now()}`;
    const filter = { id, fieldId: field.id, scope: 'page' };
    setPageFilters(f => [...f, filter]);
    setEditingId(id);
    setPickerOpen(false);
    setActiveViewName('Custom');
  };

  const updateFilter = (id, patch) => {
    setActiveViewName(v => v === 'Default' ? 'Custom' : v);
    // Find which list the filter lives in
    const inGlobal = globalArr.some(f => f.id === id);
    if (inGlobal) {
      setGlobalFiltersState(globalArr.map(f => f.id === id ? { ...f, ...patch } : f));
    } else {
      setPageFilters(fs => fs.map(f => f.id === id ? { ...f, ...patch } : f));
    }
  };

  const setFilterScope = (id, scope) => {
    setActiveViewName(v => v === 'Default' ? 'Custom' : v);
    const inGlobal = globalArr.some(f => f.id === id);
    const inPage   = pageFilters.some(f => f.id === id);
    if (scope === 'global' && inPage) {
      const moved = pageFilters.find(f => f.id === id);
      setPageFilters(fs => fs.filter(f => f.id !== id));
      setGlobalFiltersState([...(globalArr.filter(f => f.fieldId !== moved.fieldId)), { ...moved, scope: 'global' }]);
    } else if (scope === 'page' && inGlobal) {
      const moved = globalArr.find(f => f.id === id);
      setGlobalFiltersState(globalArr.filter(f => f.id !== id));
      setPageFilters(fs => [...fs.filter(f => f.fieldId !== moved.fieldId), { ...moved, scope: 'page' }]);
    }
  };

  const removeFilter = (id) => {
    setActiveViewName(v => v === 'Default' ? 'Custom' : v);
    const inGlobal = globalArr.some(f => f.id === id);
    if (inGlobal) setGlobalFiltersState(globalArr.filter(f => f.id !== id));
    else setPageFilters(fs => fs.filter(f => f.id !== id));
    if (editingId === id) setEditingId(null);
  };

  const loadView = (view) => {
    if (!view) {
      setPageFilters(makeStarterFilters());
      setActiveViewName('Default');
    } else {
      setPageFilters(view.filters.map((x, i) => ({ ...x, id: `flt-${Date.now()}-${i}`, scope: 'page' })));
      setActiveViewName(view.name);
    }
  };

  const editing = filters.find(f => f.id === editingId);

  // Close popovers on outside click
  useEffect(() => {
    if (!editingId && !pickerOpen && !viewDropOpen) return;
    const onDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setEditingId(null); setPickerOpen(false); setViewDropOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [editingId, pickerOpen, viewDropOpen]);

  const globalCount = globalArr.length;

  if (collapsed) {
    return (
      <div className={`fb-bar fb-bar--collapsed ${compact ? 'fb-bar--compact' : ''}`} ref={containerRef}>
        <button className="fb-bar__expand" onClick={() => setCollapsedPersisted(false)} title="Show filters">
          <Icon name="chevron-down" size={12} />
          <span className="fb-bar__label"><Icon name="filter" size={12} /> Filters</span>
          <span className="fb-bar__collapsed-summary">
            {filters.length} active
            {globalCount > 0 && <span className="fb-bar__collapsed-pin"> · <Icon name="pin" size={9} /> {globalCount} global</span>}
            {activeViewName !== 'Custom' && <span className="fb-bar__collapsed-view"> · {activeViewName}</span>}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className={`fb-bar ${compact ? 'fb-bar--compact' : ''}`} ref={containerRef}>
      <div className="fb-bar__main">
        <button className="fb-bar__collapse-btn" onClick={() => setCollapsedPersisted(true)} title="Hide filters">
          <Icon name="chevron-up" size={11} />
        </button>
        <div className="fb-bar__label">
          <Icon name="filter" size={12} /> Filters
        </div>
        <button className="fb-bar__view-select" onClick={() => { setViewDropOpen(o => !o); setEditingId(null); setPickerOpen(false); }}>
          <Icon name="bookmark" size={11} />
          <span>{activeViewName}</span>
          <Icon name="chevron-down" size={10} />
        </button>
        <div className="fb-bar__chips">
          {filters.length === 0 && (
            <span className="fb-bar__placeholder">No filters — showing all loans</span>
          )}
          {filters.map(f => (
            <FilterChip
              key={f.id}
              filter={f}
              onEdit={() => { setEditingId(f.id); setPickerOpen(false); setViewDropOpen(false); }}
              onRemove={() => removeFilter(f.id)}
            />
          ))}
          <button
            className="fb-bar__add"
            onClick={() => { setPickerOpen(o => !o); setEditingId(null); setViewDropOpen(false); }}
          >
            <Icon name="plus" size={11} /> Add filter
          </button>
        </div>
        <div className="fb-bar__right">
          {filters.length > 0 && (
            <button className="fb-bar__clear" onClick={() => {
              setPageFilters([]);
              setGlobalFiltersState([]);
              setEditingId(null);
              setActiveViewName('Custom');
            }}>
              Clear all
            </button>
          )}
        </div>
      </div>

      {pickerOpen && (
        <FieldPicker
          excludeIds={filters.map(f => f.fieldId)}
          onPick={addFilter}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {editing && (
        <BinEditorPanel
          filter={editing}
          onChange={(patch) => updateFilter(editing.id, patch)}
          onScopeChange={(s) => setFilterScope(editing.id, s)}
          onClose={() => setEditingId(null)}
          onRemove={() => removeFilter(editing.id)}
        />
      )}
      {viewDropOpen && (
        <ViewDropdown
          activeViewName={activeViewName}
          filters={pageFilters}
          onLoad={loadView}
          onClose={() => setViewDropOpen(false)}
        />
      )}
    </div>
  );
};

window.FilterBar = FilterBar;
window.BinConfigurator = BinConfigurator;
window.getField = getField;
window.filterableFields = filterableFields;
