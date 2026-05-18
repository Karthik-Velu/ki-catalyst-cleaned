/* global React, DATA, Icon, Tag, InfoTip */
// ============ Part C — Structuring ============
// Single file, internal state machine. Screens: Deal Type → Tranche / Term Loan
// → Waterfall (securitisation only) → Economics + Scenarios.

// ============ Money formatting helper ============
function formatMoney(amountM, currency = 'KES', opts = {}) {
  if (amountM == null || !isFinite(amountM)) return '—';
  const { decimals = null, signed = false } = opts;
  const sign = signed && amountM > 0 ? '+' : '';
  const abs = Math.abs(amountM);
  if (abs >= 1000) {
    const b = amountM / 1000;
    const d = decimals != null ? decimals : (Math.abs(b) >= 10 ? 1 : 2);
    return `${sign}${currency} ${b.toFixed(d)}B`;
  }
  if (abs < 1 && abs > 0) {
    return `${sign}${currency} ${(amountM * 1000).toFixed(0)}K`;
  }
  const d = decimals != null ? decimals : (abs >= 100 ? 0 : abs >= 10 ? 1 : 2);
  return `${sign}${currency} ${amountM.toFixed(d)}M`;
}

function fmtPct(x, decimals = 1) {
  if (x == null || !isFinite(x)) return '—';
  return `${x.toFixed(decimals)}%`;
}

function fmtMult(x, decimals = 2) {
  if (x == null || !isFinite(x)) return '—';
  return `${x.toFixed(decimals)}×`;
}

// ============ XIRR (simple Newton-Raphson) ============
function computeIRR(cashflows) {
  if (!cashflows || cashflows.length < 2) return null;
  let rate = 0.1;
  for (let iter = 0; iter < 60; iter++) {
    let npv = 0, dnpv = 0;
    for (const cf of cashflows) {
      const t = cf.month / 12;
      const f = Math.pow(1 + rate, t);
      npv += cf.amount / f;
      dnpv += -t * cf.amount / (f * (1 + rate));
    }
    if (Math.abs(npv) < 0.001) return rate;
    if (Math.abs(dnpv) < 1e-10) break;
    const next = rate - npv / dnpv;
    if (next < -0.99 || !isFinite(next)) return null;
    rate = next;
  }
  return rate;
}

// ============ Waterfall computation engine ============
// ─ NPV at an annual discount rate ─
// Discounts a cashflow stream at the supplied annual rate, monthly compounded.
// Pass cashflows as [{ month, amount }]; month=0 entries are not discounted.
function computeNPV(cashflows, annualRate) {
  if (!cashflows || cashflows.length === 0 || annualRate == null) return null;
  const monthlyRate = annualRate / 100 / 12;
  return cashflows.reduce((s, cf) => s + cf.amount / Math.pow(1 + monthlyRate, cf.month || 0), 0);
}

// ─ Break-even loss multiple per tranche ─
// Binary search on lossMult; finds the smallest multiplier at which the
// tranche's realised IRR is ≤ 0 (i.e. tranche loses money).
// Returns the break-even multiplier OR null if tranche stays positive at 10×.
function runBreakeven(baseCfg, trancheType, baseEngine) {
  // Quick check: if base IRR already ≤ 0, break-even is < 1.0.
  const baseTr = baseEngine?.tranches?.find(t => t.type === trancheType);
  if (!baseTr || baseTr.irr == null) return null;
  if (baseTr.irr <= 0) return 1.0;

  let lo = 1.0, hi = 10.0;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const result = runWaterfallEngine({ ...baseCfg, lossMult: mid });
    const tr = result.tranches.find(t => t.type === trancheType);
    const irr = tr?.irr;
    if (irr == null || irr <= 0) hi = mid;
    else lo = mid;
    if (hi - lo < 0.05) break;
  }
  return parseFloat(((lo + hi) / 2).toFixed(2));
}

// ─ Eligibility tightness ─
// Counts active conditions in the eligibility rule set. Tighter rules =
// lower-ECL / higher-quality replenishment pool.
//   0 conditions  → factor 1.0 (replenishment same quality as original pool)
//   3 conditions  → factor 0.91 (~9% lower ECL on replenishment)
//   8+ conditions → factor 0.76 (~24% lower ECL; capped at 30%)
function computeEligibilityFactor(rules) {
  if (!rules || !Array.isArray(rules)) return 1.0;
  const totalConditions = rules.reduce((s, g) =>
    s + (g?.conditions?.filter(c => c.value !== '' && c.value != null && (Array.isArray(c.value) ? c.value.length > 0 : true)).length || 0), 0);
  const tightening = Math.min(0.30, totalConditions * 0.03);
  return parseFloat((1.0 - tightening).toFixed(4));
}

function runWaterfallEngine(cfg) {
  const {
    pool, tranches, ocPct, ocTrigger, juniorForm,
    eisEnabled, eisRate = 0, eisTreatment = 'Trap into reserve account',
    reserveFloor,
    initialReservePct,  // % of pool funded into reserve at deal close (defaults to reserveFloor)
    expenses, priorityRevolving, priorityAmortising,
    structureMode, revolvingStart, revolvingEnd,
    replenishmentMode, replenishmentPct, replenishmentFixed,
    cashTrap,
    eligibilityRules,
    conventions = { paymentFrequency: 'Monthly', dayCount: 'Act/365', collectionLagDays: 0, firstPaymentDate: null },
    lossMult = 1.0, cprPct = 0, haircutBps = 0, timing = 'Uniform',
    timingPivotMonth = 12,
    shockMonth = null, shockPct = 0,
  } = cfg;
  const eligibilityFactor = computeEligibilityFactor(eligibilityRules);
  // ─ Convention factors ─
  // Day count: Act/360 and 30/360 accrue ~1.39% more interest per period than
  // Act/365 (12 monthly periods × 30 days = 360 vs 365). We approximate by
  // scaling the monthly rate.
  const dayCountFactor = conventions.dayCount === 'Act/360' || conventions.dayCount === '30/360' ? 365 / 360 : 1.0;
  // Payment frequency: tranches accrue monthly but only pay on these months.
  const paymentsPerYear = conventions.paymentFrequency === 'Quarterly' ? 4 : conventions.paymentFrequency === 'Annual' ? 1 : 12;
  const payEveryNMonths = 12 / paymentsPerYear;
  // Collection lag: cash from period t is available in period t + lagMonths.
  const lagMonths = Math.max(0, Math.ceil((conventions.collectionLagDays || 0) / 30));
  const trancheState = tranches.map(t => ({
    ...t,
    notionalM: pool.outstandingM * (t.sizePct / 100),
    initialM: pool.outstandingM * (t.sizePct / 100),
    cumIntPaidM: 0, cumPrPaidM: 0, cumIntShortM: 0, cumPrShortM: 0,
    cashflowsM: [{ month: 0, amount: -pool.outstandingM * (t.sizePct / 100) }],
  }));

  // ─ Junior form bookkeeping ─
  // Sub Note → junior is a real note (handled by trancheState).
  // Cash FD   → originator posts FD cash at month 0; drained by losses; release residual at maturity.
  // FLG       → contingent buffer; drained by losses; each drain = negative cashflow to originator.
  const juniorTr = trancheState.find(t => t.type === 'Junior');
  const juniorTrNotional = juniorTr ? juniorTr.initialM : 0;
  const isSubNote = juniorForm === 'Subordinated Note';
  const isCashFD  = juniorForm === 'Cash FD';
  const isFLG     = juniorForm === 'First-Loss Guarantee';
  let juniorFD     = isCashFD ? juniorTrNotional : 0;
  let flgBuffer    = isFLG    ? juniorTrNotional : 0;
  let flgCalledM   = 0;

  let poolBalanceM = pool.outstandingM;
  // Initial reserve funding (Option A) — originator posts this at deal close.
  // Default is the configured reserveFloor so the reserve starts at target
  // and `reserve_topup` only fires if the reserve gets drawn below floor.
  const initialFundingPct = (initialReservePct != null ? initialReservePct : reserveFloor) || 0;
  const initialReserveM = pool.outstandingM * (initialFundingPct / 100);
  let reserveM = initialReserveM;
  let cumLossesM = 0;
  let cumOriginatorM = 0;
  let cumServicerM = 0;
  let cumEisM = 0;
  let trapEvents = 0;
  // Cash-trap cure tracking: once trap activates (oc < trigger), stay
  // active until OC ≥ cureOcRatio for `curePeriods` consecutive periods.
  let trapActive = false;
  let cureStreak = 0;
  const cureOcRatio = cashTrap?.cureOcRatio ?? 1.20;
  const cureRequired = Math.max(1, cashTrap?.curePeriods ?? 2);
  let srAccelM = 0;
  const cumLossTriggerPct = cashTrap?.cumLossTriggerPct ?? 100;
  let cumLossKillSwitchHit = false;
  // effectiveEclRate evolves as replenishment blends in lower-ECL loans
  // (under tighter eligibility rules) or stays flat (with loose rules).
  let effectiveEclRate = pool.eclRate;
  const monthlyCPR = cprPct > 0 ? (1 - Math.pow(1 - cprPct / 100, 1/12)) : 0;
  // haircutBps reduces WAC: positive = yield cut (stress); negative = yield uplift.
  const haircut = 1 - (haircutBps / 10000);
  // Apply day-count factor to pool yield accrual.
  const monthlyYield = (pool.wacAnnual / 100 / 12) * haircut * dayCountFactor;
  // Notes base for expense calculations: junior counts only when issued as Sub Note.
  const initialNotes = trancheState.filter(t => t.type !== 'Junior' || isSubNote).reduce((s,t) => s + t.initialM, 0);
  const tenor = Math.max(...tranches.map(t => t.tenorMonths), 24);
  // Run engine to natural deal-life; safety cap at 50 years to prevent runaway.
  const totalMonths = Math.min(600, tenor + 6);
  const periods = [];
  // Collection lag queue: incoming collections by raw month before lag offset.
  // Each period reads from this buffer at index (m - 1 - lagMonths), so the
  // first `lagMonths` periods have no cash available.
  const collQueue = [];

  // ─ Originator upfront cashflow ─
  // Originator transfers the loan book (worth `pool.outstandingM`).
  // Cash advance from EXTERNAL investors = sum of non-retained notes that were
  // actually issued and sold. Junior counts as a note only when juniorForm =
  // Subordinated Note (Cash FD and FLG aren't notes).
  // Cash FD also requires originator to POST the FD amount as collateral at
  // month 0 (additional outflow). FLG has no month-0 outflow (contingent only).
  const externalNotesM = trancheState
    .filter(t => {
      if (t.retained) return false;
      if (t.type === 'Junior') return isSubNote;
      return true;
    })
    .reduce((s, t) => s + t.initialM, 0);
  const fdPostedM = isCashFD ? juniorTrNotional : 0;
  // Originator funds the initial reserve at deal close (real cash outflow).
  // This makes the reserve live from period 0 onwards — `reserve_topup` then
  // only fires if the reserve is drawn down below floor in some later period.
  const originatorCashflows = [{
    month: 0,
    amount: externalNotesM - pool.outstandingM - fdPostedM - initialReserveM,
  }];

  for (let m = 1; m <= totalMonths; m++) {
    // Cumulative loss kill-switch: once cum losses > trigger × initial pool,
    // force amortising mode for the rest of the deal (no more replenishment).
    if (!cumLossKillSwitchHit && cumLossesM / pool.outstandingM * 100 >= cumLossTriggerPct) {
      cumLossKillSwitchHit = true;
    }
    const isRevolving = !cumLossKillSwitchHit
      && structureMode === 'revolving'
      && m >= revolvingStart
      && m <= revolvingEnd;
    const order = isRevolving ? priorityRevolving : priorityAmortising;
    // Collections: simplified amortising pool model
    const monthsLeft = Math.max(1, pool.tenorMonthsAvg - m + 1);
    const schedInt = poolBalanceM * monthlyYield;
    const schedPr = isRevolving ? poolBalanceM * 0.04 : poolBalanceM / monthsLeft;
    let timingF = 1.0;
    if (timing === 'Front') timingF = m <= timingPivotMonth ? 1.6 : 0.4;
    else if (timing === 'Back') timingF = m <= timingPivotMonth ? 0.4 : 1.6;
    const periodEclRate = (effectiveEclRate / 100) / 12 * lossMult;
    let lossesM = poolBalanceM * periodEclRate * timingF;
    if (shockMonth && m === shockMonth) lossesM += poolBalanceM * (shockPct / 100);
    const prepayM = poolBalanceM * monthlyCPR;

    // First-loss capital absorbs losses BEFORE they hit residual cash:
    //   Cash FD: drain FD account
    //   FLG: drain buffer; originator gets called for the drain amount (-ve cashflow)
    //   Sub Note: junior note balance reduces (handled later in writedown)
    let fdAbsorbedM = 0, flgAbsorbedM = 0, jrSubNoteWriteDownM = 0;
    if (isCashFD && juniorFD > 0) {
      fdAbsorbedM = Math.min(lossesM, juniorFD);
      juniorFD -= fdAbsorbedM;
    } else if (isFLG && flgBuffer > 0) {
      flgAbsorbedM = Math.min(lossesM, flgBuffer);
      flgBuffer -= flgAbsorbedM;
      flgCalledM += flgAbsorbedM;
      if (flgAbsorbedM > 0) originatorCashflows.push({ month: m, amount: -flgAbsorbedM });
    } else if (isSubNote && juniorTr) {
      jrSubNoteWriteDownM = Math.min(lossesM, juniorTr.notionalM);
      juniorTr.notionalM = Math.max(0, juniorTr.notionalM - jrSubNoteWriteDownM);
    }

    // Residual loss flows through normal P&L (eats into senior/mezz OC cushion).
    const grossCollectionThisMonth = Math.max(0, schedInt + schedPr + prepayM - lossesM);
    // Collection lag: cash from period t arrives in period t + lagMonths.
    collQueue.push(grossCollectionThisMonth);
    const netColl = lagMonths === 0
      ? grossCollectionThisMonth
      : (m > lagMonths ? collQueue[m - 1 - lagMonths] : 0);
    cumLossesM += lossesM;

    let cash = netColl;
    const stepRes = {};
    let trapped = 0;
    let replenish = 0;

    const due = (id) => {
      switch (id) {
        case 'expenses': {
          let t = 0;
          for (const e of expenses) {
            const r = parseFloat(e.rate) || 0;
            switch (e.basis) {
              case 'fixed_per_period': t += r; break;
              case 'pct_pool_pa':      t += poolBalanceM * (r / 100 / 12); break;
              case 'pct_collections':  t += netColl * (r / 100); break;
              case 'pct_notes_pa': {
                const notes = trancheState.filter(x => x.type !== 'Junior' || juniorForm === 'Subordinated Note').reduce((s,x) => s + x.notionalM, 0);
                t += notes * (r / 100 / 12);
                break;
              }
              case 'per_loan': t += pool.loans * r / 1000000; break;
            }
          }
          return t;
        }
        case 'sr_interest': {
          const x = trancheState.find(t=>t.type==='Senior'); if (!x) return 0;
          // Accrue every month, but pay only on payment-frequency months.
          if (m % payEveryNMonths !== 0) return 0;
          return x.notionalM * (x.couponPa/100) * dayCountFactor * (payEveryNMonths / 12);
        }
        case 'mz_interest': {
          const x = trancheState.find(t=>t.type==='Mezzanine'); if (!x) return 0;
          if (m % payEveryNMonths !== 0) return 0;
          return x.notionalM * (x.couponPa/100) * dayCountFactor * (payEveryNMonths / 12);
        }
        case 'sr_principal': {
          const x = trancheState.find(t=>t.type==='Senior'); if (!x) return 0;
          if (x.repayment === 'Bullet') return m === x.tenorMonths ? x.notionalM : 0;
          if (m % payEveryNMonths !== 0) return 0;
          // Periodic amortising chunk based on payment frequency
          const periodsRemaining = Math.max(1, Math.ceil((x.tenorMonths - (m - payEveryNMonths)) / payEveryNMonths));
          return x.notionalM / periodsRemaining;
        }
        case 'mz_principal': {
          const x = trancheState.find(t=>t.type==='Mezzanine'); if (!x) return 0;
          if (x.repayment === 'Bullet') return m === x.tenorMonths ? x.notionalM : 0;
          if (m % payEveryNMonths !== 0) return 0;
          const periodsRemaining = Math.max(1, Math.ceil((x.tenorMonths - (m - payEveryNMonths)) / payEveryNMonths));
          return x.notionalM / periodsRemaining;
        }
        case 'jr_principal': {
          if (juniorForm !== 'Subordinated Note') return 0;
          const x = trancheState.find(t=>t.type==='Junior'); if (!x) return 0;
          if (x.repayment === 'Bullet') return m === x.tenorMonths ? x.notionalM : 0;
          if (m % payEveryNMonths !== 0) return 0;
          const periodsRemaining = Math.max(1, Math.ceil((x.tenorMonths - (m - payEveryNMonths)) / payEveryNMonths));
          return x.notionalM / periodsRemaining;
        }
        case 'reserve_topup': {
          if (!eisEnabled) return 0;
          const target = pool.outstandingM * (reserveFloor / 100);
          return Math.max(0, target - reserveM);
        }
        case 'replenishment': {
          if (!isRevolving) return 0;
          if (replenishmentMode === 'fixed') return replenishmentFixed;
          return schedPr * (replenishmentPct / 100);
        }
        case 'cash_trap': {
          const sr = trancheState.filter(x=>x.type==='Senior').reduce((s,x)=>s+x.notionalM,0);
          const mz = trancheState.filter(x=>x.type==='Mezzanine').reduce((s,x)=>s+x.notionalM,0);
          const oc = (sr + mz) > 0 ? poolBalanceM / (sr + mz) : 999;
          // Activate trap when OC < trigger. Stay active until cured.
          if (oc < ocTrigger) {
            trapActive = true;
            cureStreak = 0;
          } else if (trapActive) {
            if (oc >= cureOcRatio) cureStreak++;
            else cureStreak = 0;
            if (cureStreak >= cureRequired) { trapActive = false; cureStreak = 0; }
          }
          if (trapActive) {
            const cap = pool.outstandingM * ((cashTrap?.reserveCapPct ?? 5) / 100);
            const behaviour = cashTrap?.behaviour || 'Trap to reserve until cured';
            if (behaviour === 'Accelerate senior amortisation') {
              // Divert all available cash to senior principal early paydown.
              return cash;
            }
            if (behaviour === 'Both') {
              // Fill reserve first; remainder available for senior accel later.
              return cash;
            }
            // Default: Trap to reserve until cured.
            return Math.min(cash, Math.max(0, cap - reserveM));
          }
          return 0;
        }
        case 'eis_strip': {
          if (!eisEnabled) return 0;
          // Strip is pool × EIS rate / period, net of period losses.
          const stripGross = poolBalanceM * ((eisRate || 0) / 100 / 12);
          return Math.max(0, stripGross - lossesM);
        }
        case 'residual': return cash;
        default: return 0;
      }
    };

    for (const step of order) {
      if (!step.enabled) continue;
      const amountDue = due(step.id);
      const paid = Math.min(amountDue, cash);
      const shortfall = Math.max(0, amountDue - paid);
      stepRes[step.id] = { due: amountDue, paid, shortfall };
      cash -= paid;
      switch (step.id) {
        case 'expenses': cumServicerM += paid; break;
        case 'sr_interest': { const x = trancheState.find(t=>t.type==='Senior'); if (x) { x.cumIntPaidM += paid; x.cumIntShortM += shortfall; if (paid > 0) x.cashflowsM.push({ month: m, amount: paid }); } break; }
        case 'mz_interest': { const x = trancheState.find(t=>t.type==='Mezzanine'); if (x) { x.cumIntPaidM += paid; x.cumIntShortM += shortfall; if (paid > 0) x.cashflowsM.push({ month: m, amount: paid }); } break; }
        case 'sr_principal': { const x = trancheState.find(t=>t.type==='Senior'); if (x) { x.notionalM = Math.max(0, x.notionalM - paid); x.cumPrPaidM += paid; x.cumPrShortM += shortfall; if (paid > 0) x.cashflowsM.push({ month: m, amount: paid }); } break; }
        case 'mz_principal': { const x = trancheState.find(t=>t.type==='Mezzanine'); if (x) { x.notionalM = Math.max(0, x.notionalM - paid); x.cumPrPaidM += paid; x.cumPrShortM += shortfall; if (paid > 0) x.cashflowsM.push({ month: m, amount: paid }); } break; }
        case 'jr_principal': { const x = trancheState.find(t=>t.type==='Junior'); if (x) { x.notionalM = Math.max(0, x.notionalM - paid); x.cumPrPaidM += paid; x.cumPrShortM += shortfall; if (paid > 0) x.cashflowsM.push({ month: m, amount: paid }); } break; }
        case 'reserve_topup': reserveM += paid; break;
        case 'replenishment': replenish = paid; break;
        case 'cash_trap': {
          if (paid <= 0) break;
          trapEvents++;
          trapped = paid;
          const behaviour = cashTrap?.behaviour || 'Trap to reserve until cured';
          const cap = pool.outstandingM * ((cashTrap?.reserveCapPct ?? 5) / 100);
          if (behaviour === 'Accelerate senior amortisation') {
            // Apply trapped cash to senior principal directly.
            const srTr = trancheState.find(x => x.type === 'Senior');
            if (srTr) {
              const reduce = Math.min(paid, srTr.notionalM);
              srTr.notionalM = Math.max(0, srTr.notionalM - reduce);
              srTr.cumPrPaidM += reduce;
              srAccelM += reduce;
              if (reduce > 0) srTr.cashflowsM.push({ month: m, amount: reduce });
            }
          } else if (behaviour === 'Both') {
            // Fill reserve first up to cap, then accelerate senior with remainder.
            const toReserve = Math.min(paid, Math.max(0, cap - reserveM));
            reserveM += toReserve;
            const toSenior = paid - toReserve;
            if (toSenior > 0) {
              const srTr = trancheState.find(x => x.type === 'Senior');
              if (srTr) {
                const reduce = Math.min(toSenior, srTr.notionalM);
                srTr.notionalM = Math.max(0, srTr.notionalM - reduce);
                srTr.cumPrPaidM += reduce;
                srAccelM += reduce;
                if (reduce > 0) srTr.cashflowsM.push({ month: m, amount: reduce });
              }
            }
          } else {
            // Default: Trap to reserve until cured.
            reserveM += paid;
          }
          break;
        }
        case 'eis_strip': {
          if (paid <= 0) break;
          cumEisM += paid;
          const treatment = eisTreatment || 'Trap into reserve account';
          if (treatment === 'Release to originator periodically') {
            cumOriginatorM += paid;
            originatorCashflows.push({ month: m, amount: paid });
          } else {
            // Trap into reserve until cured / capped.
            reserveM += paid;
          }
          break;
        }
        case 'residual': cumOriginatorM += paid; if (paid > 0) originatorCashflows.push({ month: m, amount: paid }); break;
      }
    }
    const remainingAfter = Math.max(0, poolBalanceM - schedPr - prepayM - lossesM);
    poolBalanceM = Math.max(0, remainingAfter + replenish);
    // Blend ECL: incoming replenishment carries tighter-eligibility ECL.
    if (replenish > 0 && poolBalanceM > 0) {
      const newReplEcl = pool.eclRate * eligibilityFactor;
      effectiveEclRate = (remainingAfter * effectiveEclRate + replenish * newReplEcl) / poolBalanceM;
    }
    const sr = trancheState.filter(x=>x.type==='Senior').reduce((s,x)=>s+x.notionalM,0);
    const mz = trancheState.filter(x=>x.type==='Mezzanine').reduce((s,x)=>s+x.notionalM,0);
    const jr = trancheState.filter(x=>x.type==='Junior').reduce((s,x)=>s+x.notionalM,0);
    const ocRatio = (sr + mz) > 0 ? poolBalanceM / (sr + mz) : null;
    periods.push({
      month: m, isRevolving, poolBalanceM, collectionsM: netColl, lossesM,
      ocRatio, reserveM, srNotionalM: sr, mzNotionalM: mz, jrNotionalM: jr,
      steps: stepRes, residualM: stepRes.residual?.paid || 0, trapped,
      hasShortfall: Object.values(stepRes).some(s => s.shortfall > 0.01),
      srShortfall: (stepRes.sr_interest?.shortfall || 0) + (stepRes.sr_principal?.shortfall || 0),
      mzShortfall: (stepRes.mz_interest?.shortfall || 0) + (stepRes.mz_principal?.shortfall || 0),
      poolEclRate: effectiveEclRate,
    });
    if (trancheState.every(x => x.notionalM < 0.01) && m > 12) break;
  }

  // ─ Cash FD: release residual FD balance back to originator at deal end ─
  if (isCashFD && juniorFD > 0) {
    const releaseMonth = periods.length;
    cumOriginatorM += juniorFD;
    originatorCashflows.push({ month: releaseMonth, amount: juniorFD });
  }

  // Originator: fold in cashflows from EVERY retained tranche.
  // Real-world semantics: originator self-funded the retained slice (so the
  // upfront cash advance above already excludes it) and receives that
  // tranche's coupon + principal each period like any noteholder.
  for (const tx of trancheState) {
    if (!tx.retained) continue;
    // Junior in non-Subordinated-Note forms doesn't produce note cashflows.
    if (tx.type === 'Junior' && juniorForm !== 'Subordinated Note') continue;
    cumOriginatorM += tx.cumIntPaidM + tx.cumPrPaidM;
    for (const cf of tx.cashflowsM) {
      if (cf.month > 0) originatorCashflows.push({ month: cf.month, amount: cf.amount });
    }
  }
  cumOriginatorM += cumServicerM;
  // Add servicer cashflows roughly distributed
  const monthsCount = periods.length;
  for (let i = 0; i < monthsCount; i++) {
    originatorCashflows.push({ month: periods[i].month, amount: cumServicerM / monthsCount });
  }

  return {
    periods, cumLossesM, cumOriginatorM, cumServicerM, trapEvents,
    juniorFDRemainingM: isCashFD ? juniorFD : null,
    flgBufferRemainingM: isFLG ? flgBuffer : null,
    flgCalledM: isFLG ? flgCalledM : 0,
    cumEisM,
    srAccelM,
    cumLossKillSwitchHit,
    eligibilityFactor,
    finalPoolEclRate: effectiveEclRate,
    tranches: trancheState.map(t => ({
      name: t.name, type: t.type, initialM: t.initialM, finalM: t.notionalM,
      cumIntPaidM: t.cumIntPaidM, cumPrPaidM: t.cumPrPaidM,
      cumIntShortM: t.cumIntShortM, cumPrShortM: t.cumPrShortM,
      cashflowsM: t.cashflowsM, retained: t.retained,
      irr: computeIRR(t.cashflowsM),
      worstShortMonth: (() => {
        for (const p of periods) {
          const sId = `${t.type === 'Senior' ? 'sr' : t.type === 'Mezzanine' ? 'mz' : 'jr'}_interest`;
          const pId = `${t.type === 'Senior' ? 'sr' : t.type === 'Mezzanine' ? 'mz' : 'jr'}_principal`;
          if ((p.steps[sId]?.shortfall > 0.01) || (p.steps[pId]?.shortfall > 0.01)) return p.month;
        }
        return null;
      })(),
    })),
    originatorCashflows,
    originatorIRR: computeIRR(originatorCashflows),
  };
}

