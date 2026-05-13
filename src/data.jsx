/* global React */
// ============ Sample data for KF-2024-087 ============
const DATA = {
  deal: {
    id: 'KF-2024-087',
    name: 'Kwanza Finance · Agri+MSME Pool',
    originator: 'Kwanza Finance Ltd',
    country: 'Kenya',
    version: 3,
    status: 'Draft',
    savedAt: '2026-04-14 · 09:42',
    savedBy: 'karthik.velu',
    currency: 'KES',
    pool: { loans: 1847, grossBook: '2.42B', currency: 'KES' },
    // Lifecycle IDs — only the tape is generated upstream; pool and deal IDs
    // come into existence when their respective stages are finalised.
    tapeId: 'TAPE-2024-Q3-091',
    poolId: null,    // generated when pool construction is locked
    dealId: null,    // generated when structuring is locked
  },

  // Display-only currencies — toggling does NOT do FX conversion; it just changes
  // the prefix on rendered monetary values throughout Part C (Structuring).
  supportedCurrencies: ['KES', 'UGX', 'INR', 'USD'],

  parts: [
    { id: 'A', idx: 'M2.A', label: 'Analytics',           progress: '4/6', status: 'active',  unlocked: true },
    { id: 'B', idx: 'M2.B', label: 'Pool Construction',   progress: '0/1', status: 'pending', unlocked: true },
    { id: 'C', idx: 'M2.C', label: 'Structuring',         progress: '0/5', status: 'pending', unlocked: true },
  ],

  steps: [
    { group: 'DPD methodology', items: [
      { id: 'dpd-config',   label: 'DPD Configuration',  story: 'M2-A1', state: 'done',    meta: 'None × Earliest Overdue' },
      { id: 'dpd-delta',    label: 'DPD Delta Report',   story: 'M2-A2', state: 'done',    meta: 'Signed off' },
    ]},
    { group: 'Portfolio analytics', items: [
      { id: 'book-seg',      label: 'Book Segmentation',       story: 'M2-A3p', state: 'current', meta: '8,240 matured · 12,180 active' },
      { id: 'risk-profile',  label: 'Portfolio Risk Profile',  story: 'M2-A3r', state: 'current', meta: 'Dimension & cohort risk ranking' },
      { id: 'tm',            label: 'Transition Matrix',       story: 'M2-A4',  state: 'current', meta: 'Draft — recompute pending' },
      { id: 'vintage',      label: 'Vintage Curves',     story: 'M2-A5', state: 'current', meta: 'Draft' },
      { id: 'lgd-config',   label: 'LGD Configuration',  story: 'M2-A7', state: 'current', meta: 'Draft' },
    ]},
    { group: 'ECL computation', items: [
      { id: 'ecl',          label: 'ECL Computation',    story: 'M2-A8', state: 'current', meta: 'Draft' },
    ]},
  ],

  // Loan tape status values — full list observed on ingest (reference / diagnostics).
  tapeStatuses: [
    { code: 'ACTIVE',       label: 'Active',                 count: 12180, defaultByDefault: false, desc: 'Currently performing or DPD > 0' },
    { code: 'MATURED',      label: 'Matured — clean',        count: 6840,  defaultByDefault: false, desc: 'Fully repaid on schedule' },
    { code: 'EARLY_CLOSE',  label: 'Early closure',          count: 1120,  defaultByDefault: false, desc: 'Fully repaid before scheduled end' },
    { code: 'WRITTEN_OFF',  label: 'Written-off',            count: 280,   defaultByDefault: true,  desc: 'Credit event — booked as loss' },
    { code: 'REPOSSESSED',  label: 'Repossessed',            count: 46,    defaultByDefault: true,  desc: 'Asset taken back; recovery pending' },
    { code: 'LEGAL',        label: 'Legal / Litigation',     count: 31,    defaultByDefault: true,  desc: 'Under legal recovery action' },
    { code: 'FRAUD',        label: 'Suspected fraud',        count: 8,     defaultByDefault: true,  desc: 'Flagged by fraud ops' },
    { code: 'RESTRUCTURED', label: 'Restructured',           count: 94,    defaultByDefault: false, desc: 'Tenure / schedule modified' },
    { code: 'DECEASED',     label: 'Borrower deceased',      count: 11,    defaultByDefault: false, desc: 'Requires insurance workflow' },
  ],

  // Rationalised set for “Statuses mapped to Default” (Transition Matrix config only).
  specialDefaultStatuses: [
    { code: 'REPOSSESSED',  label: 'Repossessed',      count: 46,  recommended: true,  desc: 'Asset taken back; recovery pending' },
    { code: 'RESTRUCTURED', label: 'Restructured',     count: 94,  recommended: false, desc: 'Tenure / schedule modified' },
    { code: 'WRITTEN_OFF',  label: 'Written-off',      count: 280, recommended: true,  desc: 'Credit event — booked as loss' },
    { code: 'DECEASED',     label: 'Borrower deceased', count: 11, recommended: false, desc: 'Customer deceased — insurance / settlement workflow' },
  ],

  dpdDelta: {
    computedAt: '2026-04-14 · 09:42',
    config: { alloc: 'None (raw)', anchor: 'Earliest Overdue', deminimis: 'Off', grace: '0 days' },
    against: 'Originator-reported DPD',
    pool: '1,847 loans · KES 2.42B',
    poolLoanCount: 1847,
    fallback: 35,
    aligned: { count: 959, pct: 51.9 },
    conservative: { count: 572, pct: 31.0 },
    lenient: { count: 126, pct: 6.8 },
    meanAbs: 18,
    materialityFlag: true,
    // Same DPD bucket as originator, but day-count still diverges (e.g. 1 vs 25 DPD within 1–30d bucket)
    withinBucket: {
      count: 190,
      pctOfPool: 10.3,
      meanAbsDayDelta: 22,
    },
    buckets: [
      { shift: '+2 buckets', count: 266, pct: 14.4, tone: 'bad' },
      { shift: '+1 bucket',  count: 306, pct: 16.6, tone: 'warn' },
      { shift: 'No change',  count: 1148, pct: 62.2, tone: 'good' },
      { shift: '−1 bucket',  count: 100, pct: 5.4, tone: 'info' },
      { shift: '−2 buckets', count: 27, pct: 1.5, tone: 'info' },
    ],
    // migration matrix [orig][ki] = {count, pct} — row counts partition pool (poolLoanCount)
    matrix: {
      labels: ['Current', '1–30d', '31–60d', '61–90d', '90+ d'],
      sub:    ['DPD = 0', '', '', '', ''],
      rows: [
        [ {c:524,p:28.4,k:'diag'}, {c:197,p:10.7,k:'worse',hot:true}, {c:46,p:2.5,k:'worse'}, {c:13,p:0.7,k:'worse'}, {c:3,p:0.2,k:'worse'} ],
        [ {c:43,p:2.3,k:'better'}, {c:346,p:18.7,k:'diag'}, {c:103,p:5.6,k:'worse',hot:true}, {c:23,p:1.2,k:'worse'}, {c:7,p:0.4,k:'worse'} ],
        [ {c:13,p:0.7,k:'better'}, {c:33,p:1.8,k:'better'}, {c:155,p:8.4,k:'diag'}, {c:46,p:2.5,k:'worse'}, {c:19,p:1.0,k:'worse'} ],
        [ {c:5,p:0.3,k:'better'}, {c:15,p:0.8,k:'better'}, {c:23,p:1.2,k:'better'}, {c:96,p:5.2,k:'diag'}, {c:30,p:1.6,k:'worse'} ],
        [ {c:3,p:0.2,k:'better'}, {c:8,p:0.4,k:'better'}, {c:12,p:0.7,k:'better'}, {c:20,p:1.1,k:'better'}, {c:64,p:3.5,k:'diag'} ],
      ],
    },
    patterns: [
      { title: 'By geography', rows: [
        { label: 'Western Kenya',     val: 34, flag: true, w: 90 },
        { label: 'Nairobi',           val: 21, flag: false, w: 55 },
        { label: 'Coast',             val: 17, flag: false, w: 44 },
        { label: 'Rift Valley',       val: 12, flag: false, w: 32 },
      ]},
      { title: 'By product type', rows: [
        { label: 'Agricultural',      val: 36, flag: true, w: 95 },
        { label: 'MSME',              val: 18, flag: false, w: 48 },
        { label: 'Consumer',          val: 11, flag: false, w: 30 },
      ]},
      { title: 'By originator bucket', rows: [
        { label: 'Current (orig 0)',  val: 32, flag: true, w: 85 },
        { label: '1–30d (orig)',      val: 20, flag: false, w: 52 },
        { label: '31–60d (orig)',     val: 14, flag: false, w: 38 },
        { label: '90+ d (orig)',      val: 8,  flag: false, w: 20 },
      ]},
      { title: 'By origination cohort', rows: [
        { label: '2021–2022',         val: 30, flag: true, w: 80 },
        { label: '2023',              val: 19, flag: false, w: 50 },
        { label: '2024 H1',           val: 11, flag: false, w: 28 },
        { label: '2024 H2',           val: 9,  flag: false, w: 22 },
      ]},
    ],
  },

  tape: {
    rows: 1847,
    fields: [
      { group: 'Identifiers',   mapped: 4, total: 4,  issues: 0 },
      { group: 'Dates',         mapped: 5, total: 5,  issues: 0 },
      { group: 'Cashflows',     mapped: 7, total: 7,  issues: 0 },
      { group: 'Borrower meta', mapped: 11, total: 13, issues: 2 },
      { group: 'Collateral',    mapped: 3, total: 3,  issues: 0 },
    ],
    schedule: { withFull: 1847, withPartial: 0, missing: 0 },
    coverage: { originated: '2021-03-14', latest: '2026-02-28' },
  },

  ecl: {
    pd: { anchor: 'Lifetime · originator-calibrated', curveVintages: 11 },
    lgd: { method: 'Workout recovery curves', segmentation: 'Product × Geography', bands: 6 },
    ead: { method: 'Outstanding + accrued interest', horizon: '12m / lifetime' },
    output: { totalLoans: 1847, eclAbs: '184.2M', eclBps: 762, stage2: 412, stage3: 228 },
  },

  // ============ Part B — Pool Construction ============
  partB: {
    portfolio: {
      loans: 1847, outstanding: 2420, par30: 14.2, par90: 5.8,
      waInterestRate: 18.4, waRemainingTenure: 16.2, eclRate: 4.6, eclAbs: 184.2,
    },

    // Pool construction mode — 'construct' (build from scratch) or 'review'
    // (pool is pre-defined, user reviews and swaps). Mock state.
    poolConstructionMode: null, // null = user has not chosen yet

    // Pre-defined pool — populated when poolConstructionMode === 'review'.
    // Mock realistic offered-pool stats for a hypothetical term loan / sec.
    offeredPool: {
      source: 'tape_field', // 'tape_field' | 'file_upload'
      sourceLabel: 'pool_flag column · loan_master',
      uploadedAt: '2026-04-14 · 11:08',
      uploadedBy: 'karthik.velu',
      loans: 1420, outstanding: 1870,
      par30: 16.1, par90: 6.4, eclRate: 5.8, eclAbs: 108.5,
      waInterestRate: 18.9, waRemainingTenure: 15.4,
      // Flag counts by severity
      ineligible: 23,    // WRITTEN_OFF / FRAUD / DECEASED — critical
      highRisk: 64,      // DPD>90, ki grade D/E/F, ECL>2x portfolio
      mediumRisk: 138,   // concentration, short tenure, etc.
      replacements: 0,   // swaps made so far
    },

    // Available tape columns that could carry a pool flag
    poolFlagCandidates: [
      { field: 'pool_flag',       label: 'pool_flag',       schema: 'loan_master',      flagged: 1420 },
      { field: 'offered_security',label: 'offered_security',schema: 'loan_master',      flagged: 1420 },
      { field: 'tranche_id',      label: 'tranche_id',      schema: 'loan_master',      flagged: 0 },
    ],

    eclDefinition: {
      dpdMode: 'None × Earliest Overdue',
      defaultThreshold: 'DPD ≥ 90',
      lgdMethod: 'Backend recommendation · 62.0% (accepted)',
      horizon: '12-month + lifetime blend',
      lockedAt: 'M2-A8 · 2026-04-14 09:42',
    },

    filterFields: [
      { id: 'product_type',      label: 'Product type',        schema: 'loan_master',          type: 'categorical', options: ['Agricultural','MSME','Consumer'] },
      { id: 'region',            label: 'Region',              schema: 'borrower_profile',      type: 'categorical', options: ['Western Kenya','Nairobi','Coast','Rift Valley','Nyanza','Eastern'] },
      { id: 'dpd',               label: 'DPD (platform)',      schema: 'loan_performance',      type: 'numeric',     unit: 'days',  min: 0, max: 365 },
      { id: 'outstanding_bal',   label: 'Outstanding balance', schema: 'loan_master',           type: 'numeric',     unit: 'KES',   min: 0, max: 5000000 },
      { id: 'interest_rate',     label: 'Interest rate',       schema: 'loan_master',           type: 'numeric',     unit: '%',     min: 0, max: 50 },
      { id: 'remaining_tenure',  label: 'Remaining tenure',    schema: 'loan_master',           type: 'numeric',     unit: 'months',min: 0, max: 60 },
      { id: 'origination_year',  label: 'Origination year',    schema: 'loan_master',           type: 'categorical', options: ['2021','2022','2023','2024'] },
      { id: 'collateral_type',   label: 'Collateral type',     schema: 'asset_class_extension', type: 'categorical', options: ['Land title','Chattel','Guarantor','Unsecured'] },
      { id: 'loan_status',       label: 'Loan status',         schema: 'loan_performance',      type: 'categorical', options: ['ACTIVE','RESTRUCTURED','WRITTEN_OFF','REPOSSESSED','LEGAL','FRAUD','DECEASED'] },
      { id: 'ki_grade',          label: 'ki grade',            schema: 'loan_performance',      type: 'categorical', options: ['A','B','C','D','E','F'] },
    ],

    optimizerCandidates: [
      {
        id: 'cand-1', rank: 1, anchor: 'product_type', anchorLabel: 'Product Type',
        label: 'Agri-focused quality pool',
        objective: 'Minimise ECL rate',
        filterSummary: 'product_type = Agricultural OR MSME  ·  DPD ≤ 60  ·  outstanding ≤ 1,500,000',
        rules: [
          { field: 'product_type', op: 'in', value: ['Agricultural','MSME'] },
          { field: 'dpd', op: '<=', value: 60 },
          { field: 'outstanding_bal', op: '<=', value: 1500000 },
        ],
        pool: { loans: 1284, outstanding: 1710, par30: 9.4, par90: 2.8, waInterestRate: 19.1, waRemainingTenure: 14.8, eclRate: 2.9, eclAbs: 81.6 },
        scores: { ecl: 92, size: 71, yieldScore: 74 },
      },
      {
        id: 'cand-2', rank: 2, anchor: 'dpd', anchorLabel: 'DPD Band',
        label: 'Current-only conservative pool',
        objective: 'Minimise ECL rate',
        filterSummary: 'DPD = 0  ·  loan_status = ACTIVE',
        rules: [
          { field: 'dpd', op: '=', value: 0 },
          { field: 'loan_status', op: 'in', value: ['ACTIVE'] },
        ],
        pool: { loans: 1148, outstanding: 1580, par30: 0.0, par90: 0.0, waInterestRate: 17.8, waRemainingTenure: 15.6, eclRate: 1.4, eclAbs: 44.2 },
        scores: { ecl: 98, size: 62, yieldScore: 64 },
      },
      {
        id: 'cand-3', rank: 3, anchor: 'outstanding_bal', anchorLabel: 'Ticket Size',
        label: 'Ticket-capped pool',
        objective: 'Maximise pool size',
        filterSummary: 'outstanding ≥ 50,000 AND ≤ 2,000,000  ·  DPD ≤ 90  ·  status ≠ WRITTEN_OFF / FRAUD',
        rules: [
          { field: 'outstanding_bal', op: '>=', value: 50000 },
          { field: 'outstanding_bal', op: '<=', value: 2000000 },
          { field: 'dpd', op: '<=', value: 90 },
          { field: 'loan_status', op: 'not_in', value: ['WRITTEN_OFF','FRAUD'] },
        ],
        pool: { loans: 1601, outstanding: 2180, par30: 12.1, par90: 4.4, waInterestRate: 18.6, waRemainingTenure: 16.8, eclRate: 3.7, eclAbs: 121.8 },
        scores: { ecl: 80, size: 87, yieldScore: 79 },
      },
      {
        id: 'cand-4', rank: 4, anchor: 'region', anchorLabel: 'Geography',
        label: 'Urban-concentrated pool',
        objective: 'Maximise pool size',
        filterSummary: 'region = Nairobi OR Coast  ·  product_type = MSME OR Consumer',
        rules: [
          { field: 'region', op: 'in', value: ['Nairobi','Coast'] },
          { field: 'product_type', op: 'in', value: ['MSME','Consumer'] },
        ],
        pool: { loans: 743, outstanding: 1020, par30: 10.8, par90: 3.9, waInterestRate: 21.4, waRemainingTenure: 13.4, eclRate: 3.2, eclAbs: 50.4 },
        scores: { ecl: 88, size: 40, yieldScore: 96 },
      },
      {
        id: 'cand-5', rank: 5, anchor: 'origination_year', anchorLabel: 'Vintage',
        label: 'Seasoned-book pool',
        objective: 'Minimise ECL rate',
        filterSummary: 'origination_year IN 2023, 2024  ·  DPD ≤ 30  ·  ki_grade IN A, B, C',
        rules: [
          { field: 'origination_year', op: 'in', value: ['2023','2024'] },
          { field: 'dpd', op: '<=', value: 30 },
          { field: 'ki_grade', op: 'in', value: ['A','B','C'] },
        ],
        pool: { loans: 916, outstanding: 1290, par30: 7.2, par90: 1.9, waInterestRate: 18.9, waRemainingTenure: 18.4, eclRate: 2.2, eclAbs: 55.1 },
        scores: { ecl: 95, size: 50, yieldScore: 71 },
      },
    ],

    composition: {
      dimensions: [
        {
          id: 'product_type', label: 'Product type',
          portfolio: [
            { label: 'Agricultural', loans: 980, pct: 53.1, outstanding: 1310 },
            { label: 'MSME',         loans: 612, pct: 33.1, outstanding: 820 },
            { label: 'Consumer',     loans: 255, pct: 13.8, outstanding: 290 },
          ],
        },
        {
          id: 'region', label: 'Region',
          portfolio: [
            { label: 'Western Kenya', loans: 440, pct: 23.8, outstanding: 590 },
            { label: 'Nairobi',       loans: 385, pct: 20.8, outstanding: 540 },
            { label: 'Rift Valley',   loans: 340, pct: 18.4, outstanding: 450 },
            { label: 'Nyanza',        loans: 290, pct: 15.7, outstanding: 380 },
            { label: 'Coast',         loans: 240, pct: 13.0, outstanding: 310 },
            { label: 'Eastern',       loans: 152, pct: 8.2,  outstanding: 150 },
          ],
        },
        {
          id: 'dpd_bucket', label: 'DPD bucket',
          portfolio: [
            { label: 'Current (0)',  loans: 1148, pct: 62.2, outstanding: 1560 },
            { label: '1–30d',        loans: 306,  pct: 16.6, outstanding: 400 },
            { label: '31–60d',       loans: 190,  pct: 10.3, outstanding: 250 },
            { label: '61–90d',       loans: 121,  pct: 6.5,  outstanding: 150 },
            { label: '90+d',         loans: 82,   pct: 4.4,  outstanding: 60  },
          ],
        },
        {
          id: 'origination_year', label: 'Origination year',
          portfolio: [
            { label: '2021', loans: 320, pct: 17.3, outstanding: 340 },
            { label: '2022', loans: 410, pct: 22.2, outstanding: 480 },
            { label: '2023', loans: 618, pct: 33.5, outstanding: 870 },
            { label: '2024', loans: 499, pct: 27.0, outstanding: 730 },
          ],
        },
        {
          id: 'ticket_size', label: 'Ticket size',
          portfolio: [
            { label: '< 100K',        loans: 280, pct: 15.2, outstanding: 180 },
            { label: '100K–500K',     loans: 690, pct: 37.4, outstanding: 720 },
            { label: '500K–1M',       loans: 510, pct: 27.6, outstanding: 810 },
            { label: '1M–2M',         loans: 270, pct: 14.6, outstanding: 580 },
            { label: '> 2M',          loans: 97,  pct: 5.3,  outstanding: 130 },
          ],
        },
        {
          id: 'ki_grade', label: 'ki grade',
          portfolio: [
            { label: 'A', loans: 312, pct: 16.9, outstanding: 390 },
            { label: 'B', loans: 480, pct: 26.0, outstanding: 650 },
            { label: 'C', loans: 498, pct: 27.0, outstanding: 680 },
            { label: 'D', loans: 320, pct: 17.3, outstanding: 420 },
            { label: 'E', loans: 180, pct: 9.7,  outstanding: 210 },
            { label: 'F', loans: 57,  pct: 3.1,  outstanding: 70  },
          ],
        },
        {
          id: 'collateral_type', label: 'Collateral type',
          portfolio: [
            { label: 'Land title',  loans: 620, pct: 33.6, outstanding: 940 },
            { label: 'Chattel',     loans: 480, pct: 26.0, outstanding: 610 },
            { label: 'Guarantor',   loans: 410, pct: 22.2, outstanding: 520 },
            { label: 'Unsecured',   loans: 337, pct: 18.2, outstanding: 350 },
          ],
        },
      ],
    },
  },

  // ============ Part C — Structuring ============
  // KF-2024-087 demo deal in KES (Kenyan Shillings).
  // Pool anchored on DATA.partB.portfolio: 2,420M KES outstanding, 18.4% p.a.
  // weighted-avg interest, 4.6% ECL rate, ~16.2 months avg remaining tenor.
  // The underlying numeric values are display-only — currency switcher in the
  // Tweaks panel changes the prefix on monetary displays (no FX conversion).
  partC: {
    // A loan tape can yield multiple finalised pools. The structuring workbench
    // starts by picking which pool to structure. The legacy 'pool' key below is
    // kept as the default selection for backwards compatibility.
    availablePools: [
      {
        id: 'POOL-2024-087-A',
        label: 'Agri + MSME blend',
        finalisedAt: '2026-04-29 · 14:08',
        finalisedBy: 'karthik.velu',
        currency: 'KES',
        outstandingM: 2420,
        wacAnnual: 18.4, wacMonthly: 1.5333,
        eclRate: 4.6, eclAbsM: 111.3,
        tenorMonthsAvg: 16.2,
        par30: 14.2, par90: 5.8,
        loans: 1847,
      },
      {
        id: 'POOL-2024-087-B',
        label: 'Agriculture only',
        finalisedAt: '2026-04-30 · 09:21',
        finalisedBy: 'karthik.velu',
        currency: 'KES',
        outstandingM: 1180,
        wacAnnual: 17.2, wacMonthly: 1.4333,
        eclRate: 3.1, eclAbsM: 36.6,
        tenorMonthsAvg: 19.4,
        par30: 9.8, par90: 3.2,
        loans: 904,
      },
      {
        id: 'POOL-2024-087-C',
        label: 'Vehicle finance subset',
        finalisedAt: '2026-04-30 · 11:46',
        finalisedBy: 'karthik.velu',
        currency: 'KES',
        outstandingM: 720,
        wacAnnual: 22.1, wacMonthly: 1.8417,
        eclRate: 6.4, eclAbsM: 46.1,
        tenorMonthsAvg: 13.8,
        par30: 11.6, par90: 4.7,
        loans: 412,
      },
    ],
    pool: {
      currency: 'KES',
      outstandingM: 2420,
      wacAnnual: 18.4, wacMonthly: 1.5333,
      eclRate: 4.6, eclAbsM: 111.3,
      tenorMonthsAvg: 16.2,
      par30: 14.2, par90: 5.8,
      loans: 1847,
      poolNote: 'KF-2024-087-Pool-A',
      finalisedAt: '2026-04-29 · 14:08',
    },

    dealTypes: [
      {
        id: 'securitisation',
        label: 'Securitisation',
        icon: 'layers',
        description: 'Pool of receivables transferred to an SPV; tranched into Senior, Mezzanine, and Junior notes; supports static or revolving pool structures.',
        bullets: [
          'Multi-tranche capital stack (Senior / Mezz / Junior)',
          'Cash trap, OC and EIS triggers',
          'Static or revolving pool',
        ],
      },
      {
        id: 'term-loan',
        label: 'Term Loan',
        icon: 'shield',
        description: 'Loan advanced against the pool as collateral; analyst specifies fixed or floating charge on the loan book.',
        bullets: [
          'Single obligation, single lender',
          'Fixed or floating charge over receivables',
          'ACR covenant + cure period',
        ],
      },
    ],

    // ─── Default illustrative tranche stack ───
    defaultTranches: [
      { id: 'sr',  name: 'Senior',     type: 'Senior',     sizePct: 75, couponPa: 14, tenorMonths: 24, repayment: 'Amortising', retained: false, ratingTarget: 'AA' },
      { id: 'mz',  name: 'Mezzanine',  type: 'Mezzanine',  sizePct:  8, couponPa: 18, tenorMonths: 24, repayment: 'Amortising', retained: false, ratingTarget: '' },
      { id: 'jr',  name: 'Junior',     type: 'Junior',     sizePct:  5, couponPa: 22, tenorMonths: 30, repayment: 'Bullet',     retained: true,  ratingTarget: '' },
    ],
    defaultOcPct: 12,                 // OC% — sums to 100 with 75+8+5 above
    defaultOcTrigger: 1.15,           // 1.15x collateral / senior
    defaultJuniorForm: 'Subordinated Note', // Cash FD | Subordinated Note | First-Loss Guarantee
    defaultEisEnabled: true,
    defaultReserveFloor: 1.0,         // % of pool

    juniorForms: [
      { id: 'Cash FD',                 label: 'Cash FD',                  desc: 'Upfront deposit in escrow; drawn only if losses exhaust mezzanine; no recurring payments to junior holder.' },
      { id: 'Subordinated Note',       label: 'Subordinated Note',        desc: 'Junior receives interest after mezzanine; principal only after senior + mezzanine fully repaid.' },
      { id: 'First-Loss Guarantee',    label: 'First-Loss Guarantee',     desc: 'Off-balance-sheet guarantee; invoked on defined loss event; not in the payment waterfall.' },
    ],

    // ─── Approved pool filters from M2-B Pool Workbench ───
    // Used as default for replenishment eligibility & floating charge class.
    approvedPoolFilters: [
      { field: 'product_type',    op: 'in', value: ['Agricultural','MSME'] },
      { field: 'dpd',             op: '<=', value: 0 },
      { field: 'outstanding_bal', op: '<=', value: 1500000 },
    ],

    // ─── Default expense list ───
    // 'rate' for fixed_per_period bases is in pool currency MILLIONS / period.
    defaultExpenses: [
      { id: 'e1', name: 'Trustee fee',         basis: 'pct_notes_pa',    rate: 0.20 },
      { id: 'e2', name: 'Servicer fee',        basis: 'pct_collections', rate: 1.00 },
      { id: 'e3', name: 'Audit & legal',       basis: 'fixed_per_period', rate: 4.0 },  // currency M / month
      { id: 'e4', name: 'Bank / SPV charges',  basis: 'fixed_per_period', rate: 1.5 },
    ],

    // Labels in expenseBases are intentionally currency-agnostic ("M" abbreviates
    // millions of the active currency). The Structuring view annotates units with
    // the active currency at render time via formatMoney.
    expenseBases: [
      { id: 'fixed_per_period',   label: 'Fixed per period (M / month)',      unit: 'M',         suffix: '/ period' },
      { id: 'pct_pool_pa',        label: '% of pool outstanding (% p.a.)',    unit: '%',         suffix: 'p.a.' },
      { id: 'pct_collections',    label: '% of collections (%)',              unit: '%',         suffix: 'of P+I' },
      { id: 'pct_notes_pa',       label: '% of notes outstanding (% p.a.)',   unit: '%',         suffix: 'p.a.' },
      { id: 'per_loan',           label: 'Per loan in pool (currency / loan / month)', unit: '', suffix: '/ loan' },
    ],

    // ─── Default waterfall priority orders ───
    // Steps reference logical ids; the engine treats each id as a payment step.
    defaultRevolvingPriority: [
      { id: 'expenses',        label: 'Transaction expenses',              hint: 'Sum of configured expense lines',                enabled: true },
      { id: 'sr_interest',     label: 'Senior interest',                   hint: 'senior_notional × coupon × period_fraction',     enabled: true },
      { id: 'mz_interest',     label: 'Mezzanine interest',                hint: 'mezz_notional × coupon × period_fraction',       enabled: true },
      { id: 'reserve_topup',   label: 'Reserve account top-up',            hint: 'fund reserve to floor × pool',                   enabled: true },
      { id: 'replenishment',   label: 'Revolving pool purchase',           hint: 'recovered principal → new eligible loans',       enabled: true },
      { id: 'cash_trap',       label: 'Cash trap test',                    hint: 'if OC < trigger: trap or accelerate',            enabled: true },
      { id: 'eis_strip',       label: 'EIS strip',                         hint: 'pool × EIS rate / period (net of losses)',       enabled: true },
      { id: 'residual',        label: 'Originator residual',               hint: 'whatever cash remains',                          enabled: true },
    ],
    defaultAmortisingPriority: [
      { id: 'expenses',        label: 'Transaction expenses',              hint: 'Sum of configured expense lines',                enabled: true },
      { id: 'sr_interest',     label: 'Senior interest',                   hint: 'senior_notional × coupon × period_fraction',     enabled: true },
      { id: 'mz_interest',     label: 'Mezzanine interest',                hint: 'mezz_notional × coupon × period_fraction',       enabled: true },
      { id: 'reserve_topup',   label: 'Reserve account top-up',            hint: 'fund reserve to floor × pool',                   enabled: true },
      { id: 'sr_principal',    label: 'Senior principal',                  hint: 'min(due, available)',                            enabled: true },
      { id: 'mz_principal',    label: 'Mezzanine principal',               hint: 'min(due, available) after senior repaid',        enabled: true },
      { id: 'cash_trap',       label: 'Cash trap test',                    hint: 'if OC < trigger: trap or accelerate',            enabled: true },
      { id: 'jr_principal',    label: 'Junior principal repayment',        hint: 'only if junior = Subordinated Note',             enabled: true },
      { id: 'eis_strip',       label: 'EIS strip',                         hint: 'pool × EIS rate / period (net of losses)',       enabled: true },
      { id: 'residual',        label: 'Originator residual',               hint: 'whatever cash remains',                          enabled: true },
    ],

    // ─── Conventions defaults ───
    defaultConventions: {
      paymentFrequency: 'Monthly',
      dayCount: 'Act/365',
      collectionLagDays: 5,
      firstPaymentDate: '2026-07-15',
    },

    // ─── Revolving defaults ───
    defaultRevolving: {
      startMonth: 1,
      endMonth: 18,
      replenishmentMode: 'pct_principal',  // 'pct_principal' | 'fixed'
      replenishmentPct: 100,               // % of recovered principal
      replenishmentFixed: 0,               // currency M / period (when fixed)
    },

    // ─── Cash trap defaults ───
    defaultCashTrap: {
      behaviour: 'Trap to reserve until cured',
      reserveCapPct: 5,
      cureCondition: 'OC ratio > 1.20× for 2 consecutive periods',
      cumLossTriggerPct: 8,
    },

    // ─── Scenario presets ───
    scenarioPresets: [
      { id: 'base',    label: 'Base',          lossMult: 1.0, cprPct: 0,  haircutBps: 0,    timing: 'Uniform', shockMonth: null, shockPct: 0,  builtin: true },
      { id: 'mild',    label: 'Mild stress',   lossMult: 1.5, cprPct: 5,  haircutBps: 50,   timing: 'Front', timingPivotMonth: 12, shockMonth: null, shockPct: 0,  builtin: true },
      { id: 'severe',  label: 'Severe stress', lossMult: 2.5, cprPct: 10, haircutBps: 150,  timing: 'Front', timingPivotMonth: 12, shockMonth: 6,    shockPct: 20, builtin: true },
    ],

    // ─── Term Loan defaults ───
    defaultTermLoan: {
      loanAmountM: 2129,                // 88% of 2,420M pool outstanding (advance rate 88%)
      advanceRate: 88,
      couponPa: 18.0,
      dayCount: 'Act/365',
      repaymentFrequency: 'Monthly',
      tenorMonths: 18,                  // matches revolving period default
      repaymentType: 'Equal P+I',
      firstPaymentDate: '2026-07-15',
      originationFee: 1.5,              // %
      prepaymentPenalty: 'Nil',
      acrFloor: 1.20,
      acrBreachAction: 'Cash sweep',
      curePeriodDays: 30,
      costOfFundsPa: 8.0,               // %
      spreadTargetBps: 200,
    },

    // Display hints — pool currency is read from DATA.deal.currency, but the
    // user-facing currency is overridden at render time by the Tweaks setting.
    moneyDisplayHints: {
      poolUnit: 'M',
    },
  },
};

window.DATA = DATA;
