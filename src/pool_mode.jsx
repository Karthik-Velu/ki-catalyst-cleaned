/* global React, Icon, Tag, Button, Card, DATA */
// ============ M2-B0 · Pool Construction Mode Selector & Intake ============
// First screen in Part B. Asks the user how their pool is defined:
//   - construct: build from scratch (existing filter engine flow)
//   - review:    pool is pre-defined; review & swap weak loans
// Then for 'review' collects the pool source (tape field OR uploaded file).

const { useState: useStatePM } = React;

const PoolModeSelector = ({ onContinue }) => {
  const [mode, setMode] = useStatePM(null);              // 'construct' | 'review'
  const [reviewSource, setReviewSource] = useStatePM(null); // 'tape_field' | 'file_upload'
  const [selectedField, setSelectedField] = useStatePM('pool_flag');
  const [uploadedFile, setUploadedFile] = useStatePM(null);
  const [dragOver, setDragOver] = useStatePM(false);

  const flagCandidates = DATA.partB.poolFlagCandidates || [];
  const offered = DATA.partB.offeredPool;
  const portfolio = DATA.partB.portfolio;

  const onFileSelected = (file) => {
    if (!file) return;
    setUploadedFile({ name: file.name, size: file.size });
  };
  const onDrop = (e) => {
    e.preventDefault(); setDragOver(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) onFileSelected(f);
  };

  const fieldCfg = flagCandidates.find(c => c.field === selectedField) || flagCandidates[0];
  const flaggedLoans = reviewSource === 'tape_field'
    ? (fieldCfg?.flagged || 0)
    : (uploadedFile ? offered.loans : 0);

  const canContinue = mode === 'construct'
    || (mode === 'review' && reviewSource === 'tape_field' && flaggedLoans > 0)
    || (mode === 'review' && reviewSource === 'file_upload' && uploadedFile);

  const handleContinue = () => {
    if (!canContinue) return;
    onContinue && onContinue({
      mode,
      reviewSource,
      selectedField,
      uploadedFile,
    });
  };

  return (
    <div className="pmode">
      {/* ===== Header ===== */}
      <header className="pmode__hdr">
        <div className="pmode__hdr-num">0</div>
        <div>
          <div className="pmode__hdr-title">How is your pool defined?</div>
          <div className="pmode__hdr-sub">
            Pools can be constructed from scratch using filters and the optimizer, or they may already be pre-defined
            — either tagged inside the loan tape or supplied as a separate schedule. Choose how this deal is set up.
          </div>
        </div>
      </header>

      {/* ===== Mode cards ===== */}
      <div className="pmode__grid">
        <button
          type="button"
          className={`pmode__card ${mode === 'construct' ? 'pmode__card--sel' : ''}`}
          onClick={() => { setMode('construct'); setReviewSource(null); }}
        >
          <div className="pmode__card-icon" aria-hidden="true">
            <Icon name="settings" size={22} />
          </div>
          <div className="pmode__card-title">
            Construct from scratch
            <Tag tone="amber" style={{ marginLeft: 8, fontSize: 9, verticalAlign: 'middle' }}>Recommended</Tag>
          </div>
          <div className="pmode__card-body">
            Build the pool yourself using filter rules and the optimizer. Use this for fresh deals where no specific
            loans have been earmarked yet.
          </div>
          <ul className="pmode__card-list">
            <li>Filter Engine · AND / OR / if-then-else rules</li>
            <li>Pool Optimizer · 5 ranked candidate filter sets</li>
            <li>Draft Pools · side-by-side comparison</li>
          </ul>
        </button>

        <button
          type="button"
          className={`pmode__card ${mode === 'review' ? 'pmode__card--sel' : ''}`}
          onClick={() => setMode('review')}
        >
          <div className="pmode__card-icon" aria-hidden="true">
            <Icon name="shield" size={22} />
          </div>
          <div className="pmode__card-title">Review a pre-defined pool</div>
          <div className="pmode__card-body">
            The originator has already specified the loans being offered as security. The platform highlights weak loans
            and segments and suggests swaps from the rest of the portfolio.
          </div>
          <ul className="pmode__card-list">
            <li>Health flags · ineligible loans, concentration, high-risk segments</li>
            <li>Loan-level swap workflow</li>
            <li>Optimizer · suggests swaps within a budget</li>
          </ul>
        </button>
      </div>

      {/* ===== Review-mode intake ===== */}
      {mode === 'review' && (
        <section className="pmode__intake">
          <div className="pmode__sec-label">Where is the pool defined?</div>

          <div className="pmode__src">
            <button
              type="button"
              className={`pmode__src-card ${reviewSource === 'tape_field' ? 'pmode__src-card--sel' : ''}`}
              onClick={() => setReviewSource('tape_field')}
            >
              <div className="pmode__src-hdr">
                <Icon name="table" size={14} />
                <span>Tagged in the loan tape</span>
              </div>
              <div className="pmode__src-desc">
                A column in the loan master flags each loan as in-pool or not. Pick the field and the platform
                will use it as the offered pool.
              </div>
            </button>

            <button
              type="button"
              className={`pmode__src-card ${reviewSource === 'file_upload' ? 'pmode__src-card--sel' : ''}`}
              onClick={() => setReviewSource('file_upload')}
            >
              <div className="pmode__src-hdr">
                <Icon name="file" size={14} />
                <span>Upload a pool schedule</span>
              </div>
              <div className="pmode__src-desc">
                Drag-drop a CSV or Excel file containing loan IDs offered as security. We match against the tape
                and report unmatched IDs.
              </div>
            </button>
          </div>

          {/* Tape-field picker */}
          {reviewSource === 'tape_field' && (
            <div className="pmode__field">
              <div className="pmode__field-label">Pool flag column</div>
              <div className="pmode__field-rows">
                {flagCandidates.map(c => {
                  const sel = c.field === selectedField;
                  return (
                    <label key={c.field} className={`pmode__field-row ${sel ? 'pmode__field-row--sel' : ''}`}>
                      <input
                        type="radio"
                        name="pool-flag-field"
                        checked={sel}
                        onChange={() => setSelectedField(c.field)}
                      />
                      <div className="pmode__field-row-main">
                        <div className="pmode__field-row-name">{c.label}</div>
                        <div className="pmode__field-row-meta">{c.schema}</div>
                      </div>
                      <div className="pmode__field-row-stat">
                        {c.flagged > 0
                          ? <span><strong>{c.flagged.toLocaleString()}</strong> loans flagged</span>
                          : <span className="pmode__muted">0 flagged · empty</span>}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* File upload */}
          {reviewSource === 'file_upload' && (
            <div className="pmode__field">
              <div className="pmode__field-label">Pool schedule file</div>
              <label
                className={`pmode__drop ${dragOver ? 'pmode__drop--over' : ''} ${uploadedFile ? 'pmode__drop--done' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
              >
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  style={{ display: 'none' }}
                  onChange={(e) => onFileSelected(e.target.files?.[0])}
                />
                {!uploadedFile ? (
                  <>
                    <Icon name="file" size={28} />
                    <div className="pmode__drop-title">Drop CSV or Excel here, or click to browse</div>
                    <div className="pmode__drop-sub">Required column: loan_id. Optional: tranche_id, notes.</div>
                  </>
                ) : (
                  <>
                    <Icon name="check" size={28} />
                    <div className="pmode__drop-title">{uploadedFile.name}</div>
                    <div className="pmode__drop-sub">
                      Matched <strong>{offered.loans.toLocaleString()} of {offered.loans.toLocaleString()}</strong> loan IDs against the tape
                    </div>
                  </>
                )}
              </label>
            </div>
          )}

          {/* Preview strip */}
          {flaggedLoans > 0 && (
            <div className="pmode__preview">
              <div className="pmode__preview-title">Offered pool · preview</div>
              <div className="pmode__preview-grid">
                <Preview label="Loans" value={offered.loans.toLocaleString()} sub={`of ${portfolio.loans.toLocaleString()} in tape`} />
                <Preview label="Outstanding" value={`KES ${offered.outstanding}M`} sub={`${((offered.outstanding / portfolio.outstanding) * 100).toFixed(0)}% of book`} />
                <Preview label="PAR 30" value={`${offered.par30}%`} sub={`vs ${portfolio.par30}% portfolio`} warn={offered.par30 > portfolio.par30} />
                <Preview label="ECL rate" value={`${offered.eclRate}%`} sub={`vs ${portfolio.eclRate}% portfolio`} warn={offered.eclRate > portfolio.eclRate} />
                <Preview label="Ineligible" value={offered.ineligible.toLocaleString()} sub="WRITTEN_OFF / FRAUD / DECEASED" critical />
                <Preview label="Flagged" value={(offered.highRisk + offered.mediumRisk).toLocaleString()} sub={`${offered.highRisk} high · ${offered.mediumRisk} medium`} warn />
              </div>
            </div>
          )}
        </section>
      )}

      {/* ===== Footer ===== */}
      <div className="pmode__footer">
        <div className="pmode__footer-hint">
          {!mode && 'Pick a mode to continue.'}
          {mode === 'construct' && '✓ Construct mode — Filter Engine and Optimizer are unlocked.'}
          {mode === 'review' && !reviewSource && 'Choose the pool source to continue.'}
          {mode === 'review' && reviewSource === 'tape_field' && flaggedLoans === 0 && 'Selected column has no flagged loans.'}
          {mode === 'review' && reviewSource === 'file_upload' && !uploadedFile && 'Upload a pool schedule to continue.'}
          {mode === 'review' && canContinue && '✓ Pool intake ready — Pool Review will open next.'}
        </div>
        <Button variant="primary" size="lg" onClick={handleContinue} disabled={!canContinue} iconRight="chevron-right">
          Continue
        </Button>
      </div>
    </div>
  );
};

const Preview = ({ label, value, sub, warn, critical }) => (
  <div className={`pmode__preview-tile ${critical ? 'pmode__preview-tile--bad' : warn ? 'pmode__preview-tile--warn' : ''}`}>
    <div className="pmode__preview-label">{label}</div>
    <div className="pmode__preview-value">{value}</div>
    <div className="pmode__preview-sub">{sub}</div>
  </div>
);

Object.assign(window, { PoolModeSelector });