// ============ Term Loan computation engine ============
function runTermLoanEngine(cfg) {
  const {
    pool, loanAmountM, advanceRate, couponPa, tenorMonths, repaymentType,
    acrFloor, costOfFundsPa,
    chargeType = 'fixed',
    acrBreachAction = 'Cash sweep',
    curePeriodDays = 30,
    originationFee = 0,
    prepaymentPenalty = 0,
    dayCount = 'Act/365',
    repaymentFrequency = 'Monthly',
    eligibilityRules,
    lossMult = 1.0, cprPct = 0, haircutBps = 0, timing = 'Uniform',
    timingPivotMonth = 12,
    shockMonth = null, shockPct = 0,
  } = cfg;
  // Day count: Act/360 and 30/360 accrue ~1.39% more interest per period.
  const dayCountFactor = dayCount === 'Act/360' || dayCount === '30/360' ? 365 / 360 : 1.0;
  // Payment frequency: tranches accrue monthly but pay only on these months.
  const paymentsPerYear = repaymentFrequency === 'Quarterly' ? 4 : repaymentFrequency === 'Annual' ? 1 : 12;
  const payEveryNMonths = 12 / paymentsPerYear;
  // Floating charge: replenishment quality factor (similar to securitisation).
  const eligibilityFactor = chargeType === 'floating'
    ? computeEligibilityFactor(eligibilityRules)
    : 1.0;
  let effectiveEclRate = pool.eclRate;
  const monthlyCPR = cprPct > 0 ? (1 - Math.pow(1 - cprPct / 100, 1/12)) : 0;
  // haircutBps reduces WAC.
  const haircut = 1 - (haircutBps / 10000);
  const poolMonthlyYield = (pool.wacAnnual / 100 / 12) * haircut * dayCountFactor;
  const loanMonthlyRate = (couponPa / 100 / 12) * dayCountFactor;
  let loanBalanceM = loanAmountM;
  let poolBalanceM = pool.outstandingM;
  // Origination fee: reduces day-0 lender cashflow (deducted at disbursement).
  const originationFeeM = loanAmountM * (originationFee / 100);
  const lenderCashflows = [{ month: 0, amount: -loanAmountM + originationFeeM }];
  const periods = [];
  let acrBreaches = 0;
  let consecutiveBreaches = 0;
  const curePeriodMonths = Math.max(1, Math.ceil(curePeriodDays / 30));
  let cumPoolLossesM = 0;
  let cumPrepayPenaltyM = 0;
  let defaultTriggered = false;
  let defaultMonth = null;
  for (let m = 1; m <= tenorMonths + 1; m++) {
    if (defaultTriggered) break;
    const opening = loanBalanceM;
    let interestM, principalM, prepayPenaltyM = 0;
    const isPayMonth = m % payEveryNMonths === 0 || m === tenorMonths;
    if (repaymentType === 'Bullet') {
      interestM = isPayMonth ? opening * loanMonthlyRate * payEveryNMonths : 0;
      principalM = m === tenorMonths ? opening : 0;
    } else if (repaymentType === 'Equal P+I') {
      const r = loanMonthlyRate;
      const n = tenorMonths;
      const emi = loanAmountM * r * Math.pow(1+r, n) / (Math.pow(1+r, n) - 1);
      interestM = isPayMonth ? opening * r * payEveryNMonths : 0;
      const scheduledPrM = isPayMonth ? Math.min(opening, emi * payEveryNMonths - interestM) : 0;
      principalM = scheduledPrM;
    } else {
      // Equal principal + interest
      principalM = isPayMonth ? loanAmountM / tenorMonths * payEveryNMonths : 0;
      interestM = isPayMonth ? opening * loanMonthlyRate * payEveryNMonths : 0;
    }

    // Pool evolves under losses
    let timingF = 1.0;
    if (timing === 'Front') timingF = m <= timingPivotMonth ? 1.6 : 0.4;
    else if (timing === 'Back') timingF = m <= timingPivotMonth ? 0.4 : 1.6;
    const periodEclRate = (effectiveEclRate / 100) / 12 * lossMult;
    let poolLossesM = poolBalanceM * periodEclRate * timingF;
    if (shockMonth && m === shockMonth) poolLossesM += poolBalanceM * (shockPct / 100);
    let poolPrepayM = poolBalanceM * monthlyCPR;
    // Prepay penalty: lender keeps a slice of every prepayment (% of prepay).
    if (poolPrepayM > 0 && prepaymentPenalty > 0) {
      prepayPenaltyM = poolPrepayM * (prepaymentPenalty / 100);
      cumPrepayPenaltyM += prepayPenaltyM;
    }
    const monthsLeft = Math.max(1, pool.tenorMonthsAvg - m + 1);
    let poolPrincipalM = poolBalanceM / monthsLeft;
    cumPoolLossesM += poolLossesM;

    // ACR breach handling
    const closingPre = Math.max(0, opening - principalM);
    const poolAfterPre = Math.max(0, poolBalanceM - poolPrincipalM - poolPrepayM - poolLossesM);
    const acrPre = closingPre > 0 ? poolAfterPre / closingPre : null;
    const breachPre = acrPre != null && acrPre < acrFloor;

    let sweepExtraM = 0;
    let borrowerTopUpM = 0;
    if (breachPre) {
      acrBreaches++;
      consecutiveBreaches++;
      if (acrBreachAction === 'Cash sweep') {
        // Divert pool collections to early loan paydown until ACR cured.
        sweepExtraM = Math.min(poolAfterPre - acrFloor * closingPre, poolAfterPre);
        sweepExtraM = Math.max(0, sweepExtraM);
      } else if (acrBreachAction === 'Borrower top-up cash' || acrBreachAction === 'Borrower top-up receivables') {
        // Borrower restores ACR — synthetic top-up to pool.
        borrowerTopUpM = Math.max(0, acrFloor * closingPre - poolAfterPre);
      } else if (acrBreachAction === 'Default trigger') {
        if (consecutiveBreaches >= curePeriodMonths) {
          // Lender takes pool collateral, recovers what's possible.
          defaultTriggered = true;
          defaultMonth = m;
        }
      }
    } else {
      consecutiveBreaches = 0;
    }

    // Apply breach effect to balances.
    let principalEffective = principalM + sweepExtraM;
    principalEffective = Math.min(opening, principalEffective);
    const closing = Math.max(0, opening - principalEffective);
    poolBalanceM = Math.max(0, poolAfterPre - sweepExtraM + borrowerTopUpM);
    // Floating charge replenishment: tighter eligibility blends in lower ECL.
    if (chargeType === 'floating' && poolPrincipalM > 0 && poolBalanceM > 0) {
      const replenishedNow = poolPrincipalM * 0.5; // mock — 50% of run-off replenished
      const remainingAfter = poolBalanceM - replenishedNow;
      const newReplEcl = pool.eclRate * eligibilityFactor;
      effectiveEclRate = (remainingAfter * effectiveEclRate + replenishedNow * newReplEcl) / Math.max(1, poolBalanceM);
    }

    const acr = closing > 0 ? poolBalanceM / closing : null;
    const acrBreach = acr != null && acr < acrFloor;
    // Lender receives interest + principal + prepay penalty.
    let lenderCashM = interestM + principalEffective + prepayPenaltyM;
    if (defaultTriggered) {
      // On default: lender takes pool collateral up to outstanding loan.
      const recovery = Math.min(closing, poolBalanceM);
      lenderCashM += recovery;
    }
    lenderCashflows.push({ month: m, amount: lenderCashM });
    periods.push({
      month: m, opening, interestM, principalM: principalEffective,
      closing, poolBalanceM, acr, acrBreach, sweepExtraM, borrowerTopUpM, prepayPenaltyM,
      defaultTriggered, effectiveEclRate,
    });
    if (closing < 0.01) break;
  }
  return {
    periods,
    lenderIRR: computeIRR(lenderCashflows),
    lenderNPV: computeNPV(lenderCashflows, costOfFundsPa),
    cumPoolLossesM,
    cumPrepayPenaltyM,
    acrBreaches,
    consecutiveBreaches,
    defaultTriggered,
    defaultMonth,
    eligibilityFactor,
    finalPoolEclRate: effectiveEclRate,
    worstACR: periods.reduce((min, p) => p.acr != null ? Math.min(min, p.acr) : min, 999),
    cashflows: lenderCashflows,
  };
}

// ============ Capital Stack stacked-bar ============
// Horizontal bar showing tranche shares + OC% as a quick read of the structure.
// Light institutional palette — all four tranche tones in the same lightness
// band so the bar reads as a balanced composition, not a contrast war.
const TRANCHE_TONES = {
  Senior:    { bg: 'oklch(0.56 0.08 250)',  fg: '#fff' },   // muted slate-blue
  Mezzanine: { bg: 'oklch(0.72 0.13 75)',   fg: '#fff' },   // soft amber
  Junior:    { bg: 'oklch(0.68 0.14 40)',   fg: '#fff' },   // warm coral
  Custom:    { bg: 'oklch(0.62 0.03 250)',  fg: '#fff' },   // grey-slate
  OC:        { bg: 'oklch(0.68 0.10 155)',  fg: '#fff' },   // sage green
};
const CapitalStack = ({ tranches, ocPct, poolM, currency }) => {
  const segs = [
    ...tranches.map(t => ({ key: t.id, label: t.name, type: t.type, pct: parseFloat(t.sizePct) || 0 })),
    { key: 'oc', label: 'OC', type: 'OC', pct: ocPct },
  ].filter(s => s.pct > 0);
  const total = segs.reduce((s, x) => s + x.pct, 0) || 100;
  return (
    <div className="capital-stack">
      <div className="capital-stack__bar">
        {segs.map(s => {
          const tone = TRANCHE_TONES[s.type] || TRANCHE_TONES.Custom;
          const w = (s.pct / total) * 100;
          return (
            <div
              key={s.key}
              className="capital-stack__seg"
              style={{ width: `${w}%`, background: tone.bg, color: tone.fg }}
              title={`${s.label} · ${s.pct.toFixed(1)}% · ${formatMoney(poolM * s.pct / 100, currency)}`}
            >
              {w >= 8 && <span className="capital-stack__seg-pct">{s.pct.toFixed(1)}%</span>}
            </div>
          );
        })}
      </div>
      <div className="capital-stack__legend">
        {segs.map(s => {
          const tone = TRANCHE_TONES[s.type] || TRANCHE_TONES.Custom;
          return (
            <div key={s.key} className="capital-stack__legend-item">
              <span className="capital-stack__swatch" style={{ background: tone.bg }} />
              <span className="capital-stack__legend-label">{s.label}</span>
              <span className="capital-stack__legend-meta">{formatMoney(poolM * s.pct / 100, currency)} · {s.pct.toFixed(1)}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============ Pool Rule Builder (shared with Pool Workbench) ============
// Wraps the workbench's RuleGroup so revolving replenishment + term-loan
// floating charge present the same UX as approved-pool eligibility rules:
// editable group name/code, per-condition AND/OR connectors, between-group
// connectors, and an empty-state callout.
const flatRulesToGroups = (rules) => {
  if (!rules || rules.length === 0) {
    return [{ id: 'g0', name: 'Eligibility', code: 'GRP-01', conditions: [], nextConnector: 'AND' }];
  }
  // Detect already-group-shaped data (idempotent)
  if (rules[0] && Array.isArray(rules[0].conditions)) return rules;
  return [{
    id: 'g0',
    name: 'Eligibility',
    code: 'GRP-01',
    conditions: rules.map((r, i) => ({
      id: i + 1,
      field: r.field,
      op: r.op,
      value: r.value,
      connector: 'AND',
    })),
    nextConnector: 'AND',
  }];
};

const PoolRuleBuilder = ({ groups, onChange, fields }) => {
  const RG = window.RuleGroup;
  if (!RG) return <div className="muted">Rule builder unavailable.</div>;
  const updateGroup = (i, updated) => onChange(groups.map((g, j) => j === i ? updated : g));
  const removeGroup = (i) => onChange(groups.length > 1 ? groups.filter((_, j) => j !== i) : groups);
  const addGroup = () => onChange([...groups, {
    id: Date.now() + Math.random(),
    name: `Filter group ${groups.length + 1}`,
    code: `GRP-${String(groups.length + 1).padStart(2, '0')}`,
    conditions: [],
    nextConnector: 'AND',
  }]);
  const setNextConnector = (i, v) => updateGroup(i, { ...groups[i], nextConnector: v });
  const isEmpty = groups.every(g => !g.conditions || g.conditions.length === 0);
  return (
    <div className="rule-builder">
      {isEmpty && <div className="muted" style={{ marginBottom: 8 }}>No rules. The full pool is eligible.</div>}
      {groups.map((g, i) => (
        <RG
          key={g.id}
          group={g}
          fields={fields}
          groupIndex={i}
          isOnly={groups.length === 1}
          isLast={i === groups.length - 1}
          onUpdate={updated => updateGroup(i, updated)}
          onRemove={() => removeGroup(i)}
          onNextConnectorChange={v => setNextConnector(i, v)}
        />
      ))}
      <button className="tt-add-row" type="button" onClick={addGroup}>+ Add filter group</button>
    </div>
  );
};

// ============ Originator hero card (read-only) ============
// Subtle vertical green accent bar + 6-metric row, "Approved & locked" pill.
const PoolSummaryHeader = ({ pool, currency, deal }) => {
  const isLocked = !!(deal && deal.poolId);
  return (
    <div className="pool-hero">
      <div className="pool-hero__top">
        <div>
          <div className="pool-hero__eyebrow">Originator</div>
          <div className="pool-hero__name">{deal?.originator || 'Pool'}</div>
          <div className="pool-hero__meta">
            {isLocked
              ? <strong className="pool-hero__id">{deal.poolId}</strong>
              : <span>Pool draft v{deal?.version}</span>}
            <span className="pool-hero__meta-dot">·</span>
            <span>Approved by <strong>{deal?.savedBy}</strong></span>
            <span className="pool-hero__meta-dot">·</span>
            <span>{deal?.savedAt}</span>
          </div>
        </div>
        <span className={`pool-hero__status pool-hero__status--${isLocked ? 'ok' : 'draft'}`}>
          <span className="pool-hero__status-dot" />
          {isLocked ? 'Approved & locked' : 'Draft'}
        </span>
      </div>
      <div className="pool-hero__metrics">
        <div className="pool-hero__m">
          <div className="pool-hero__m-lbl">Pool outstanding</div>
          <div className="pool-hero__m-val">{formatMoney(pool.outstandingM, currency)}</div>
          <div className="pool-hero__m-sub">across pool</div>
        </div>
        <div className="pool-hero__m">
          <div className="pool-hero__m-lbl">Loans in pool</div>
          <div className="pool-hero__m-val">{pool.loans.toLocaleString()}</div>
          <div className="pool-hero__m-sub">active obligors</div>
        </div>
        <div className="pool-hero__m pool-hero__m--sm">
          <div className="pool-hero__m-lbl">WAC</div>
          <div className="pool-hero__m-val">{pool.wacAnnual.toFixed(2)}%</div>
          <div className="pool-hero__m-sub">p.a.</div>
        </div>
        <div className="pool-hero__m pool-hero__m--sm">
          <div className="pool-hero__m-lbl">ECL rate</div>
          <div className="pool-hero__m-val">{pool.eclRate.toFixed(2)}%</div>
          <div className="pool-hero__m-sub">M2-A8 locked</div>
        </div>
        <div className="pool-hero__m pool-hero__m--sm">
          <div className="pool-hero__m-lbl">WA tenor</div>
          <div className="pool-hero__m-val">{pool.tenorMonthsAvg.toFixed(1)}<span className="pool-hero__m-unit">m</span></div>
          <div className="pool-hero__m-sub">remaining</div>
        </div>
        <div className="pool-hero__m pool-hero__m--sm">
          <div className="pool-hero__m-lbl">PAR 30 / 90</div>
          <div className="pool-hero__m-val">{pool.par30}<span className="pool-hero__m-unit">%</span></div>
          <div className="pool-hero__m-sub">vs {pool.par90}% PAR90</div>
        </div>
      </div>
    </div>
  );
};

// ============ Main Structuring component ============
const Structuring = ({ currency = 'KES' }) => {
  const rawPartC = DATA.partC;
  // Pool selection — multiple pools can be finalised from a loan tape; the
  // workbench starts by picking which one to structure.
  const [selectedPoolId, setSelectedPoolId] = React.useState(rawPartC.availablePools[0].id);
  const [poolPickerOpen, setPoolPickerOpen] = React.useState(false);
  const selectedPool = rawPartC.availablePools.find(p => p.id === selectedPoolId) || rawPartC.pool;
  // Rebind partC so all downstream screens see the selected pool through partC.pool
  const partC = { ...rawPartC, pool: selectedPool };
  const [screen, setScreen] = React.useState('deal-type');
  const [dealType, setDealType] = React.useState(null);
  const [locked, setLocked] = React.useState(false);

  // M2-C1 Tranche state
  const [tranches, setTranches] = React.useState(partC.defaultTranches.map(t => ({ ...t })));
  const [ocPct, setOcPct] = React.useState(partC.defaultOcPct);
  const [ocTrigger, setOcTrigger] = React.useState(partC.defaultOcTrigger);
  const [juniorForm, setJuniorForm] = React.useState(partC.defaultJuniorForm);
  const [eisEnabled, setEisEnabled] = React.useState(partC.defaultEisEnabled);
  const [eisRate, setEisRate] = React.useState(2.0);
  const [eisTreatment, setEisTreatment] = React.useState('Trap into reserve account');
  const [reserveFloor, setReserveFloor] = React.useState(partC.defaultReserveFloor);
  // Initial reserve funding — originator posts this at deal close (Option A).
  // Defaults to reserveFloor so the reserve starts at target.
  const [initialReservePct, setInitialReservePct] = React.useState(partC.defaultReserveFloor);

  // M2-C2 Waterfall state
  const [structureMode, setStructureMode] = React.useState('static');
  const [revolving, setRevolving] = React.useState({ ...partC.defaultRevolving });
  const [eligibilityRules, setEligibilityRules] = React.useState(() => flatRulesToGroups(partC.approvedPoolFilters));
  const [conventions, setConventions] = React.useState({ ...partC.defaultConventions });
  const [expenses, setExpenses] = React.useState(partC.defaultExpenses.map(e => ({ ...e })));
  const [priorityRev, setPriorityRev] = React.useState(partC.defaultRevolvingPriority.map(s => ({ ...s })));
  const [priorityAmort, setPriorityAmort] = React.useState(partC.defaultAmortisingPriority.map(s => ({ ...s })));
  const [activePrioTab, setActivePrioTab] = React.useState('amortising');
  const [cashTrap, setCashTrap] = React.useState({ ...partC.defaultCashTrap });

  // M2-C3 Scenarios
  const [scenarios, setScenarios] = React.useState(partC.scenarioPresets.map(s => ({ ...s })));
  const [activeScenarioId, setActiveScenarioId] = React.useState('base');
  const [showCustomPanel, setShowCustomPanel] = React.useState(false);
  const [showCompare, setShowCompare] = React.useState(false);
  const [compareSelection, setCompareSelection] = React.useState(['base', 'mild', 'severe']);
  const [costOfFundsPa, setCostOfFundsPa] = React.useState(8.0);
  const [toast, setToast] = React.useState(null);

  // M2-C7 Term Loan state
  const [chargeType, setChargeType] = React.useState(null);
  const [floatingRules, setFloatingRules] = React.useState(() => flatRulesToGroups(partC.approvedPoolFilters));
  const [termLoan, setTermLoan] = React.useState({ ...partC.defaultTermLoan });

  const filterFields = DATA.partB.filterFields;

  // Derived: total tranche size + OC%
  const totalAlloc = tranches.reduce((s, t) => s + (parseFloat(t.sizePct) || 0), 0) + (parseFloat(ocPct) || 0);
  const allocOK = Math.abs(totalAlloc - 100) < 0.01;
  const weightedCoupon = tranches.filter(t => t.type !== 'Junior' || juniorForm === 'Subordinated Note').reduce((s, t) => s + (t.sizePct/100) * (t.couponPa/100), 0) /
    Math.max(0.001, tranches.filter(t => t.type !== 'Junior' || juniorForm === 'Subordinated Note').reduce((s, t) => s + (t.sizePct/100), 0));
  const spreadOverWAC = partC.pool.wacAnnual - weightedCoupon * 100;

  // Show analyst the current eligibility-rule tightness as a single factor.
  const eligibilityFactorPreview = computeEligibilityFactor(eligibilityRules);

  // Run engine for active scenario
  const buildEngineConfig = (scenarioOverlay = {}) => {
    return {
      pool: partC.pool,
      tranches,
      ocPct, ocTrigger, juniorForm,
      eisEnabled, eisRate, eisTreatment, reserveFloor, initialReservePct,
      expenses, priorityRevolving: priorityRev, priorityAmortising: priorityAmort,
      structureMode,
      revolvingStart: revolving.startMonth, revolvingEnd: revolving.endMonth,
      replenishmentMode: revolving.replenishmentMode,
      replenishmentPct: revolving.replenishmentPct,
      replenishmentFixed: revolving.replenishmentFixed,
      cashTrap,
      conventions,
      eligibilityRules,
      ...scenarioOverlay,
    };
  };
  const activeScenario = scenarios.find(s => s.id === activeScenarioId) || scenarios[0];
  const engineByScenario = React.useMemo(() => {
    const out = {};
    for (const s of scenarios) {
      out[s.id] = runWaterfallEngine(buildEngineConfig({
        lossMult: s.lossMult, cprPct: s.cprPct, haircutBps: s.haircutBps,
        timing: s.timing, timingPivotMonth: s.timingPivotMonth,
        shockMonth: s.shockMonth, shockPct: s.shockPct,
      }));
    }
    return out;
  }, [scenarios, tranches, ocPct, ocTrigger, juniorForm, eisEnabled, eisRate, eisTreatment, reserveFloor, initialReservePct, expenses, priorityRev, priorityAmort, structureMode, revolving, cashTrap, conventions, eligibilityRules]);
  const activeEngine = engineByScenario[activeScenarioId];

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(null), 1800); };

  // ============ Lock banner ============
  const renderLockBanner = () => locked ? (
    <div className="struct-lock-banner">
      <Icon name="lock" size={14} />
      <span>Structure locked. Sections are read-only.</span>
      <button className="tt-add-row" onClick={() => setLocked(false)}>Unlock</button>
    </div>
  ) : null;

  // ============ Progress strip ============
  const screenLabel = (s) => ({
    'deal-type': 'Deal Type',
    'structure': 'Structure',
    'economics': 'Cashflow & Economics',
    'term-loan': 'Term Loan Structure',
  })[s];
  const renderProgress = () => {
    const flow = dealType === 'term-loan'
      ? ['deal-type', 'term-loan']
      : ['deal-type', 'structure', 'economics'];
    const idx = flow.indexOf(screen);
    // Hide the strip entirely on the deal-type screen — it's noise when nothing's chosen yet.
    if (screen === 'deal-type') return null;
    return (
      <div className="struct-progress">
        {flow.map((s, i) => (
          <React.Fragment key={s}>
            <button
              className={`struct-progress__step ${i === idx ? 'is-active' : ''} ${i < idx ? 'is-done' : ''}`}
              disabled={i > idx}
              onClick={() => i <= idx && setScreen(s)}>
              <span className="struct-progress__num">{i + 1}</span>
              <span>{screenLabel(s)}</span>
            </button>
            {i < flow.length - 1 && <span className="struct-progress__sep">›</span>}
          </React.Fragment>
        ))}
      </div>
    );
  };

  // ============ Screen renderers (real components for hook safety) ============
  let body = null;
  if (screen === 'deal-type') body = <DealTypeScreen
    partC={partC}
    dealType={dealType}
    setDealType={setDealType}
    currency={currency}
    selectedPoolId={selectedPoolId}
    onSelectPool={setSelectedPoolId}
    onProceed={() => {
      if (dealType === 'securitisation') setScreen('structure');
      else if (dealType === 'term-loan') setScreen('term-loan');
    }}
  />;
  else if (screen === 'structure') body = <StructureScreen
    partC={partC} currency={currency} locked={locked}
    tranches={tranches} setTranches={setTranches} ocPct={ocPct} setOcPct={setOcPct} ocTrigger={ocTrigger} setOcTrigger={setOcTrigger}
    juniorForm={juniorForm} setJuniorForm={setJuniorForm} eisEnabled={eisEnabled} setEisEnabled={setEisEnabled} eisRate={eisRate} setEisRate={setEisRate}
    eisTreatment={eisTreatment} setEisTreatment={setEisTreatment} reserveFloor={reserveFloor} setReserveFloor={setReserveFloor}
    initialReservePct={initialReservePct} setInitialReservePct={setInitialReservePct}
    totalAlloc={totalAlloc} allocOK={allocOK} weightedCoupon={weightedCoupon} spreadOverWAC={spreadOverWAC}
    engine={engineByScenario.base}
    structureMode={structureMode} setStructureMode={setStructureMode} revolving={revolving} setRevolving={setRevolving}
    eligibilityRules={eligibilityRules} setEligibilityRules={setEligibilityRules} filterFields={filterFields}
    eligibilityFactorPreview={eligibilityFactorPreview}
    conventions={conventions} setConventions={setConventions} expenses={expenses} setExpenses={setExpenses}
    priorityRev={priorityRev} setPriorityRev={setPriorityRev} priorityAmort={priorityAmort} setPriorityAmort={setPriorityAmort}
    activePrioTab={activePrioTab} setActivePrioTab={setActivePrioTab} cashTrap={cashTrap} setCashTrap={setCashTrap}
    onBack={() => setScreen('deal-type')}
    onContinue={() => setScreen('economics')}
  />;
  else if (screen === 'economics') body = <EconomicsScreen
    partC={partC} currency={currency} locked={locked} scenarios={scenarios} setScenarios={setScenarios} activeScenarioId={activeScenarioId} setActiveScenarioId={setActiveScenarioId}
    showCustomPanel={showCustomPanel} setShowCustomPanel={setShowCustomPanel} showCompare={showCompare} setShowCompare={setShowCompare}
    compareSelection={compareSelection} setCompareSelection={setCompareSelection}
    engineByScenario={engineByScenario} activeEngine={activeEngine} activeScenario={activeScenario}
    costOfFundsPa={costOfFundsPa} setCostOfFundsPa={setCostOfFundsPa}
    tranches={tranches} ocPct={ocPct} juniorForm={juniorForm} eisRate={eisRate} reserveFloor={reserveFloor} ocTrigger={ocTrigger}
    pool={partC.pool} weightedCoupon={weightedCoupon} spreadOverWAC={spreadOverWAC}
    buildEngineConfig={buildEngineConfig}
    onLock={() => { setLocked(true); showToast('Structure locked'); }}
    onCopyKPIs={() => {
      const e = engineByScenario.base;
      const sr = e.tranches.find(t => t.type === 'Senior');
      const md = `| Metric | Value |\n|---|---|\n| Senior advance rate | ${(100 - ocPct).toFixed(1)}% |\n| Senior credit enhancement | ${(ocPct + 5).toFixed(1)}% |\n| Senior target coupon | ${tranches.find(t=>t.type==='Senior')?.couponPa.toFixed(2)}% |\n| Senior projected XIRR (base) | ${sr?.irr ? (sr.irr*100).toFixed(2) + '%' : '—'} |\n| Originator IRR (base) | ${e.originatorIRR ? (e.originatorIRR*100).toFixed(2) + '%' : '—'} |\n| Pool WAC | ${partC.pool.wacAnnual.toFixed(2)}% p.a. |\n| Spread over WAC | ${spreadOverWAC.toFixed(2)}% |\n| Cumulative pool losses (base) | ${formatMoney(e.cumLossesM, currency)} |\n| Cash trap events (base) | ${e.trapEvents} |`;
      navigator.clipboard.writeText(md).then(() => showToast('✓ Copied to clipboard'));
    }}
    onBack={() => setScreen('structure')}
    showToast={showToast}
  />;
  else if (screen === 'term-loan') body = <TermLoanScreen
    partC={partC} currency={currency} locked={locked}
    chargeType={chargeType} setChargeType={setChargeType} floatingRules={floatingRules} setFloatingRules={setFloatingRules} filterFields={filterFields}
    termLoan={termLoan} setTermLoan={setTermLoan}
    onBack={() => setScreen('deal-type')}
    onLock={() => { setLocked(true); showToast('Term Loan locked'); }}
    showToast={showToast}
  />;

  const dealMeta = { ...DATA.deal, poolId: selectedPoolId, savedAt: selectedPool.finalisedAt, savedBy: selectedPool.finalisedBy };
  return (
    <div className="struct">
      {renderLockBanner()}
      <PoolSummaryHeader pool={partC.pool} currency={currency} deal={dealMeta} />
      {renderProgress()}
      {body}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
};

// ============ Pool picker panel ============
function PoolPicker({ pools, selectedId, onSelect, currency }) {
  const sel = pools.find(p => p.id === selectedId);
  return (
    <section className="dt-section">
      <header className="dt-section__head">
        <h2 className="dt-section__title">Pool to structure</h2>
        <p className="dt-section__sub">{pools.length} approved pools available from this loan tape. Pick one — the rest of the workbench computes against this pool.</p>
      </header>
      <div className="dt-pools">
        {pools.map(p => {
          const isSel = p.id === selectedId;
          return (
            <label key={p.id} className={`dt-pool ${isSel ? 'dt-pool--selected' : ''}`}>
              <input type="radio" name="pool-pick" checked={isSel} onChange={() => onSelect(p.id)} />
              <span className="dt-radio" aria-hidden="true" />
              <div className="dt-pool__main">
                <div className="dt-pool__name">{p.label}</div>
                <div className="dt-pool__meta">
                  <span>{p.id}</span>
                  <span className="dt-pool__meta-dot">·</span>
                  <span>Approved {p.finalisedAt}</span>
                </div>
              </div>
              <div className="dt-ms">
                <div className="dt-ms__val">{formatMoney(p.outstandingM, currency)}</div>
                <div className="dt-ms__lbl">Outstanding</div>
              </div>
              <div className="dt-ms">
                <div className="dt-ms__val">{p.loans.toLocaleString()}</div>
                <div className="dt-ms__lbl">Loans</div>
              </div>
              <div className="dt-ms">
                <div className="dt-ms__val">{p.eclRate.toFixed(2)}%</div>
                <div className="dt-ms__lbl">ECL</div>
              </div>
              <div className="dt-ms">
                <div className="dt-ms__val">{p.wacAnnual.toFixed(2)}%</div>
                <div className="dt-ms__lbl">WAC</div>
              </div>
            </label>
          );
        })}
      </div>
      {sel && (
        <div className="dt-compare">
          <span className="dt-compare__icon">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.3"/><path d="M7 4v3.5l2 1.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
          </span>
          <span>Selected: <strong>{sel.label}</strong> — {formatMoney(sel.outstandingM, currency)} across {sel.loans.toLocaleString()} loans, ECL {sel.eclRate.toFixed(2)}%, WAC {sel.wacAnnual.toFixed(2)}%.</span>
        </div>
      )}
    </section>
  );
}

// ============ Screen: Deal Type (M2-C0) ============
function DealTypeScreen({ partC, dealType, setDealType, currency, selectedPoolId, onSelectPool, onProceed }) {
  const taglines = {
    securitisation: 'Pool transferred to an SPV; tranched into Senior, Mezz and Junior notes.',
    'term-loan': 'Single loan advanced against the pool as collateral.',
  };
  const nextHints = {
    securitisation: <>Next: <strong>Tranche configuration</strong> — Senior / Mezz / Junior sizing, coupons & OC parameters.</>,
    'term-loan': <>Next: <strong>Term loan structure</strong> — loan amount, advance rate, coupon, tenor & ACR floor.</>,
  };
  const selDt = dealType ? partC.dealTypes.find(d => d.id === dealType) : null;
  return (
    <div className="deal-type-screen">
      <PoolPicker
        pools={partC.availablePools}
        selectedId={selectedPoolId}
        onSelect={onSelectPool}
        currency={currency}
      />
      <section className="dt-section">
        <header className="dt-section__head">
          <h2 className="dt-section__title">Deal type</h2>
          <p className="dt-section__sub">Pick how this transaction is structured. Configuration options on the next screens depend on this choice.</p>
        </header>
        <div className="dt-types">
          {partC.dealTypes.map(dt => {
            const isSel = dealType === dt.id;
            return (
              <label key={dt.id} className={`dt-type ${isSel ? 'dt-type--selected' : ''}`}>
                <input type="radio" name="deal-type" checked={isSel} onChange={() => setDealType(dt.id)} />
                <span className="dt-radio" aria-hidden="true" />
                <div className="dt-type__body">
                  <div className="dt-type__title">{dt.label}</div>
                  <div className="dt-type__desc">{taglines[dt.id] || dt.description}</div>
                </div>
              </label>
            );
          })}
        </div>
        <div className="dt-footer">
          <div className="dt-footer__hint">
            {selDt ? nextHints[selDt.id] : 'Pick a deal type to continue.'}
          </div>
          <div className="dt-footer__right">
            <button className="dt-btn dt-btn--primary" disabled={!dealType} onClick={onProceed}>
              <span>Continue{selDt ? ` to ${selDt.label}` : ''}</span>
              <span className="dt-btn__arrow">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2.5 7h9m0 0L8 3.5M11.5 7L8 10.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

// ============ Screen: Structure — Tranche + Waterfall merged ============
function StructureScreen(props) {
  const {
    partC, currency, locked,
    tranches, setTranches, ocPct, setOcPct, ocTrigger, setOcTrigger,
    juniorForm, setJuniorForm, eisEnabled, setEisEnabled, eisRate, setEisRate,
    eisTreatment, setEisTreatment, reserveFloor, setReserveFloor,
    initialReservePct, setInitialReservePct,
    totalAlloc, allocOK, weightedCoupon, spreadOverWAC,
    engine,
    structureMode, setStructureMode, revolving, setRevolving,
    eligibilityRules, setEligibilityRules, filterFields, eligibilityFactorPreview = 1.0,
    conventions, setConventions, expenses, setExpenses,
    priorityRev, setPriorityRev, priorityAmort, setPriorityAmort,
    activePrioTab, setActivePrioTab, cashTrap, setCashTrap,
    onBack, onContinue,
  } = props;
  const ro = locked;
  const updateT = (i, patch) => setTranches(tranches.map((t, j) => i === j ? { ...t, ...patch } : t));
  const removeT = (i) => tranches.length > 1 && setTranches(tranches.filter((_, j) => j !== i));
  const addT = () => tranches.length < 5 && setTranches([...tranches, { id: 'cu' + Date.now(), name: 'Custom', type: 'Custom', sizePct: 0, couponPa: 12, tenorMonths: 24, repayment: 'Amortising', retained: false }]);
  const moveT = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= tranches.length) return;
    const next = [...tranches];
    [next[i], next[j]] = [next[j], next[i]];
    setTranches(next);
  };
  const totalNotesM = tranches.filter(t => t.type !== 'Junior' || juniorForm === 'Subordinated Note').reduce((s, t) => s + partC.pool.outstandingM * (t.sizePct/100), 0);
  const juniorBufferM = tranches.filter(t => t.type === 'Junior').reduce((s, t) => s + partC.pool.outstandingM * (t.sizePct/100), 0);
  const advanceRate = 100 - parseFloat(ocPct || 0);
  const spreadNegative = spreadOverWAC < 0;

  // Expense helpers
  const updateE = (i, patch) => setExpenses(expenses.map((e, j) => i === j ? { ...e, ...patch } : e));
  const removeE = (i) => setExpenses(expenses.filter((_, j) => j !== i));
  const addE = () => setExpenses([...expenses, { id: 'e' + Date.now(), name: 'New expense', basis: 'fixed_per_period', rate: 1.0 }]);
  const moveE = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= expenses.length) return;
    const next = [...expenses];
    [next[i], next[j]] = [next[j], next[i]];
    setExpenses(next);
  };
  const expensesEstM = expenses.reduce((s, e) => {
    const r = parseFloat(e.rate) || 0;
    switch (e.basis) {
      case 'fixed_per_period': return s + r;
      case 'pct_pool_pa': return s + partC.pool.outstandingM * (r / 100 / 12);
      case 'pct_collections': return s + (partC.pool.outstandingM * (partC.pool.wacAnnual / 100 / 12)) * (r / 100);
      case 'pct_notes_pa': return s + (partC.pool.outstandingM * 0.88) * (r / 100 / 12);
      case 'per_loan': return s + (partC.pool.loans * r / 1000000);
      default: return s;
    }
  }, 0);

  // Waterfall drag-drop with structural constraints. Real-world deals have
  // a fixed seniority order between certain steps — junior can never sit
  // above senior, expenses must be first, residual must be last. We block
  // illegal moves and surface a toast explaining why.
  // Pairs are "A must come before B" — order matters in the WATERFALL.
  const ORDER_CONSTRAINTS = [
    ['expenses',      'sr_interest'],   // expenses first
    ['expenses',      'mz_interest'],
    ['expenses',      'sr_principal'],
    ['expenses',      'mz_principal'],
    ['expenses',      'jr_principal'],
    ['sr_interest',   'mz_interest'],   // senior interest before mezz interest
    ['sr_interest',   'sr_principal'],  // interest before principal within tranche
    ['mz_interest',   'mz_principal'],
    ['sr_principal',  'mz_principal'],  // senior principal before mezz principal
    ['mz_principal',  'jr_principal'],  // mezz principal before junior principal
    ['sr_principal',  'jr_principal'],
    ['sr_interest',   'jr_principal'],
    ['mz_interest',   'jr_principal'],
    ['cash_trap',     'residual'],      // cash trap before residual
    ['cash_trap',     'eis_strip'],     // trap before EIS (trap is a defensive line)
    ['eis_strip',     'residual'],      // EIS strip before residual (strip is pre-residual)
    ['reserve_topup', 'residual'],      // reserve before residual
    ['replenishment', 'residual'],
    // Residual must be the very last line
    ['expenses',      'residual'],
    ['sr_interest',   'residual'],
    ['mz_interest',   'residual'],
    ['sr_principal',  'residual'],
    ['mz_principal',  'residual'],
    ['jr_principal',  'residual'],
  ];
  const validateOrder = (list) => {
    const idx = Object.fromEntries(list.map((s, i) => [s.id, i]));
    for (const [a, b] of ORDER_CONSTRAINTS) {
      if (idx[a] != null && idx[b] != null && idx[a] >= idx[b]) {
        const labels = { expenses: 'Expenses', sr_interest: 'Senior interest', mz_interest: 'Mezzanine interest',
          sr_principal: 'Senior principal', mz_principal: 'Mezzanine principal', jr_principal: 'Junior principal',
          reserve_topup: 'Reserve top-up', replenishment: 'Replenishment', cash_trap: 'Cash trap',
          eis_strip: 'EIS strip', residual: 'Residual' };
        return `${labels[a] || a} must come before ${labels[b] || b}`;
      }
    }
    return null;
  };
  const [dragIdx, setDragIdx] = React.useState(null);
  const [orderError, setOrderError] = React.useState(null);
  const currentList = activePrioTab === 'revolving' ? priorityRev : priorityAmort;
  const setCurrentList = activePrioTab === 'revolving' ? setPriorityRev : setPriorityAmort;
  const onDragStart = (i) => (e) => { setDragIdx(i); e.dataTransfer.effectAllowed = 'move'; };
  const onDragOver = (i) => (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; };
  const onDrop = (i) => (e) => {
    e.preventDefault();
    if (dragIdx == null || dragIdx === i) return;
    const next = [...currentList];
    const [moved] = next.splice(dragIdx, 1);
    next.splice(i, 0, moved);
    const err = validateOrder(next);
    if (err) {
      setOrderError(err);
      setTimeout(() => setOrderError(null), 3200);
      setDragIdx(null);
      return; // block the move
    }
    setCurrentList(next);
    setDragIdx(null);
  };
  const toggleStep = (i) => setCurrentList(currentList.map((s, j) => i === j ? { ...s, enabled: !s.enabled } : s));
  const resetDefault = () => {
    if (activePrioTab === 'revolving') setPriorityRev(partC.defaultRevolvingPriority.map(s => ({ ...s })));
    else setPriorityAmort(partC.defaultAmortisingPriority.map(s => ({ ...s })));
  };
  const juniorDesc = partC.juniorForms.find(f => f.id === juniorForm)?.desc || '';

  // Cashflow schedule column visibility
  const [colVis, setColVis] = React.useState({
    pool: true, collections: true, expenses: true, sr_int: true, mz_int: true,
    reserve: false, principal: true, mz_pr: true, trap: false, oc: true, residual: true,
  });

  // Section anchor nav
  const [activeSection, setActiveSection] = React.useState('tranches');
  const sRefs = {
    tranches: React.useRef(null),
    oc_eis: React.useRef(null),
    pool_mode: React.useRef(null),
    waterfall: React.useRef(null),
    conventions: React.useRef(null),
    expenses: React.useRef(null),
  };
  const SECTIONS = [
    { id: 'tranches', label: 'Tranches' },
    { id: 'oc_eis', label: 'OC & cash trap' },
    { id: 'pool_mode', label: 'Pool mode' },
    { id: 'waterfall', label: 'Waterfall' },
    { id: 'conventions', label: 'Conventions' },
    { id: 'expenses', label: 'Expenses' },
  ];
  const scrollTo = (id) => {
    setActiveSection(id);
    sRefs[id]?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="struct-content">
      {/* Section anchor navigation */}
      <div className="struct-section-nav">
        {SECTIONS.map(s => (
          <button key={s.id} className={`struct-section-nav__btn ${activeSection === s.id ? 'is-active' : ''}`}
            onClick={() => scrollTo(s.id)}>{s.label}</button>
        ))}
      </div>

      {/* ── Tranches ── */}
      <div ref={sRefs.tranches} className="struct-section">
        <div className="struct-section__head">
          <div>
            <div className="struct-section__title">Tranche stack</div>
            <div className="struct-section__sub">Define each note tranche. Sum of tranche sizes + OC% must equal 100%.</div>
          </div>
          <div className={`alloc-bar ${allocOK ? 'is-ok' : 'is-warn'}`}>
            <div className="alloc-bar__fill" style={{ width: `${Math.min(100, totalAlloc)}%` }} />
            <div className="alloc-bar__label">{allocOK ? '✓ 100% allocated' : `${totalAlloc.toFixed(1)}% — needs ${(100 - totalAlloc).toFixed(1)}%`}</div>
          </div>
        </div>
        <table className="tranche-table">
          <thead>
            <tr>
              <th></th>
              <th>Tranche name</th>
              <th>Type</th>
              <th>Size %</th>
              <th>Notional</th>
              <th>Coupon (% p.a.)</th>
              <th>Tenor (m)</th>
              <th>Repayment</th>
              <th className="tt-col-retained">Retained / form</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {tranches.map((t, i) => (
              <tr key={t.id}>
                <td><span className="tt-handle" onClick={() => moveT(i, -1)} title="Move up">⇡</span><span className="tt-handle" onClick={() => moveT(i, 1)} title="Move down">⇣</span></td>
                <td><input className="tt-input" type="text" value={t.name} disabled={ro} onChange={e => updateT(i, { name: e.target.value })} /></td>
                <td>
                  <select className="tt-select" value={t.type} disabled={ro} onChange={e => updateT(i, { type: e.target.value })}>
                    <option>Senior</option><option>Mezzanine</option><option>Junior</option><option>Custom</option>
                  </select>
                </td>
                <td><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.5" value={t.sizePct} disabled={ro} onChange={e => updateT(i, { sizePct: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">%</span></div></td>
                <td className="mono-num tt-input--readonly">{formatMoney(partC.pool.outstandingM * (t.sizePct/100), currency)}</td>
                <td><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.5" value={t.couponPa} disabled={ro} onChange={e => updateT(i, { couponPa: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">%</span></div></td>
                <td><input className="tt-input tt-input--num" type="number" value={t.tenorMonths} disabled={ro} onChange={e => updateT(i, { tenorMonths: parseInt(e.target.value) || 0 })} /></td>
                <td>
                  <select className="tt-select" value={t.repayment} disabled={ro} onChange={e => updateT(i, { repayment: e.target.value })}>
                    <option>Amortising</option><option>Bullet</option>
                  </select>
                </td>
                <td className="tt-col-retained">
                  {t.type === 'Junior' ? (
                    (() => {
                      // 4-state selector that captures both junior form AND retention.
                      // Cash FD and FLG are always retained by definition.
                      const value =
                        juniorForm === 'Cash FD'                ? 'fd' :
                        juniorForm === 'First-Loss Guarantee'   ? 'flg' :
                        (t.retained ? 'sub_retained' : 'sub_sold');
                      const onChange = (v) => {
                        if (v === 'sub_sold')     { setJuniorForm('Subordinated Note');   updateT(i, { retained: false }); }
                        else if (v === 'sub_retained') { setJuniorForm('Subordinated Note'); updateT(i, { retained: true }); }
                        else if (v === 'fd')      { setJuniorForm('Cash FD');             updateT(i, { retained: true }); }
                        else if (v === 'flg')     { setJuniorForm('First-Loss Guarantee'); updateT(i, { retained: true }); }
                      };
                      return (
                        <select
                          className="tt-select tt-select--wide"
                          value={value}
                          disabled={ro}
                          onChange={e => onChange(e.target.value)}
                          title="Junior tranche: how is it held / who funds first-loss?"
                        >
                          <option value="sub_sold">Sold (Sub Note)</option>
                          <option value="sub_retained">Retained · Sub Note</option>
                          <option value="fd">Retained · Cash FD</option>
                          <option value="flg">Retained · FLG</option>
                        </select>
                      );
                    })()
                  ) : (
                    <label className="tt-check"><input type="checkbox" checked={!!t.retained} disabled={ro} onChange={e => updateT(i, { retained: e.target.checked })} /></label>
                  )}
                </td>
                <td><button className="tt-icon-btn" disabled={ro || tranches.length === 1} onClick={() => removeT(i)} title="Remove tranche">×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="tt-add-row" disabled={ro || tranches.length >= 5} onClick={addT}>+ Add tranche {tranches.length >= 5 && '(max 5)'}</button>

        {/* Capital stack preview — sits inside the tranches section as a "what
            you just built" recap before moving on to OC and waterfall settings. */}
        <div className={`struct-summary ${spreadNegative ? 'struct-summary--bad' : ''}`} style={{ marginTop: 16 }}>
          <div className="struct-section__title">Capital stack preview</div>
          <div className="struct-section__sub" style={{ marginBottom: 10 }}>
            Visual summary of the tranche table above. Updates live as you edit sizes and coupons.
          </div>
          <CapitalStack
            tranches={tranches}
            ocPct={parseFloat(ocPct) || 0}
            poolM={partC.pool.outstandingM}
            currency={currency}
          />
          <div className="kpi-grid">
            <div className="kpi-cell"><div className="mini-eyebrow">Total notes issued</div><div className="mono-num">{formatMoney(totalNotesM, currency)}</div></div>
            <div className="kpi-cell"><div className="mini-eyebrow">Junior buffer</div><div className="mono-num">{formatMoney(juniorBufferM, currency)} ({(juniorBufferM / partC.pool.outstandingM * 100).toFixed(1)}%)</div></div>
            <div className="kpi-cell"><div className="mini-eyebrow">Advance rate</div><div className="mono-num">{advanceRate.toFixed(1)}%</div></div>
            <div className="kpi-cell"><div className="mini-eyebrow">Weighted investor coupon</div><div className="mono-num">{(weightedCoupon * 100).toFixed(2)}% p.a.</div></div>
            <div className="kpi-cell"><div className="mini-eyebrow">Spread over WAC</div><div className="mono-num" style={{ color: spreadNegative ? 'var(--rose-700, #b91c1c)' : 'var(--emerald-700, #065f46)' }}>{spreadOverWAC.toFixed(2)}% p.a.</div></div>
          </div>
          {spreadNegative && (
            <div className="struct-summary__warn">
              ⚠ Investor coupon exceeds pool WAC. Structure is not viable at these rates.
            </div>
          )}
        </div>
      </div>

      {/* ── Over-collateralisation parameters ── */}
      <div ref={sRefs.oc_eis} className="struct-section">
        <div className="struct-section__title">Over-collateralisation</div>
        <div className="struct-section__sub" style={{ marginBottom: 14 }}>
          OC sizes the pool's protection cushion. The OC trigger is the threshold that activates the cash-trap mechanism below.
        </div>
        <div className="form-grid form-grid--3">
          <div className="field">
            <label>OC %<InfoTip>Over-collateralisation. The portion of the pool value NOT issued as notes — pure cushion against losses. Pool 100 with 10% OC = 90 issued as notes, 10 as protection. Higher OC = more protection but lower advance rate to originator.</InfoTip></label>
            <div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.5" value={ocPct} disabled={ro} onChange={e => setOcPct(parseFloat(e.target.value) || 0)} /><span className="tt-suffix">%</span></div>
          </div>
          <div className="field">
            <label>Advance rate (derived)<InfoTip>How much cash the originator gets up-front, as a % of pool value. Advance rate = 100% − OC%. A 10% OC means 90% advance rate.</InfoTip></label>
            <div className="mono-num tt-input--readonly">{advanceRate.toFixed(1)}%</div>
          </div>
          <div className="field">
            <label>OC trigger<InfoTip>The minimum OC ratio (pool balance ÷ senior+mezz notes). If actual OC falls below this number, the cash trap mechanism below activates — residual cashflows that would have gone to the originator are intercepted to protect senior investors. Typical: 1.05× to 1.20×.</InfoTip></label>
            <input className="tt-input tt-input--num" type="number" step="0.05" value={ocTrigger} disabled={ro} onChange={e => setOcTrigger(parseFloat(e.target.value) || 0)} />
          </div>
        </div>
      </div>

      {/* ── Reserve account — single physical account with floor + cap ── */}
      <div className="struct-section">
        <div className="struct-section__title">Reserve account</div>
        <div className="struct-section__sub" style={{ marginBottom: 14 }}>
          One shared reserve account. Funded by the originator at deal close (Initial funding), then maintained by three waterfall steps: <code>reserve_topup</code> defends the floor if the reserve gets drawn down, <code>cash_trap</code> tops up to cap when OC degrades, <code>eis_strip</code> tops up to cap when EIS is in trap mode.
        </div>
        <div className="form-grid form-grid--3">
          <div className="field">
            <label>Initial funding (% of pool)<InfoTip>Reserve balance at deal close. Originator posts this as a real cash outflow at month 0 (reduces their day-1 cash advance). The reserve sits at this level from period 0 onwards. Default = reserveFloor so the reserve is "at target" from the start.</InfoTip></label>
            <div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.1" value={initialReservePct} disabled={ro} onChange={e => setInitialReservePct(parseFloat(e.target.value) || 0)} /><span className="tt-suffix">%</span></div>
          </div>
          <div className="field">
            <label>Reserve floor (% of pool)<InfoTip>Minimum reserve balance defended throughout the deal. If reserve ever drops below floor (e.g. drawn down to cover a missed coupon), the <code>reserve_topup</code> waterfall step diverts collections to refill. Typically equal to initial funding.</InfoTip></label>
            <div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.1" value={reserveFloor} disabled={ro} onChange={e => setReserveFloor(parseFloat(e.target.value) || 0)} /><span className="tt-suffix">%</span></div>
          </div>
          <div className="field">
            <label>Reserve cap (% of pool)<InfoTip>Maximum reserve balance. Once reserve reaches this cap, no further top-ups from <code>cash_trap</code> or <code>eis_strip</code>. Excess flows to originator (Trap mode) or to senior pay-down (Both mode).</InfoTip></label>
            <div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" value={cashTrap.reserveCapPct} disabled={ro} onChange={e => setCashTrap({ ...cashTrap, reserveCapPct: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">%</span></div>
          </div>
        </div>
      </div>

      {/* ── Cash trap mechanics — when fires, what happens, how it cures ── */}
      <div className="struct-section">
        <div className="struct-section__title">Cash trap mechanics</div>
        <div className="struct-section__sub" style={{ marginBottom: 14 }}>
          Defines what the cash trap does when triggered (via OC trigger above) and when it releases. Behaviour controls where the trapped cash goes; cure conditions release the trap when OC recovers.
        </div>
        <div className="form-grid form-grid--3">
          <div className="field"><label>Cash trap behaviour<InfoTip><strong>Trap to reserve until cured:</strong> divert trapped cash to the reserve account (up to the cap above).<br/><strong>Accelerate senior amortisation:</strong> pay down senior principal early instead — senior WAL shortens.<br/><strong>Both:</strong> fill reserve to cap first, then accelerate senior with the remainder.</InfoTip></label><select className="tt-select" value={cashTrap.behaviour} disabled={ro} onChange={e => setCashTrap({ ...cashTrap, behaviour: e.target.value })}><option>Trap to reserve until cured</option><option>Accelerate senior amortisation</option><option>Both</option></select></div>
          <div className="field"><label>Cumulative loss trigger<InfoTip>Kill-switch threshold. Once cumulative pool losses ÷ initial pool ≥ this %, the deal forcibly switches to amortising mode regardless of revolving window. Stops replenishment; all collections accelerate senior.</InfoTip></label><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" value={cashTrap.cumLossTriggerPct} disabled={ro} onChange={e => setCashTrap({ ...cashTrap, cumLossTriggerPct: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">%</span></div></div>
          <div className="field"><label>Cure OC ratio<InfoTip>The OC ratio at which the cash trap is considered "cured" — usually set above the trigger so cure requires a real recovery, not just a flicker over the trigger. Engine releases trapped cash back to normal residual when OC ≥ this value for the consecutive periods below.</InfoTip></label><input className="tt-input tt-input--num" type="number" step="0.01" value={cashTrap.cureOcRatio ?? 1.20} disabled={ro} onChange={e => setCashTrap({ ...cashTrap, cureOcRatio: parseFloat(e.target.value) || 0 })} /></div>
          <div className="field"><label>Cure periods<InfoTip>Number of consecutive periods the cure OC ratio must hold for the trap to release. Avoids a one-month bounce being treated as cured. Typical: 2-3 periods.</InfoTip></label><input className="tt-input tt-input--num" type="number" step="1" value={cashTrap.curePeriods ?? 2} disabled={ro} onChange={e => setCashTrap({ ...cashTrap, curePeriods: parseInt(e.target.value) || 1 })} /></div>
        </div>
      </div>

      {/* ── EIS — strip carve-out from natural spread ── */}
      <div className="struct-section">
        <div className="struct-section__head">
          <div className="struct-section__title">Excess Interest Spread (EIS)</div>
          <label className="pill-toggle"><input type="checkbox" checked={eisEnabled} disabled={ro} onChange={e => setEisEnabled(e.target.checked)} /> Enable EIS</label>
        </div>
        <div className="struct-section__sub" style={{ marginBottom: 12 }}>
          Optional. Without EIS, the natural excess spread (WAC − weighted investor coupon) flows out as residual. Enabling EIS carves out a defined strip <em>before</em> residual — same total economics, different timing. The strip routes to the reserve account above (Trap) or directly to originator each period (Release).
        </div>
        {eisEnabled && (
          <div className="form-grid form-grid--2">
            <div className="field"><label>EIS rate (% p.a., suggested {Math.max(0, spreadOverWAC).toFixed(2)}%)<InfoTip>The carve-out rate. Formula: pool × EIS rate / 12 − period losses. Setting this ABOVE the natural spread does not give you more money — the strip is capped by available cash. Setting it BELOW means some natural excess still flows to residual normally.</InfoTip></label><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.1" value={eisRate} disabled={ro} onChange={e => setEisRate(parseFloat(e.target.value) || 0)} /><span className="tt-suffix">%</span></div></div>
            <div className="field"><label>EIS treatment<InfoTip><strong>Trap into reserve account:</strong> strip cash adds to the reserve (uses the floor/cap configured above). Builds credit enhancement during the deal — rating-agency-friendly.<br/><strong>Release to originator periodically:</strong> strip flows directly to originator each period. Predictable monthly income.</InfoTip></label><select className="tt-select" value={eisTreatment} disabled={ro} onChange={e => setEisTreatment(e.target.value)}><option>Trap into reserve account</option><option>Release to originator periodically</option></select></div>
          </div>
        )}
      </div>

      {/* ── Pool mode ── */}
      <div ref={sRefs.pool_mode} className="struct-section">
        <div className="struct-section__title">Pool structure</div>
        <div className="struct-section__sub">Static = pool fixed at deal close. Revolving = recovered principal recycled into new eligible loans during a defined period.</div>
        <div className="pill-toggle-group">
          <button className={`pill-toggle-btn ${structureMode === 'static' ? 'is-active' : ''}`} disabled={ro} onClick={() => setStructureMode('static')}>Static</button>
          <button className={`pill-toggle-btn ${structureMode === 'revolving' ? 'is-active' : ''}`} disabled={ro} onClick={() => setStructureMode('revolving')}>Revolving</button>
        </div>
      </div>

      {structureMode === 'revolving' && (
        <div className="struct-section">
          <div className="struct-section__title">Replenishment configuration</div>
          <div className="form-grid form-grid--4">
            <div className="field"><label>Revolving period start (month)</label><input className="tt-input tt-input--num" type="number" value={revolving.startMonth} disabled={ro} onChange={e => setRevolving({ ...revolving, startMonth: parseInt(e.target.value) || 1 })} /></div>
            <div className="field"><label>Revolving period end (month)</label><input className="tt-input tt-input--num" type="number" value={revolving.endMonth} disabled={ro} onChange={e => setRevolving({ ...revolving, endMonth: parseInt(e.target.value) || 12 })} /></div>
            <div className="field">
              <label>Replenishment cap basis</label>
              <select className="tt-select" value={revolving.replenishmentMode} disabled={ro} onChange={e => setRevolving({ ...revolving, replenishmentMode: e.target.value })}>
                <option value="pct_principal">% of recovered principal</option>
                <option value="fixed">Fixed amount per period</option>
              </select>
            </div>
            {revolving.replenishmentMode === 'pct_principal' ? (
              <div className="field"><label>Replenishment %</label><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" value={revolving.replenishmentPct} disabled={ro} onChange={e => setRevolving({ ...revolving, replenishmentPct: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">%</span></div></div>
            ) : (
              <div className="field"><label>Fixed cap (M / period)</label><input className="tt-input tt-input--num" type="number" value={revolving.replenishmentFixed} disabled={ro} onChange={e => setRevolving({ ...revolving, replenishmentFixed: parseFloat(e.target.value) || 0 })} /></div>
            )}
          </div>
          <div style={{ marginTop: 16 }}>
            <div className="struct-section__title" style={{ fontSize: 13 }}>
              Eligible loan criteria for new purchases
              <InfoTip width={300}>These rules constrain which loans can be repurchased during the revolving period. Tighter rules → higher-quality replenishment pool → lower blended ECL over time. The engine applies an eligibility factor of <strong>{eligibilityFactorPreview.toFixed(2)}</strong> to replenishment-pool ECL (1.00 = same as original; lower = tighter).</InfoTip>
            </div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
              Pre-filled from approved pool filters. Adjust any conditions that should differ for new loan purchases during the revolving period.
              <span style={{ marginLeft: 8, fontWeight: 600, color: eligibilityFactorPreview < 0.95 ? 'var(--good-700)' : 'var(--ink-600)' }}>
                · Eligibility factor: {eligibilityFactorPreview.toFixed(2)} {eligibilityFactorPreview < 0.85 ? '(very tight — replenishment pool quality much higher)' : eligibilityFactorPreview < 0.95 ? '(moderately tight)' : '(loose — replenishment same quality as original)'}
              </span>
            </div>
            <PoolRuleBuilder groups={eligibilityRules} onChange={setEligibilityRules} fields={filterFields} />
          </div>
        </div>
      )}

      {/* ── Conventions ── */}
      <div ref={sRefs.conventions} className="struct-section">
        <div className="struct-section__title">Payment frequency & conventions</div>
        <div className="form-grid form-grid--4">
          <div className="field"><label>Payment frequency<InfoTip>How often tranches pay interest and amortising principal. Less frequent means cash sits at the SPV longer between payments — lower effective realised yield. Indian deals are typically Monthly; sterling/euro deals are often Quarterly.</InfoTip></label><select className="tt-select" value={conventions.paymentFrequency} disabled={ro} onChange={e => setConventions({ ...conventions, paymentFrequency: e.target.value })}><option>Monthly</option><option>Quarterly</option></select></div>
          <div className="field"><label>Day count<InfoTip>Day-count convention for interest accrual. Act/360 and 30/360 use a 360-day year — they accrue ~1.39% more interest than Act/365. Difference is ~14 bps on a 10% coupon. Bond market norm varies by jurisdiction.</InfoTip></label><select className="tt-select" value={conventions.dayCount} disabled={ro} onChange={e => setConventions({ ...conventions, dayCount: e.target.value })}><option>Act/365</option><option>Act/360</option><option>30/360</option></select></div>
          <div className="field"><label>Collection lag (days)<InfoTip>Delay between borrowers paying their EMI and the SPV receiving clean collections. Real lag is ~20–30 days for monthly collection cycles. Pushes tranche cashflows later → marginally lower realised IRR.</InfoTip></label><input className="tt-input tt-input--num" type="number" value={conventions.collectionLagDays} disabled={ro} onChange={e => setConventions({ ...conventions, collectionLagDays: parseInt(e.target.value) || 0 })} /></div>
          <div className="field"><label>First payment date</label><input className="tt-input" type="date" value={conventions.firstPaymentDate} disabled={ro} onChange={e => setConventions({ ...conventions, firstPaymentDate: e.target.value })} /></div>
        </div>
      </div>

      {/* ── Expenses ── */}
      <div ref={sRefs.expenses} className="struct-section">
        <div className="struct-section__title">Transaction expenses</div>
        <div className="struct-section__sub">Paid before any noteholder by virtue of their position at the top of the waterfall. Add any expense — e.g. "Kaleidofin platform fee" at 2% of pool outstanding.</div>
        <table className="expense-table">
          <thead><tr><th></th><th>Expense name</th><th>Basis</th><th>Rate / Amount</th><th></th></tr></thead>
          <tbody>
            {expenses.map((e, i) => (
              <tr key={e.id}>
                <td><span className="tt-handle" onClick={() => moveE(i, -1)}>⇡</span><span className="tt-handle" onClick={() => moveE(i, 1)}>⇣</span></td>
                <td><input className="tt-input" type="text" value={e.name} disabled={ro} onChange={ev => updateE(i, { name: ev.target.value })} /></td>
                <td>
                  <select className="tt-select" value={e.basis} disabled={ro} onChange={ev => updateE(i, { basis: ev.target.value })}>
                    {partC.expenseBases.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
                  </select>
                </td>
                <td><input className="tt-input tt-input--num" type="number" step="0.01" value={e.rate} disabled={ro} onChange={ev => updateE(i, { rate: parseFloat(ev.target.value) || 0 })} /></td>
                <td><button className="tt-icon-btn" disabled={ro} onClick={() => removeE(i)}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="tt-add-row" disabled={ro} onClick={addE}>+ Add expense</button>
        <div className="expense-total">Estimated monthly expense load: <span className="mono-num">{formatMoney(expensesEstM, currency)}</span></div>
      </div>

      {/* ── Waterfall ── */}
      <div ref={sRefs.waterfall} className="struct-section">
        <div className="struct-section__head">
          <div>
            <div className="struct-section__title">Waterfall priority order</div>
            <div className="struct-section__sub">Drag to reorder. Toggle steps off if not applicable. The computation engine walks this list top-down per period.</div>
          </div>
          <button className="ghost-btn" disabled={ro} onClick={resetDefault}>Reset to default</button>
        </div>
        {structureMode === 'revolving' && (
          <div className="waterfall-tabs">
            <button className={`waterfall-tab ${activePrioTab === 'revolving' ? 'is-active' : ''}`} onClick={() => setActivePrioTab('revolving')}>During revolving period</button>
            <button className={`waterfall-tab ${activePrioTab === 'amortising' ? 'is-active' : ''}`} onClick={() => setActivePrioTab('amortising')}>After revolving period</button>
          </div>
        )}
        <div className="muted" style={{ fontSize: 11, marginBottom: 8, padding: '6px 10px', background: 'var(--ink-50)', borderRadius: 4 }}>
          <Icon name="info" size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          Seniority order is enforced: expenses must lead, residual must be last, senior must precede mezz before junior, and interest must come before its principal within a tranche. Drags that violate these will be blocked.
        </div>
        {orderError && (
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--bad-700, #b91c1c)', background: 'oklch(0.97 0.04 25)', border: '1px solid oklch(0.85 0.08 25)', padding: '8px 12px', borderRadius: 6, marginBottom: 8 }}>
            ⚠ Move blocked: {orderError}
          </div>
        )}
        <ol className="wf-list">
          {currentList.map((s, i) => (
            <li
              key={s.id + i}
              className={`wf-step ${!s.enabled ? 'is-disabled' : ''} ${dragIdx === i ? 'is-dragging' : ''}`}
              draggable={!ro}
              onDragStart={onDragStart(i)}
              onDragOver={onDragOver(i)}
              onDrop={onDrop(i)}>
              <span className="wf-step__num">{i + 1}</span>
              <div className="wf-step__body">
                <div className="wf-step__label">{s.label}</div>
                <div className="wf-step__hint">{s.hint}</div>
              </div>
              <label className="pill-toggle"><input type="checkbox" checked={s.enabled} disabled={ro} onChange={() => toggleStep(i)} /></label>
              <span className="wf-step__handle">⋮⋮</span>
            </li>
          ))}
        </ol>
      </div>

      {/* Junior note treatment */}
      <div className="struct-section">
        <div className="struct-section__title">Junior note treatment</div>
        <div className="junior-treatment">
          <div className="junior-treatment__form">{juniorForm}</div>
          <div className="junior-treatment__desc">{juniorDesc}</div>
        </div>
      </div>

      {/* Projected cashflow schedule */}
      <div className="struct-section">
        <div className="struct-section__head">
          <div>
            <div className="struct-section__title">Projected cashflow schedule</div>
            <div className="struct-section__sub">Live computed. Amber = OC ratio below trigger (cash trap active). Red = senior shortfall. Click columns to toggle visibility.</div>
          </div>
          <button className="ghost-btn" onClick={() => alert('Schedule export — would generate .xlsx and .pdf in production')}>Download schedule</button>
        </div>
        <div className="sched-toolbar">
          {[
            ['pool', 'Pool balance'],
            ['collections', 'Collections'],
            ['expenses', 'Expenses'],
            ['sr_int', 'Sr interest'],
            ['mz_int', 'Mz interest'],
            ['reserve', 'Reserve'],
            ['principal', 'Sr principal/Replenish'],
            ['mz_pr', 'Mz principal'],
            ['trap', 'Cash trap'],
            ['oc', 'OC ratio'],
            ['residual', 'Residual'],
          ].map(([id, label]) => (
            <label key={id} className="sched-col-toggle">
              <input type="checkbox" checked={!!colVis[id]} onChange={e => setColVis({ ...colVis, [id]: e.target.checked })} /> {label}
            </label>
          ))}
        </div>
        <div className="sched-table-wrap">
          <table className="sched-table">
            <thead>
              <tr>
                <th>Month</th>
                {colVis.pool && <th>Pool balance</th>}
                {colVis.collections && <th>Collections</th>}
                {colVis.expenses && <th>Txn expenses</th>}
                {colVis.sr_int && <th>Sr interest</th>}
                {colVis.mz_int && <th>Mz interest</th>}
                {colVis.reserve && <th>Reserve top-up</th>}
                {colVis.principal && <th>Sr principal / Replenish</th>}
                {colVis.mz_pr && <th>Mz principal</th>}
                {colVis.trap && <th>Cash trap</th>}
                {colVis.oc && <th>OC ratio</th>}
                {colVis.residual && <th>Residual</th>}
              </tr>
            </thead>
            <tbody>
              {engine.periods.map((p, i) => {
                const isAmber = p.ocRatio != null && p.ocRatio < ocTrigger;
                const isRed = p.srShortfall > 0.01;
                const isLastRevolving = structureMode === 'revolving' && p.isRevolving && (i + 1 < engine.periods.length) && !engine.periods[i + 1].isRevolving;
                return (
                  <React.Fragment key={p.month}>
                    <tr className={isRed ? 'sched-shortfall' : isAmber ? 'sched-trap' : ''}>
                      <td className="mono-num">M{p.month}{p.isRevolving ? ' R' : ''}</td>
                      {colVis.pool && <td className="mono-num">{formatMoney(p.poolBalanceM, currency)}</td>}
                      {colVis.collections && <td className="mono-num">{formatMoney(p.collectionsM, currency)}</td>}
                      {colVis.expenses && <td className="mono-num">({formatMoney(p.steps.expenses?.paid || 0, currency)})</td>}
                      {colVis.sr_int && <td className="mono-num">({formatMoney(p.steps.sr_interest?.paid || 0, currency)})</td>}
                      {colVis.mz_int && <td className="mono-num">({formatMoney(p.steps.mz_interest?.paid || 0, currency)})</td>}
                      {colVis.reserve && <td className="mono-num">({formatMoney(p.steps.reserve_topup?.paid || 0, currency)})</td>}
                      {colVis.principal && <td className="mono-num">{p.isRevolving ? formatMoney(p.steps.replenishment?.paid || 0, currency) : `(${formatMoney(p.steps.sr_principal?.paid || 0, currency)})`}</td>}
                      {colVis.mz_pr && <td className="mono-num">({formatMoney(p.steps.mz_principal?.paid || 0, currency)})</td>}
                      {colVis.trap && <td className="mono-num">{p.trapped > 0 ? `(${formatMoney(p.trapped, currency)})` : '—'}</td>}
                      {colVis.oc && <td className="mono-num">{p.ocRatio != null ? fmtMult(p.ocRatio) : '—'}</td>}
                      {colVis.residual && <td className="mono-num">{formatMoney(p.residualM, currency)}</td>}
                    </tr>
                    {isLastRevolving && (
                      <tr className="sched-divider"><td colSpan={20} style={{ textAlign: 'center', fontStyle: 'italic', padding: 6 }}>→ Revolving period ends; amortisation begins</td></tr>
                    )}
                  </React.Fragment>
                );
              })}
              <tr className="sched-totals">
                <td>Total</td>
                {colVis.pool && <td>—</td>}
                {colVis.collections && <td className="mono-num">{formatMoney(engine.periods.reduce((s,p)=>s+p.collectionsM,0), currency)}</td>}
                {colVis.expenses && <td className="mono-num">({formatMoney(engine.cumServicerM, currency)})</td>}
                {colVis.sr_int && <td className="mono-num">({formatMoney(engine.tranches.find(t=>t.type==='Senior')?.cumIntPaidM || 0, currency)})</td>}
                {colVis.mz_int && <td className="mono-num">({formatMoney(engine.tranches.find(t=>t.type==='Mezzanine')?.cumIntPaidM || 0, currency)})</td>}
                {colVis.reserve && <td>—</td>}
                {colVis.principal && <td className="mono-num">({formatMoney(engine.tranches.find(t=>t.type==='Senior')?.cumPrPaidM || 0, currency)})</td>}
                {colVis.mz_pr && <td className="mono-num">({formatMoney(engine.tranches.find(t=>t.type==='Mezzanine')?.cumPrPaidM || 0, currency)})</td>}
                {colVis.trap && <td className="mono-num">{engine.trapEvents} events</td>}
                {colVis.oc && <td>—</td>}
                {colVis.residual && <td className="mono-num">{formatMoney(engine.cumOriginatorM, currency)}</td>}
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <details className="comp-model" open>
        <summary className="struct-section__title">Cashflow methodology — per-period flow</summary>
        <div style={{ padding: '12px 4px' }}>
          <WaterfallFlowchart
            structureMode={structureMode}
            revolvingStart={revolving.startMonth}
            revolvingEnd={revolving.endMonth}
            priorityRev={priorityRev}
            priorityAmort={priorityAmort}
            juniorForm={juniorForm}
            eisEnabled={eisEnabled}
            eisRate={eisRate}
            eisTreatment={eisTreatment}
            ocTrigger={ocTrigger}
            cashTrap={cashTrap}
            tranches={tranches}
            expenses={expenses}
            replenishMode={revolving.replenishmentMode}
            replenishPct={revolving.replenishmentPct}
            replenishFixed={revolving.replenishmentFixed}
            pool={partC.pool}
            reserveFloor={reserveFloor}
          />
        </div>
      </details>

      <div className="struct-footer">
        <button className="ghost-btn" onClick={onBack}>← Back</button>
        <button className="primary-btn" disabled={!allocOK || spreadNegative || locked} onClick={onContinue}>Save & Continue →</button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────
// WaterfallFlowchart — dynamic per-period flow diagram driven by config.
// Renders the actual priority order, conditional branches (revolving vs
// amortising, junior form, cash-trap behaviour, EIS routing), and shows
// the formula each step computes against the live state.
// ─────────────────────────────────────────────────────────────────────
const STEP_FORMULAS = (ctx) => ({
  expenses:       `Σ expense lines (${ctx.expenseCount} configured)`,
  sr_interest:    `senior_notional × ${ctx.srCoupon}% / 12`,
  mz_interest:    `mezz_notional × ${ctx.mzCoupon}% / 12`,
  sr_principal:   `senior_notional / months_remaining (or full at tenor for bullet)`,
  mz_principal:   `mezz_notional / months_remaining`,
  jr_principal:   ctx.juniorForm === 'Subordinated Note'
                    ? `junior_notional / months_remaining`
                    : `0 — junior is ${ctx.juniorForm}, not a note`,
  reserve_topup:  `max(0, reserveFloor × pool − reserve)`,
  replenishment:  ctx.replenishMode === 'fixed'
                    ? `${ctx.replenishFixed} M / period (fixed)`
                    : `schedPr × ${ctx.replenishPct}%`,
  cash_trap:      `IF OC < ${ctx.ocTrigger}× → ${ctx.trapBehaviour}`,
  eis_strip:      ctx.eisEnabled
                    ? `pool × ${ctx.eisRate}% / 12 − period losses → ${ctx.eisTreatment.toLowerCase()}`
                    : `disabled`,
  residual:       `whatever cash remains → originator`,
});

const STEP_LABELS = {
  expenses: 'Transaction expenses',
  sr_interest: 'Senior interest',
  mz_interest: 'Mezzanine interest',
  sr_principal: 'Senior principal',
  mz_principal: 'Mezzanine principal',
  jr_principal: 'Junior principal',
  reserve_topup: 'Reserve top-up',
  replenishment: 'Revolving replenishment',
  cash_trap: 'Cash trap test',
  eis_strip: 'EIS strip',
  residual: 'Originator residual',
};

const FlowBox = ({ tone = 'neutral', children, num, label, formula, badges = [] }) => (
  <div className={`flow-box flow-box--${tone}`}>
    {num != null && <div className="flow-box__num">{num}</div>}
    <div className="flow-box__body">
      <div className="flow-box__label">{label}</div>
      {formula && <div className="flow-box__formula">{formula}</div>}
      {badges.length > 0 && (
        <div className="flow-box__badges">
          {badges.map((b, i) => <span key={i} className={`flow-badge flow-badge--${b.tone || 'info'}`}>{b.text}</span>)}
        </div>
      )}
      {children}
    </div>
  </div>
);

const FlowArrow = ({ label }) => (
  <div className="flow-arrow">
    <div className="flow-arrow__line" />
    {label && <div className="flow-arrow__label">{label}</div>}
  </div>
);

const FlowDiamond = ({ question, children }) => (
  <div className="flow-diamond">
    <div className="flow-diamond__icon">?</div>
    <div className="flow-diamond__body">
      <div className="flow-diamond__question">{question}</div>
      {children}
    </div>
  </div>
);

const WaterfallFlowchart = ({
  structureMode, revolvingStart, revolvingEnd,
  priorityRev, priorityAmort,
  juniorForm, eisEnabled, eisRate, eisTreatment,
  ocTrigger, cashTrap,
  tranches, expenses,
  replenishMode, replenishPct, replenishFixed,
  pool, reserveFloor,
}) => {
  const srTr = tranches.find(t => t.type === 'Senior');
  const mzTr = tranches.find(t => t.type === 'Mezzanine');
  const ctx = {
    expenseCount: expenses?.filter(e => parseFloat(e.rate) > 0).length || 0,
    srCoupon: srTr?.couponPa?.toFixed(1) ?? '—',
    mzCoupon: mzTr?.couponPa?.toFixed(1) ?? '—',
    juniorForm,
    replenishMode, replenishPct, replenishFixed,
    eisEnabled, eisRate, eisTreatment,
    ocTrigger,
    trapBehaviour: cashTrap?.behaviour || 'Trap to reserve',
  };
  const formulas = STEP_FORMULAS(ctx);

  // Active steps from the configured priority list, in order, filtering out
  // those that are inactive in the current configuration.
  const isRevolving = structureMode === 'revolving';
  const activeList = isRevolving ? priorityRev : priorityAmort;
  const visibleSteps = activeList.filter(s => {
    if (!s.enabled) return false;
    if (s.id === 'jr_principal' && juniorForm !== 'Subordinated Note') return false;
    if (s.id === 'replenishment' && !isRevolving) return false;
    if (s.id === 'eis_strip' && !eisEnabled) return false;
    return true;
  });

  const poolEcl = pool?.eclRate?.toFixed(2);
  const poolWac = pool?.wacAnnual?.toFixed(2);
  const modeBadges = isRevolving
    ? [{ text: `Revolving · months ${revolvingStart}–${revolvingEnd}`, tone: 'good' },
       { text: `Then amortising from month ${revolvingEnd + 1}`, tone: 'info' }]
    : [{ text: 'Static — pool fixed at deal close. No replenishment.', tone: 'info' }];

  return (
    <div className="flow">
      {/* Step 0: Collections */}
      <FlowBox
        tone="start"
        num="1"
        label="Pool collections this period"
        formula="schedInt + schedPr + prepay − losses"
        badges={[
          ...(poolEcl ? [{ text: `Pool ECL: ${poolEcl}% p.a.`, tone: 'info' }] : []),
          ...(poolWac ? [{ text: `Pool WAC: ${poolWac}% p.a.`, tone: 'info' }] : []),
          ...modeBadges,
        ]}
      />

      {/* Cumulative loss kill-switch — only meaningful for revolving deals.
          For static there's nothing to switch to (already amortising). */}
      {isRevolving && (
        <>
          <FlowArrow />
          <FlowDiamond question={`Is cum. losses ÷ initial pool ≥ ${cashTrap?.cumLossTriggerPct ?? 8}%?  (from Cum loss trigger)`}>
            <div className="flow-diamond__branches">
              <div className="flow-diamond__branch">
                <span className="flow-diamond__yn flow-diamond__yn--bad">YES</span>
                <span>→ Force amortising mode for the rest of the deal. Stop replenishment. Pool runs off naturally.</span>
              </div>
              <div className="flow-diamond__branch">
                <span className="flow-diamond__yn flow-diamond__yn--good">NO</span>
                <span>→ Continue revolving with the priority list below.</span>
              </div>
            </div>
          </FlowDiamond>
        </>
      )}

      <FlowArrow label={isRevolving ? 'Active priority (revolving)' : 'Priority order'} />

      {/* Priority list — each enabled step renders as a numbered box */}
      {visibleSteps.map((step, i) => {
        const num = i + 2; // step 1 is collections, so priority starts at 2
        const tone =
          step.id === 'cash_trap' ? 'warn' :
          step.id === 'eis_strip' ? 'accent' :
          step.id === 'residual' ? 'end' :
          'step';

        if (step.id === 'cash_trap') {
          return (
            <React.Fragment key={step.id}>
              <FlowArrow />
              <FlowBox tone={tone} num={num} label={STEP_LABELS[step.id]} formula={`IF OC < ${Number(ocTrigger).toFixed(2)}× (from OC trigger) → ${cashTrap?.behaviour}`}>
                <div className="flow-sub">
                  <div className="flow-sub__title">If trap activates — behaviour: {cashTrap?.behaviour}</div>
                  {cashTrap?.behaviour === 'Trap to reserve until cured' && (
                    <div className="flow-sub__row">→ Divert cash to reserve up to <b>{cashTrap?.reserveCapPct ?? 5}%</b> of pool (from Reserve cap)</div>
                  )}
                  {cashTrap?.behaviour === 'Accelerate senior amortisation' && (
                    <div className="flow-sub__row">→ Divert all available cash to senior principal pay-down (senior WAL shortens)</div>
                  )}
                  {cashTrap?.behaviour === 'Both' && (
                    <>
                      <div className="flow-sub__row">→ First: fill reserve to <b>{cashTrap?.reserveCapPct ?? 5}%</b> cap (from Reserve cap)</div>
                      <div className="flow-sub__row">→ Then: accelerate senior principal with remainder</div>
                    </>
                  )}
                  <div className="flow-sub__row flow-sub__row--cure">
                    Cure: trap releases when OC ≥ <b>{(cashTrap?.cureOcRatio ?? 1.20).toFixed(2)}×</b> (from Cure OC ratio) for <b>{cashTrap?.curePeriods ?? 2}</b> consecutive periods
                  </div>
                </div>
              </FlowBox>
            </React.Fragment>
          );
        }

        if (step.id === 'eis_strip') {
          return (
            <React.Fragment key={step.id}>
              <FlowArrow />
              <FlowBox tone={tone} num={num} label={STEP_LABELS[step.id]} formula={formulas[step.id]}
                badges={[{ text: eisTreatment === 'Release to originator periodically' ? '→ Originator (periodic)' : '→ Reserve account', tone: 'info' }]}
              />
            </React.Fragment>
          );
        }

        if (step.id === 'jr_principal') {
          const jrTr = tranches.find(t => t.type === 'Junior');
          return (
            <React.Fragment key={step.id}>
              <FlowArrow />
              <FlowBox tone={tone} num={num} label={STEP_LABELS[step.id]} formula={formulas[step.id]}
                badges={[
                  { text: `Junior form: ${juniorForm}`, tone: 'info' },
                  ...(jrTr ? [{ text: `${jrTr.sizePct}% × ${pool?.outstandingM ? `KES ${(pool.outstandingM * jrTr.sizePct / 100).toFixed(0)}M` : 'pool'} @ ${jrTr.couponPa}% p.a.`, tone: 'info' }] : []),
                ]}
              />
            </React.Fragment>
          );
        }

        return (
          <React.Fragment key={step.id}>
            <FlowArrow />
            <FlowBox tone={tone} num={num} label={STEP_LABELS[step.id]} formula={formulas[step.id]} />
          </React.Fragment>
        );
      })}

      {/* Loss absorption side-note based on junior form */}
      <div className="flow-sidebar">
        <div className="flow-sidebar__title">Loss absorption order (every period, applied before the waterfall)</div>
        {juniorForm === 'Subordinated Note' && (
          <div className="flow-sidebar__row">1. Junior note balance writes down by losses (subordinated). 2. Excess losses erode mezz/senior OC cushion.</div>
        )}
        {juniorForm === 'Cash FD' && (
          <div className="flow-sidebar__row">1. Cash FD account drains by losses (originator's posted collateral). 2. Excess losses flow through to mezz/senior OC. 3. At maturity any FD balance left is released to originator.</div>
        )}
        {juniorForm === 'First-Loss Guarantee' && (
          <div className="flow-sidebar__row">1. FLG buffer drains by losses; each drain triggers a contingent <em>negative</em> originator cashflow (FLG call). 2. Excess losses (above junior notional) flow through to mezz/senior OC.</div>
        )}
      </div>
    </div>
  );
};

function EconomicsScreen(props) {
  const {
    partC, currency, locked, scenarios, setScenarios, activeScenarioId, setActiveScenarioId,
    showCustomPanel, setShowCustomPanel, showCompare, setShowCompare,
    compareSelection, setCompareSelection,
    engineByScenario, activeEngine, activeScenario,
    costOfFundsPa, setCostOfFundsPa,
    tranches, ocPct, juniorForm, eisRate, reserveFloor, ocTrigger,
    pool, weightedCoupon, spreadOverWAC,
    onLock, onBack, showToast,
    buildEngineConfig,
  } = props;
  const ro = locked;

  // Compute break-even loss multiple per tranche using the ACTUAL configured
  // structure (not simplified defaults). For each tranche, binary search on
  // lossMult until tranche IRR ≤ 0. Iterates from base scenario (lossMult=1.0).
  const breakEven = React.useMemo(() => {
    const out = {};
    if (!buildEngineConfig || !engineByScenario?.base) return out;
    const baseCfg = buildEngineConfig();
    const types = ['Senior', 'Mezzanine', 'Junior'];
    for (const type of types) {
      const mult = runBreakeven(baseCfg, type, engineByScenario.base);
      if (mult != null) {
        out[type] = { mult, lossPct: pool.eclRate * mult };
      }
    }
    return out;
  }, [buildEngineConfig, engineByScenario, pool.eclRate]);

  // Originator economics
  const e = activeEngine;
  const upfrontM = pool.outstandingM * (1 - ocPct / 100); // gross proceeds to originator
  const totalOrigM = upfrontM + e.cumOriginatorM + e.cumServicerM;
  // NPV: discount the entire originator cashflow stream at cost of funds.
  // The stream's month-0 entry already nets the pool-book cost vs note
  // proceeds, so no upfront add-back is needed.
  const originatorNPV = computeNPV(e.originatorCashflows || [], costOfFundsPa);

  // Tranche returns table
  const trancheRows = e.tranches.map(t => ({
    ...t,
    targetCoupon: tranches.find(x => x.type === t.type)?.couponPa || 0,
    irrPct: t.irr != null ? t.irr * 100 : null,
    walMonths: (() => {
      // Weighted average life — months weighted by principal-only cashflow.
      const principalCfs = t.cashflowsM.filter(c => c.amount > 0).slice(1); // exclude month-0 outflow
      const sum = principalCfs.reduce((s, c) => s + c.amount, 0);
      if (sum < 0.001) return null;
      return principalCfs.reduce((s, c) => s + (c.month * c.amount), 0) / sum;
    })(),
    modDurationYrs: (() => {
      // Modified duration: standard fixed-income formula at the realised yield.
      // ModDur = Σ (t × cf / (1+y)^t) / price / (1+y), with t in years.
      if (t.irr == null || t.irr <= -0.99) return null;
      const yMonthly = t.irr / 12;
      const flows = t.cashflowsM.slice(1); // exclude initial outflow at t=0
      const tYears = flows.map(c => c.month / 12);
      const pvs = flows.map((c, i) => c.amount / Math.pow(1 + yMonthly, c.month));
      const macauley = tYears.reduce((s, ty, i) => s + ty * pvs[i], 0) / Math.max(0.001, pvs.reduce((s, p) => s + p, 0));
      const modDur = macauley / (1 + t.irr);
      return isFinite(modDur) ? modDur : null;
    })(),
    cashOnCash: t.cumIntPaidM + t.cumPrPaidM > 0 ? (t.cumIntPaidM + t.cumPrPaidM) / t.initialM : null,
  }));

  // Viability tests
  const sr = e.tranches.find(t => t.type === 'Senior');
  const mz = e.tranches.find(t => t.type === 'Mezzanine');
  const tests = [
    { label: 'Senior interest never short', pass: (sr?.cumIntShortM || 0) < 0.01, value: formatMoney(sr?.cumIntShortM || 0, currency),
      tip: 'Sums senior interest shortfalls across all periods. Any non-zero shortfall means senior investors didn’t get their full coupon when due — a hard fail for the deal.' },
    { label: 'Senior principal repaid by maturity', pass: (sr?.finalM || 0) < 0.5, value: formatMoney(sr?.finalM || 0, currency),
      tip: 'Senior’s remaining notional at the end of the deal. Should be ≈ 0 if all principal was repaid. Non-zero = senior principal loss.' },
    { label: 'Senior break-even ≥ 2× base ECL', pass: breakEven.Senior?.mult >= 2.0, value: fmtMult(breakEven.Senior?.mult),
      tip: 'The loss multiple at which senior IRR hits zero. ≥2× means the senior tranche can absorb double the modelled base ECL before losing money — industry rule of thumb for credit cushion.' },
    { label: 'Senior realised yield ≥ target', pass: (sr?.irr || 0) >= ((tranches.find(t => t.type === 'Senior')?.couponPa || 0) / 100 - 0.001), value: sr?.irr ? fmtPct(sr.irr * 100, 2) : '—',
      tip: 'Realised senior IRR vs the target coupon. Under-coupon realised yield means senior investors are taking a haircut on what they were promised.' },
    { label: 'Originator residual positive', pass: e.cumOriginatorM > 0, value: formatMoney(e.cumOriginatorM, currency),
      tip: 'Total cash flowing to the originator across the deal (residual + EIS + servicer fees + retained tranche cashflows). Negative = originator loses money even before considering the loan book they gave up.' },
    { label: 'Cash trap events ≤ 6', pass: e.trapEvents <= 6, value: `${e.trapEvents} events`,
      tip: 'Number of periods where OC ratio fell below the trigger and cash was trapped. More than 6 suggests systematic stress — the OC cushion is too thin.' },
  ];
  const allPass = tests.every(t => t.pass);
  const seniorTestsPass = tests.slice(0, 2).every(t => t.pass) && tests[3].pass; // senior critical
  const verdict = allPass ? 'pass' : seniorTestsPass ? 'warn' : 'fail';
  const verdictLabel = allPass ? '✅ Viable' : seniorTestsPass ? '⚠ Marginal' : '❌ Not viable';

  // Compare scenario IDs
  const toggleCompare = (id) => {
    if (compareSelection.includes(id)) setCompareSelection(compareSelection.filter(x => x !== id));
    else if (compareSelection.length < 4) setCompareSelection([...compareSelection, id]);
  };

  return (
    <div className="struct-content">
        {/* Section 1: Deal Summary */}

        {/* Section 2: Scenario Tabs */}
        <div className="struct-section">
          <div className="struct-section__head">
            <div>
              <div className="struct-section__title">Scenario analysis</div>
              <div className="struct-section__sub">Apply stress overlays to the base waterfall and re-evaluate economics. Iterate the structure on the right rail until viable across scenarios.</div>
            </div>
            <button className="ghost-btn" onClick={() => setShowCompare(!showCompare)}>{showCompare ? 'Close compare' : 'Compare scenarios'}</button>
          </div>
          <div className="scenario-tabs">
            {scenarios.map(s => (
              <button key={s.id} className={`scenario-tab ${activeScenarioId === s.id ? 'is-active' : ''}`} onClick={() => setActiveScenarioId(s.id)}>
                {s.label}
                <span className="scenario-tab__sub">{fmtMult(s.lossMult)} ECL · {s.cprPct}% CPR · {s.haircutBps} bps</span>
              </button>
            ))}
            <button className="scenario-tab scenario-tab--add" onClick={() => setShowCustomPanel(true)}>+ Custom</button>
          </div>
        </div>

        {/* Custom scenario panel */}
        {showCustomPanel && (
          <div className="struct-section scenario-panel">
            <div className="struct-section__title">Custom scenario</div>
            <CustomScenarioForm onSave={(sc) => {
              const id = 'custom-' + Date.now();
              setScenarios([...scenarios, { ...sc, id, builtin: false }]);
              setActiveScenarioId(id);
              setShowCustomPanel(false);
              showToast('Custom scenario added');
            }} onCancel={() => setShowCustomPanel(false)} />
          </div>
        )}

        {/* Compare scenarios */}
        {showCompare && (
          <div className="struct-section">
            <div className="struct-section__title">Compare scenarios</div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              {scenarios.map(s => (
                <label key={s.id} className="pill-toggle">
                  <input type="checkbox" checked={compareSelection.includes(s.id)} onChange={() => toggleCompare(s.id)} disabled={!compareSelection.includes(s.id) && compareSelection.length >= 4} />
                  {s.label}
                </label>
              ))}
            </div>
            <table className="compare-table">
              <thead><tr><th>Metric</th>{compareSelection.map(id => <th key={id}>{scenarios.find(s => s.id === id)?.label || id}</th>)}</tr></thead>
              <tbody>
                {[
                  ['Loss multiplier', id => fmtMult(scenarios.find(s => s.id === id)?.lossMult)],
                  ['Cum pool losses', id => formatMoney(engineByScenario[id]?.cumLossesM, currency)],
                  ['Senior IRR', id => { const t = engineByScenario[id]?.tranches.find(x => x.type === 'Senior'); return t?.irr != null ? fmtPct(t.irr * 100, 2) : '—'; }],
                  ['Mezz IRR', id => { const t = engineByScenario[id]?.tranches.find(x => x.type === 'Mezzanine'); return t?.irr != null ? fmtPct(t.irr * 100, 2) : '—'; }],
                  ['Originator IRR', id => engineByScenario[id]?.originatorIRR != null ? fmtPct(engineByScenario[id].originatorIRR * 100, 2) : '—'],
                  ['Originator cash', id => formatMoney(engineByScenario[id]?.cumOriginatorM, currency)],
                  ['Cash trap events', id => engineByScenario[id]?.trapEvents],
                  ['Senior shortfall', id => formatMoney(engineByScenario[id]?.tranches.find(x=>x.type==='Senior')?.cumIntShortM || 0, currency)],
                ].map(([label, fn], i) => (
                  <tr key={i}><td>{label}</td>{compareSelection.map(id => <td key={id} className="mono-num">{fn(id)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Section 3: Tranche Returns */}
        <div className="struct-section">
          <div className="struct-section__title">Tranche-level returns <span className="muted" style={{ fontSize: 11, fontWeight: 400 }}>· {activeScenario.label}</span></div>
          <table className="returns-table">
            <thead><tr><th>Tranche</th><th>Notional</th><th>Target</th><th>Realised XIRR</th><th>Yield gap</th><th>WAL (m)<InfoTip>Weighted Average Life — months weighted by principal cashflow. Shorter WAL = earlier capital return.</InfoTip></th><th>Mod. dur. (yr)<InfoTip>Modified duration — sensitivity of price to interest-rate change at realised yield. Standard fixed-income duration formula.</InfoTip></th><th>Cash-on-cash<InfoTip>Total cash received ÷ initial notional. &gt;1 means total payments exceeded what was invested.</InfoTip></th><th>Worst shortfall</th></tr></thead>
            <tbody>
              {trancheRows.map(t => {
                const gap = t.irrPct != null ? t.irrPct - t.targetCoupon : null;
                return (
                  <tr key={t.name}>
                    <td>{t.name} <span className="muted">({t.type})</span></td>
                    <td className="mono-num">{formatMoney(t.initialM, currency)}</td>
                    <td className="mono-num">{fmtPct(t.targetCoupon, 2)}</td>
                    <td className="mono-num">{t.irrPct != null ? fmtPct(t.irrPct, 2) : '—'}</td>
                    <td className="mono-num" style={{ color: gap == null ? '' : gap >= 0 ? 'var(--emerald-700)' : 'var(--rose-700)' }}>{gap != null ? fmtPct(gap, 2) : '—'}</td>
                    <td className="mono-num">{t.walMonths != null ? t.walMonths.toFixed(1) : '—'}</td>
                    <td className="mono-num">{t.modDurationYrs != null ? t.modDurationYrs.toFixed(2) : '—'}</td>
                    <td className="mono-num">{t.cashOnCash != null ? fmtMult(t.cashOnCash) : '—'}</td>
                    <td className="mono-num">{t.worstShortMonth != null ? `M${t.worstShortMonth}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Section 4: Originator Economics */}
        <div className="struct-section">
          <div className="struct-section__title">Originator economics <span className="muted" style={{ fontSize: 11, fontWeight: 400 }}>· {activeScenario.label}</span></div>
          <div className="orig-econ">
            <div className="orig-econ__components">
              <div className="orig-econ__row"><span>Upfront cash advance</span><span className="mono-num">{formatMoney(upfrontM, currency)}</span></div>
              <div className="orig-econ__row"><span>Total servicing fees</span><span className="mono-num">{formatMoney(e.cumServicerM, currency)}</span></div>
              <div className="orig-econ__row"><span>Total residual + EIS</span><span className="mono-num">{formatMoney(e.cumOriginatorM, currency)}</span></div>
              {tranches.find(t => t.type === 'Junior' && t.retained) && (
                <>
                  <div className="orig-econ__row"><span>Junior interest received</span><span className="mono-num">{formatMoney(e.tranches.find(t => t.type === 'Junior')?.cumIntPaidM || 0, currency)}</span></div>
                  {juniorForm === 'Subordinated Note' && <div className="orig-econ__row"><span>Junior principal returned</span><span className="mono-num">{formatMoney(e.tranches.find(t => t.type === 'Junior')?.cumPrPaidM || 0, currency)}</span></div>}
                  {juniorForm === 'Cash FD' && <div className="orig-econ__row"><span>Junior FD released (net)</span><span className="mono-num">{formatMoney(Math.max(0, (e.tranches.find(t => t.type === 'Junior')?.initialM || 0) - e.cumLossesM), currency)}</span></div>}
                </>
              )}
              <div className="orig-econ__row orig-econ__row--total"><span>Total originator cashflow</span><span className="mono-num">{formatMoney(totalOrigM, currency)}</span></div>
            </div>
            <div className="orig-econ__metrics">
              <div className="kpi-cell"><div className="mini-eyebrow">Originator IRR<InfoTip>Internal rate of return on the originator's full cashflow stream (upfront proceeds − pool transferred + residual + EIS + retained tranche cashflows + FD release / FLG calls). Comparable to the originator's cost of funds.</InfoTip></div><div className="mono-num">{e.originatorIRR != null ? fmtPct(e.originatorIRR * 100, 2) : '—'}</div></div>
              <div className="field"><label>Cost of funds (% p.a.)<InfoTip>Originator's funding cost — the discount rate used for NPV. If the originator's IRR ≥ cost of funds, the deal creates value above their funding cost.</InfoTip></label><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.25" value={costOfFundsPa} disabled={ro} onChange={ev => setCostOfFundsPa(parseFloat(ev.target.value) || 0)} /><span className="tt-suffix">%</span></div></div>
              <div className="kpi-cell"><div className="mini-eyebrow">NPV @ cost of funds<InfoTip>Net Present Value of the originator's cashflow stream discounted at the cost of funds. Positive = deal creates value above the originator's funding hurdle. Negative = deal destroys value relative to alternative use of capital.</InfoTip></div><div className="mono-num" style={{ color: originatorNPV >= 0 ? 'var(--good-700)' : 'var(--bad-700)' }}>{originatorNPV != null ? formatMoney(originatorNPV, currency) : '—'}</div></div>
            </div>
          </div>
        </div>

        {/* Section 5: Break-Even Analysis */}
        <div className="struct-section">
          <div className="struct-section__title">Break-even analysis</div>
          <table className="breakeven-table">
            <thead><tr><th>Tranche</th><th>XIRR (active scenario)</th><th>Break-even loss rate</th><th>Multiple of base ECL</th></tr></thead>
            <tbody>
              <tr><td>Senior</td><td className="mono-num">{sr?.irr != null ? fmtPct(sr.irr * 100, 2) : '—'}</td><td className="mono-num">{breakEven.Senior ? fmtPct(breakEven.Senior.lossPct, 2) : '—'}</td><td className="mono-num">{breakEven.Senior ? fmtMult(breakEven.Senior.mult) : '—'}</td></tr>
              <tr><td>Mezzanine</td><td className="mono-num">{mz?.irr != null ? fmtPct(mz.irr * 100, 2) : '—'}</td><td className="mono-num">{breakEven.Mezzanine ? fmtPct(breakEven.Mezzanine.lossPct, 2) : '—'}</td><td className="mono-num">{breakEven.Mezzanine ? fmtMult(breakEven.Mezzanine.mult) : '—'}</td></tr>
              <tr><td>Originator residual</td><td className="mono-num">{e.originatorIRR != null ? fmtPct(e.originatorIRR * 100, 2) : '—'}</td><td colSpan={2} className="muted">Originator absorbs first losses via junior buffer</td></tr>
            </tbody>
          </table>
          <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>Reading: e.g. "Senior breaks even at {breakEven.Senior ? fmtMult(breakEven.Senior.mult) : '—'} the base ECL rate" — credit enhancement protects senior up to {breakEven.Senior ? fmtMult(breakEven.Senior.mult) : '—'} expected losses before impairment.</div>
        </div>

        {/* Section 6: Viability Verdict — promoted to a hero banner */}
        <div className={`viability-hero viability-hero--${verdict}`}>
          <div className="viability-hero__top">
            <div className="viability-hero__verdict">{verdictLabel}<InfoTip width={300}><strong>Viable</strong>: all 6 tests pass.<br/><strong>Marginal</strong>: senior tests pass but at least one non-senior test fails — the deal works for senior investors but originator economics are weak.<br/><strong>Not viable</strong>: at least one senior test fails — senior investors take a loss; deal cannot ship.</InfoTip></div>
            <div className="viability-hero__sub">Structural viability · {activeScenario.label}</div>
          </div>
          <div className="viability-tests">
            {tests.map((t, i) => (
              <div key={i} className={`viability-test viability-test--${t.pass ? 'pass' : 'fail'}`}>
                <span className="viability-test__icon">{t.pass ? '✓' : '✗'}</span>
                <span className="viability-test__label">{t.label}{t.tip && <InfoTip width={280}>{t.tip}</InfoTip>}</span>
                <span className="viability-test__value mono-num">{t.value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Section 8: Cross-cutting headline KPIs (deduped — items
            already shown in Tranche Returns / Break-Even / Originator
            Economics are dropped). */}
        <div className="struct-section">
          <div className="struct-section__head">
            <div className="struct-section__title">Deal-level headline KPIs <span className="muted" style={{ fontSize: 11, fontWeight: 400 }}>· always Base scenario</span></div>
          </div>
          <div className="kpi-grid">
            <div className="kpi-cell"><div className="mini-eyebrow">Senior credit enhancement</div><div className="mono-num">{(parseFloat(ocPct) + (tranches.find(t=>t.type==='Junior')?.sizePct || 0) + reserveFloor).toFixed(1)}%</div></div>
            <div className="kpi-cell"><div className="mini-eyebrow">Pool WAC</div><div className="mono-num">{pool.wacAnnual.toFixed(2)}%</div></div>
            <div className="kpi-cell"><div className="mini-eyebrow">Spread over WAC</div><div className="mono-num">{spreadOverWAC.toFixed(2)}%</div></div>
            <div className="kpi-cell"><div className="mini-eyebrow">Cum pool losses (base)</div><div className="mono-num">{formatMoney(engineByScenario.base?.cumLossesM, currency)}</div></div>
            <div className="kpi-cell"><div className="mini-eyebrow">Cash trap events (base)</div><div className="mono-num">{engineByScenario.base?.trapEvents}</div></div>
          </div>
        </div>

        <div className="struct-footer">
          <button className="ghost-btn" onClick={onBack}>← Back</button>
          <button
            className="primary-btn"
            disabled={!allPass || locked}
            onClick={onLock}
            title={!allPass ? `Cannot lock — ${tests.filter(t => !t.pass).length} viability test${tests.filter(t => !t.pass).length === 1 ? '' : 's'} failing. Iterate the structure to fix.` : (locked ? 'Already locked' : 'Lock structure for the Deal Note')}
          >
            {locked ? 'Locked' : 'Lock structure'}
          </button>
        </div>
    </div>
  );
}

const IterateField = ({ label, value, onChange, disabled, suffix = '', step = 0.5 }) => (
  <div className="field">
    <label>{label}</label>
    <div className="tt-input-with-suffix">
      <input className="tt-input tt-input--num" type="number" step={step} value={value || 0} disabled={disabled} onChange={e => onChange(parseFloat(e.target.value) || 0)} />
      <span className="tt-suffix">{suffix}</span>
    </div>
  </div>
);

const CustomScenarioForm = ({ onSave, onCancel }) => {
  const [name, setName] = React.useState('Custom 1');
  const [lossMult, setLossMult] = React.useState(1.5);
  const [cprPct, setCprPct] = React.useState(5);
  const [haircutBps, setHaircutBps] = React.useState(50);
  const [timing, setTiming] = React.useState('Front');
  const [timingPivotMonth, setTimingPivotMonth] = React.useState(12);
  const [shockMonth, setShockMonth] = React.useState('');
  const [shockPct, setShockPct] = React.useState(0);
  return (
    <div>
      <div className="form-grid form-grid--3">
        <div className="field"><label>Name</label><input className="tt-input" type="text" value={name} onChange={e => setName(e.target.value)} /></div>
        <div className="field"><label>Loss multiplier<InfoTip>Multiplier on base ECL. 1.5× means losses run 50% higher than base; 2.0× double.</InfoTip></label><input className="tt-input tt-input--num" type="number" step="0.1" value={lossMult} onChange={e => setLossMult(parseFloat(e.target.value) || 1)} /></div>
        <div className="field"><label>CPR (%/yr)<InfoTip>Constant Prepayment Rate — annualised. 5% CPR means ~0.43%/month of pool prepays. Prepayments shorten WAL and reduce interest income.</InfoTip></label><input className="tt-input tt-input--num" type="number" value={cprPct} onChange={e => setCprPct(parseFloat(e.target.value) || 0)} /></div>
        <div className="field"><label>Yield haircut (bps)<InfoTip>Reduces pool WAC by this many bps. Positive = stress (yield cut). Models compression in lending margins.</InfoTip></label><input className="tt-input tt-input--num" type="number" value={haircutBps} onChange={e => setHaircutBps(parseInt(e.target.value) || 0)} /></div>
        <div className="field"><label>Loss timing<InfoTip><strong>Uniform:</strong> losses spread evenly across deal life.<br/><strong>Front:</strong> 1.6× losses before pivot month, 0.4× after — captures early failures.<br/><strong>Back:</strong> 0.4× before, 1.6× after — captures late seasoning defaults.</InfoTip></label><select className="tt-select" value={timing} onChange={e => setTiming(e.target.value)}><option>Uniform</option><option>Front</option><option>Back</option></select></div>
        {timing !== 'Uniform' && (
          <div className="field"><label>Timing pivot month<InfoTip>The month where the Front/Back loss profile flips. Default 12 means stress concentration changes at the 1-year mark.</InfoTip></label><input className="tt-input tt-input--num" type="number" value={timingPivotMonth} onChange={e => setTimingPivotMonth(parseInt(e.target.value) || 12)} /></div>
        )}
        <div className="field"><label>Shock month (optional)<InfoTip>Inject a one-off loss spike at this month. Use for modelling specific shock events.</InfoTip></label><input className="tt-input tt-input--num" type="number" value={shockMonth} placeholder="e.g. 6" onChange={e => setShockMonth(e.target.value)} /></div>
        {shockMonth && <div className="field"><label>Shock loss %</label><input className="tt-input tt-input--num" type="number" value={shockPct} onChange={e => setShockPct(parseFloat(e.target.value) || 0)} /></div>}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="primary-btn" onClick={() => onSave({ label: name, lossMult, cprPct, haircutBps, timing, timingPivotMonth, shockMonth: shockMonth ? parseInt(shockMonth) : null, shockPct })}>Save scenario</button>
        <button className="ghost-btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
};
// ============ Screen: Term Loan Structure (M2-C7) ============
function TermLoanScreen(props) {
  const {
    partC, currency, locked,
    chargeType, setChargeType, floatingRules, setFloatingRules, filterFields,
    termLoan, setTermLoan,
    onBack, onLock, showToast,
  } = props;
  const ro = locked;
  const pool = partC.pool;

  const [activeScId, setActiveScId] = React.useState('base');
  const [scenarios, setLocalScenarios] = React.useState(partC.scenarioPresets.map(s => ({ ...s })));
  const [showCustomTL, setShowCustomTL] = React.useState(false);
  const [showCompareTL, setShowCompareTL] = React.useState(false);
  const [compSel, setCompSel] = React.useState(['base', 'mild', 'severe']);

  const update = (patch) => setTermLoan({ ...termLoan, ...patch });
  // Default loan amount when chargeType chosen
  React.useEffect(() => {
    if (chargeType && termLoan.loanAmountM === partC.defaultTermLoan.loanAmountM) {
      // first time — keep default
    }
  }, [chargeType]);

  const buildTLConfig = (overlay = {}) => ({
    pool, loanAmountM: termLoan.loanAmountM, advanceRate: termLoan.advanceRate,
    couponPa: termLoan.couponPa, tenorMonths: termLoan.tenorMonths,
    repaymentType: termLoan.repaymentType, acrFloor: termLoan.acrFloor,
    costOfFundsPa: termLoan.costOfFundsPa,
    chargeType,
    acrBreachAction: termLoan.acrBreachAction,
    curePeriodDays: termLoan.curePeriodDays,
    originationFee: termLoan.originationFee,
    prepaymentPenalty: typeof termLoan.prepaymentPenalty === 'string'
      ? (parseFloat(termLoan.prepaymentPenalty) || 0)
      : (termLoan.prepaymentPenalty || 0),
    dayCount: termLoan.dayCount,
    repaymentFrequency: termLoan.repaymentFrequency,
    eligibilityRules: floatingRules,
    ...overlay,
  });
  const engineByScenario = React.useMemo(() => {
    const out = {};
    for (const s of scenarios) {
      out[s.id] = runTermLoanEngine(buildTLConfig({
        lossMult: s.lossMult, cprPct: s.cprPct, haircutBps: s.haircutBps,
        timing: s.timing, timingPivotMonth: s.timingPivotMonth,
        shockMonth: s.shockMonth, shockPct: s.shockPct,
      }));
    }
    return out;
  }, [scenarios, termLoan]);
  const e = engineByScenario[activeScId];
  const activeSc = scenarios.find(s => s.id === activeScId);

  // Break-even loss for term loan: where lender XIRR drops to COF
  const breakEvenMult = React.useMemo(() => {
    let lo = 1.0, hi = 10.0, last = null;
    const cofRate = termLoan.costOfFundsPa / 100;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      const r = runTermLoanEngine(buildTLConfig({ lossMult: mid }));
      last = mid;
      if (r.lenderIRR == null || r.lenderIRR <= cofRate) hi = mid; else lo = mid;
    }
    return last;
  }, [termLoan]);

  // Viability for active scenario
  const tests = [
    { label: 'Loan principal fully repaid', pass: e?.periods.length > 0 && (e.periods[e.periods.length - 1]?.closing || 0) < 0.5, value: formatMoney(e?.periods[e.periods.length - 1]?.closing || 0, currency) },
    { label: 'ACR never breached', pass: (e?.acrBreaches || 0) === 0, value: `${e?.acrBreaches || 0} breaches` },
    { label: `Lender XIRR ≥ COF + ${termLoan.spreadTargetBps} bps`, pass: e?.lenderIRR != null && e.lenderIRR >= (termLoan.costOfFundsPa + termLoan.spreadTargetBps / 100) / 100, value: e?.lenderIRR != null ? fmtPct(e.lenderIRR * 100, 2) : '—' },
    { label: 'Break-even ≥ 1.5× base ECL', pass: breakEvenMult >= 1.5, value: fmtMult(breakEvenMult) },
  ];
  const allPass = tests.every(t => t.pass);
  const verdict = allPass ? 'pass' : tests[0].pass && tests[2].pass ? 'warn' : 'fail';
  const verdictLabel = allPass ? '✅ Viable' : verdict === 'warn' ? '⚠ Marginal' : '❌ Not viable';

  return (
    <div className="struct-content struct-rail-grid">
      <div className="struct-rail-main">

        {/* Section 2: Charge Type */}
        <div className="struct-section">
          <div className="struct-section__title">Charge type<InfoTip width={280}><strong>Fixed charge:</strong> specific receivables in the pool snapshot are pledged as collateral. Borrower can't dispose of or replace them without lender consent. Tighter security but operationally restrictive.<br/><br/><strong>Floating charge:</strong> general security over a class of assets (defined by eligibility rules below). Borrower retains operational freedom; charge crystallises on default.</InfoTip></div>
          <div className="struct-section__sub">First decision for a Term Loan. Determines whether the borrower can replace receivables during the loan term.</div>
          <div className="pill-toggle-group">
            <button className={`pill-toggle-btn ${chargeType === 'fixed' ? 'is-active' : ''}`} disabled={ro} onClick={() => setChargeType('fixed')}>Fixed charge</button>
            <button className={`pill-toggle-btn ${chargeType === 'floating' ? 'is-active' : ''}`} disabled={ro} onClick={() => setChargeType('floating')}>Floating charge</button>
          </div>
          {chargeType === 'fixed' && (
            <div className="info-banner" style={{ marginTop: 12 }}>
              <Icon name="check" size={14} /> <span>Fixed charge: the specific receivables in the approved pool snapshot at deal close are pledged. No replenishment criteria required.</span>
            </div>
          )}
          {chargeType === 'floating' && (
            <div style={{ marginTop: 12 }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>These criteria define the class of receivables that the floating charge attaches to. The borrower may originate, modify, or dispose of receivables freely within this class — the charge crystallises on default over whatever assets meet these criteria at that time.</div>
              <PoolRuleBuilder groups={floatingRules} onChange={setFloatingRules} fields={filterFields} />
            </div>
          )}
        </div>

        {chargeType && (
          <>
            {/* Section 3: Loan Economics */}
            <div className="struct-section">
              <div className="struct-section__title">Loan economics</div>
              <div className="form-grid form-grid--4">
                <div className="field"><label>Loan amount (M)</label><input className="tt-input tt-input--num" type="number" value={termLoan.loanAmountM} disabled={ro} onChange={e => update({ loanAmountM: parseFloat(e.target.value) || 0 })} /></div>
                <div className="field"><label>Advance rate</label><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" value={termLoan.advanceRate} disabled={ro} onChange={e => update({ advanceRate: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">%</span></div></div>
                <div className="field"><label>Coupon (% p.a.)</label><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.25" value={termLoan.couponPa} disabled={ro} onChange={e => update({ couponPa: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">%</span></div></div>
                <div className="field"><label>Day count</label><select className="tt-select" value={termLoan.dayCount} disabled={ro} onChange={e => update({ dayCount: e.target.value })}><option>Act/365</option><option>Act/360</option><option>30/360</option></select></div>
                <div className="field"><label>Repayment frequency</label><select className="tt-select" value={termLoan.repaymentFrequency} disabled={ro} onChange={e => update({ repaymentFrequency: e.target.value })}><option>Monthly</option><option>Quarterly</option><option>Bullet</option></select></div>
                <div className="field"><label>Tenor (months)</label><input className="tt-input tt-input--num" type="number" value={termLoan.tenorMonths} disabled={ro} onChange={e => update({ tenorMonths: parseInt(e.target.value) || 0 })} /></div>
                <div className="field"><label>Repayment type</label><select className="tt-select" value={termLoan.repaymentType} disabled={ro} onChange={e => update({ repaymentType: e.target.value })}><option>Equal P+I</option><option>Equal principal + interest</option><option>Bullet</option><option>Custom schedule</option></select></div>
                <div className="field"><label>First payment date</label><input className="tt-input" type="date" value={termLoan.firstPaymentDate} disabled={ro} onChange={e => update({ firstPaymentDate: e.target.value })} /></div>
                <div className="field"><label>Origination fee</label><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.25" value={termLoan.originationFee} disabled={ro} onChange={e => update({ originationFee: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">%</span></div></div>
                <div className="field"><label>Prepayment penalty</label><input className="tt-input" type="text" value={termLoan.prepaymentPenalty} disabled={ro} onChange={e => update({ prepaymentPenalty: e.target.value })} /></div>
              </div>
            </div>

            {/* Section 4: Security Parameters */}
            <div className="struct-section">
              <div className="struct-section__title">Security parameters</div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>Covenant configuration is out of scope here — covenants are configured and monitored in Module 7 (ki Monitor).</div>
              <div className="form-grid form-grid--3">
                <div className="field"><label>ACR floor<InfoTip>Asset Cover Ratio floor = pool collateral ÷ loan outstanding. Minimum cover the lender requires the borrower to maintain. Typical: 1.10× to 1.25×. Falling below triggers the breach action below.</InfoTip></label><div className="tt-input-with-suffix"><input className="tt-input tt-input--num" type="number" step="0.05" value={termLoan.acrFloor} disabled={ro} onChange={e => update({ acrFloor: parseFloat(e.target.value) || 0 })} /><span className="tt-suffix">×</span></div></div>
                <div className="field"><label>ACR breach action<InfoTip>What happens if ACR falls below floor: <strong>Cash sweep</strong> diverts pool collections to early loan paydown. <strong>Top-up cash:</strong> borrower must add cash. <strong>Top-up receivables:</strong> borrower must add eligible receivables. <strong>Default trigger:</strong> ends the loan after the cure period.</InfoTip></label><select className="tt-select" value={termLoan.acrBreachAction} disabled={ro} onChange={e => update({ acrBreachAction: e.target.value })}><option>Cash sweep</option><option>Borrower top-up cash</option><option>Borrower top-up receivables</option><option>Default trigger</option></select></div>
                <div className="field"><label>Cure period (days)</label><input className="tt-input tt-input--num" type="number" value={termLoan.curePeriodDays} disabled={ro} onChange={e => update({ curePeriodDays: parseInt(e.target.value) || 0 })} /></div>
              </div>
            </div>

            {/* Section 5: Repayment Schedule */}
            <div className="struct-section">
              <div className="struct-section__head">
                <div className="struct-section__title">Repayment schedule</div>
                <button className="ghost-btn" onClick={() => alert('Schedule export — would generate .xlsx and .pdf in production')}>Download schedule</button>
              </div>
              <div className="sched-table-wrap">
                <table className="sched-table">
                  <thead><tr><th>Month</th><th>Opening</th><th>Interest</th><th>Principal</th><th>Closing</th><th>Pool balance</th><th>ACR (projected)</th></tr></thead>
                  <tbody>
                    {(engineByScenario.base?.periods || []).map(p => (
                      <tr key={p.month} className={p.acrBreach ? 'sched-trap' : ''}>
                        <td className="mono-num">M{p.month}</td>
                        <td className="mono-num">{formatMoney(p.opening, currency)}</td>
                        <td className="mono-num">({formatMoney(p.interestM, currency)})</td>
                        <td className="mono-num">({formatMoney(p.principalM, currency)})</td>
                        <td className="mono-num">{formatMoney(p.closing, currency)}</td>
                        <td className="mono-num">{formatMoney(p.poolBalanceM, currency)}</td>
                        <td className="mono-num" style={{ color: p.acrBreach ? 'var(--rose-700)' : '' }}>{p.acr != null ? fmtMult(p.acr) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 6: Lender Economics & Scenario Analysis */}
            <div className="struct-section">
              <div className="struct-section__head">
                <div>
                  <div className="struct-section__title">Lender economics & scenario analysis</div>
                  <div className="struct-section__sub">Apply stress overlays to the repayment + collateral evolution. Iterate on the right rail.</div>
                </div>
                <button className="ghost-btn" onClick={() => setShowCompareTL(!showCompareTL)}>{showCompareTL ? 'Close compare' : 'Compare scenarios'}</button>
              </div>
              <div className="scenario-tabs">
                {scenarios.map(s => (
                  <button key={s.id} className={`scenario-tab ${activeScId === s.id ? 'is-active' : ''}`} onClick={() => setActiveScId(s.id)}>
                    {s.label}
                    <span className="scenario-tab__sub">{fmtMult(s.lossMult)} ECL · {s.cprPct}% CPR · {s.haircutBps} bps</span>
                  </button>
                ))}
                <button className="scenario-tab scenario-tab--add" onClick={() => setShowCustomTL(true)}>+ Custom</button>
              </div>

              {showCustomTL && (
                <div className="scenario-panel" style={{ marginTop: 12 }}>
                  <div className="struct-section__title">Custom scenario</div>
                  <CustomScenarioForm onSave={(sc) => {
                    const id = 'custom-' + Date.now();
                    setLocalScenarios([...scenarios, { ...sc, id, builtin: false }]);
                    setActiveScId(id);
                    setShowCustomTL(false);
                    showToast('Custom scenario added');
                  }} onCancel={() => setShowCustomTL(false)} />
                </div>
              )}

              {showCompareTL && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                    {scenarios.map(s => (
                      <label key={s.id} className="pill-toggle">
                        <input type="checkbox" checked={compSel.includes(s.id)} onChange={() => {
                          if (compSel.includes(s.id)) setCompSel(compSel.filter(x => x !== s.id));
                          else if (compSel.length < 4) setCompSel([...compSel, s.id]);
                        }} disabled={!compSel.includes(s.id) && compSel.length >= 4} />
                        {s.label}
                      </label>
                    ))}
                  </div>
                  <table className="compare-table">
                    <thead><tr><th>Metric</th>{compSel.map(id => <th key={id}>{scenarios.find(s => s.id === id)?.label}</th>)}</tr></thead>
                    <tbody>
                      {[
                        ['Lender XIRR', id => engineByScenario[id]?.lenderIRR != null ? fmtPct(engineByScenario[id].lenderIRR * 100, 2) : '—'],
                        ['Worst ACR', id => fmtMult(engineByScenario[id]?.worstACR)],
                        ['ACR breaches', id => engineByScenario[id]?.acrBreaches],
                        ['Cum pool losses', id => formatMoney(engineByScenario[id]?.cumPoolLossesM, currency)],
                      ].map(([label, fn], i) => (
                        <tr key={i}><td>{label}</td>{compSel.map(id => <td key={id} className="mono-num">{fn(id)}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="kpi-grid" style={{ marginTop: 16 }}>
                <div className="kpi-cell"><div className="mini-eyebrow">Lender realised XIRR</div><div className="mono-num">{e?.lenderIRR != null ? fmtPct(e.lenderIRR * 100, 2) : '—'}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">NPV @ COF</div><div className="mono-num">—</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Spread over COF</div><div className="mono-num">{e?.lenderIRR != null ? fmtPct((e.lenderIRR * 100) - termLoan.costOfFundsPa, 2) : '—'}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Worst projected ACR</div><div className="mono-num">{fmtMult(e?.worstACR)}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">ACR breach periods</div><div className="mono-num">{e?.acrBreaches || 0}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Cum pool losses</div><div className="mono-num">{formatMoney(e?.cumPoolLossesM, currency)}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Break-even loss multiple</div><div className="mono-num">{fmtMult(breakEvenMult)}</div></div>
              </div>
            </div>

            {/* Viability verdict */}
            <div className="struct-section">
              <div className="struct-section__title">Structural viability verdict <span className="muted" style={{ fontSize: 11, fontWeight: 400 }}>· {activeSc?.label}</span></div>
              <div className="viability-tests">
                {tests.map((t, i) => (
                  <div key={i} className={`viability-test viability-test--${t.pass ? 'pass' : 'fail'}`}>
                    <span className="viability-test__icon">{t.pass ? '✓' : '✗'}</span>
                    <span className="viability-test__label">{t.label}</span>
                    <span className="viability-test__value mono-num">{t.value}</span>
                  </div>
                ))}
              </div>
              <div className={`verdict-badge verdict-badge--${verdict}`}>{verdictLabel}</div>
            </div>

            {/* Section 8: Headline KPIs */}
            <div className="struct-section">
              <div className="struct-section__head">
                <div className="struct-section__title">Deal-level headline KPIs <span className="muted" style={{ fontSize: 11, fontWeight: 400 }}>· always Base scenario</span></div>
                  </div>
              <div className="kpi-grid">
                <div className="kpi-cell"><div className="mini-eyebrow">Loan amount</div><div className="mono-num">{formatMoney(termLoan.loanAmountM, currency)}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Advance rate</div><div className="mono-num">{termLoan.advanceRate}%</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Coupon</div><div className="mono-num">{termLoan.couponPa.toFixed(2)}%</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Tenor</div><div className="mono-num">{termLoan.tenorMonths}m</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">ACR floor</div><div className="mono-num">{fmtMult(termLoan.acrFloor)}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Charge type</div><div className="mono-num">{chargeType}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Lender XIRR (base)</div><div className="mono-num">{engineByScenario.base?.lenderIRR != null ? fmtPct(engineByScenario.base.lenderIRR * 100, 2) : '—'}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Spread over COF</div><div className="mono-num">{engineByScenario.base?.lenderIRR != null ? fmtPct(engineByScenario.base.lenderIRR * 100 - termLoan.costOfFundsPa, 2) : '—'}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Worst ACR (base)</div><div className="mono-num">{fmtMult(engineByScenario.base?.worstACR)}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Break-even multiple</div><div className="mono-num">{fmtMult(breakEvenMult)}</div></div>
                <div className="kpi-cell"><div className="mini-eyebrow">Cum pool losses (base)</div><div className="mono-num">{formatMoney(engineByScenario.base?.cumPoolLossesM, currency)}</div></div>
              </div>
            </div>

            <div className="struct-footer">
              <button className="ghost-btn" onClick={onBack}>← Back</button>
              <button
            className="primary-btn"
            disabled={!allPass || locked}
            onClick={onLock}
            title={!allPass ? `Cannot lock — ${tests.filter(t => !t.pass).length} viability test${tests.filter(t => !t.pass).length === 1 ? '' : 's'} failing. Iterate the structure to fix.` : (locked ? 'Already locked' : 'Lock structure for the Deal Note')}
          >
            {locked ? 'Locked' : 'Lock structure'}
          </button>
            </div>
          </>
        )}
      </div>

      {/* Iterate-on-structure side rail */}
      <aside className="struct-rail">
        <div className="struct-rail__head">
          <div className="struct-section__title">Iterate on structure</div>
          <div className="muted" style={{ fontSize: 11.5 }}>Edit live. Recomputes scenarios.</div>
        </div>
        <div className="struct-rail__body">
          <IterateField label="Loan amount (M)" value={termLoan.loanAmountM} disabled={ro} step={10} onChange={v => update({ loanAmountM: v })} suffix="M" />
          <IterateField label="Advance rate" value={termLoan.advanceRate} disabled={ro} step={1} onChange={v => update({ advanceRate: v })} suffix="%" />
          <IterateField label="Coupon" value={termLoan.couponPa} disabled={ro} step={0.25} onChange={v => update({ couponPa: v })} suffix="%" />
          <IterateField label="Tenor (months)" value={termLoan.tenorMonths} disabled={ro} step={1} onChange={v => update({ tenorMonths: v })} suffix="m" />
          <IterateField label="ACR floor" value={termLoan.acrFloor} disabled={ro} step={0.05} onChange={v => update({ acrFloor: v })} suffix="×" />
          <IterateField label="Cost of funds" value={termLoan.costOfFundsPa} disabled={ro} step={0.25} onChange={v => update({ costOfFundsPa: v })} suffix="%" />
          <IterateField label="Spread target (bps)" value={termLoan.spreadTargetBps} disabled={ro} step={25} onChange={v => update({ spreadTargetBps: v })} suffix="bps" />
        </div>
      </aside>
    </div>
  );
}

window.Structuring = Structuring;
