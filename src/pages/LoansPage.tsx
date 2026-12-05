import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Check, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  calculateReducingBalanceEmi,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  LOAN_TYPES,
  PAYMENT_METHODS,
  simulateAdditionalRepayment,
  sumMoney,
} from '../lib/finance.ts';
import type { EmiInstallmentRecord, LoanRecord, UserProfile } from '../types/finance.ts';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  Field,
  inputClass,
  Modal,
  SectionHeader,
  Surface,
} from '../components/UI.tsx';

interface LoansPageProps {
  user: UserProfile;
  onDataChanged: () => void;
}

export const LoansPage: React.FC<LoansPageProps> = ({ user, onDataChanged }) => {
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [selectedLoanId, setSelectedLoanId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'portfolio' | 'calculator' | 'prepay-sim'>('portfolio');
  const [detailTab, setDetailTab] = useState<'schedule' | 'payments'>('schedule');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Add Loan Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [loanName, setLoanName] = useState('');
  const [lenderName, setLenderName] = useState('');
  const [loanType, setLoanType] = useState('Personal');
  const [principalAmount, setPrincipalAmount] = useState('500000');
  const [annualInterestRate, setAnnualInterestRate] = useState('10.5');
  const [startDate, setStartDate] = useState(getTodayISO());
  const [tenureMonths, setTenureMonths] = useState('36');
  const [emiDueDay, setEmiDueDay] = useState('5');
  const [submitting, setSubmitting] = useState(false);

  // Record EMI Payment Modal
  const [payInstTarget, setPayInstTarget] = useState<{ loan: LoanRecord; inst: EmiInstallmentRecord } | null>(null);
  const [paidDate, setPaidDate] = useState(getTodayISO());
  const [payMethod, setPayMethod] = useState('Bank Transfer');
  const [payNotes, setPayNotes] = useState('');

  // Record Prepayment Modal
  const [prepayLoanTarget, setPrepayLoanTarget] = useState<LoanRecord | null>(null);
  const [prepayAmount, setPrepayAmount] = useState('');

  // Delete Loan
  const [deleteTarget, setDeleteTarget] = useState<LoanRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Standalone EMI Calculator state
  const [calcP, setCalcP] = useState(1000000);
  const [calcR, setCalcR] = useState(8.75);
  const [calcN, setCalcN] = useState(60);

  // Additional Repayment Simulator state
  const [simLoanId, setSimLoanId] = useState<number | ''>('');
  const [extraMonthly, setExtraMonthly] = useState(5000);
  const [lumpSum, setLumpSum] = useState(50000);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ loans: LoanRecord[] }>('/api/loans');
      setLoans(res.loans);
      if (res.loans.length > 0) {
        setSelectedLoanId((prev) => (prev && res.loans.some((l) => l.id === prev) ? prev : res.loans[0].id));
        setSimLoanId((prev) => (prev && res.loans.some((l) => l.id === prev) ? prev : res.loans[0].id));
      } else {
        setSelectedLoanId(null);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load loans.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const selectedLoan = useMemo(
    () => loans.find((l) => l.id === selectedLoanId) || null,
    [loans, selectedLoanId]
  );

  const formPreview = useMemo(
    () =>
      calculateReducingBalanceEmi(
        Number(principalAmount) || 0,
        Number(annualInterestRate) || 0,
        Number(tenureMonths) || 0
      ),
    [principalAmount, annualInterestRate, tenureMonths]
  );

  const calcResult = useMemo(
    () => calculateReducingBalanceEmi(calcP, calcR, calcN),
    [calcP, calcR, calcN]
  );

  const simLoan = useMemo(
    () => loans.find((l) => l.id === simLoanId) || loans[0] || null,
    [loans, simLoanId]
  );

  const simOutput = useMemo(() => {
    if (!simLoan || simLoan.outstandingNum <= 0) return null;
    return simulateAdditionalRepayment({
      outstandingPrincipal: simLoan.outstandingNum,
      annualInterestRate: simLoan.rateNum,
      currentEmi: simLoan.emiNum,
      extraMonthlyPayment: extraMonthly,
      lumpSumPayment: lumpSum,
      startDate: getTodayISO(),
      emiDueDay: simLoan.emiDueDay,
    });
  }, [simLoan, extraMonthly, lumpSum]);

  const totalOutstanding = sumMoney(loans.filter((l) => l.status === 'active').map((l) => l.outstandingNum));
  const totalMonthlyEmi = sumMoney(loans.filter((l) => l.status === 'active').map((l) => l.emiNum));
  const totalPrincipal = sumMoney(loans.map((l) => l.principalNum));

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/api/loans', {
        method: 'POST',
        body: {
          loanName,
          lenderName,
          loanType,
          principalAmount: Number(principalAmount),
          annualInterestRate: Number(annualInterestRate),
          startDate,
          tenureMonths: Number(tenureMonths),
          emiDueDay: Number(emiDueDay),
        },
      });
      setModalOpen(false);
      setLoanName('');
      setLenderName('');
      setSuccess('Loan and reducing-balance amortization schedule created.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to create loan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePayInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInstTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/loans/${payInstTarget.loan.id}/pay-installment`, {
        method: 'POST',
        body: {
          installmentId: payInstTarget.inst.id,
          paidDate,
          paymentMethod: payMethod,
          notes: payNotes,
        },
      });
      setPayInstTarget(null);
      setPayNotes('');
      setSuccess('EMI payment recorded and outstanding principal updated.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to record EMI payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordPrepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prepayLoanTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/loans/${prepayLoanTarget.id}/prepayment`, {
        method: 'POST',
        body: {
          amount: Number(prepayAmount),
          paidDate,
          paymentMethod: payMethod,
          notes: payNotes || 'Principal prepayment',
        },
      });
      setPrepayLoanTarget(null);
      setPrepayAmount('');
      setPayNotes('');
      setSuccess('Prepayment recorded and remaining schedule recalculated.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to record prepayment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteLoan = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/loans/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccess('Loan deleted.');
      await loadData();
      onDataChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete loan.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Loans & EMI"
        subtitle="Track reducing-balance loans, record installment payments, and simulate prepayment savings."
        actions={
          <Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            Add Loan
          </Button>
        }
      />

      {error && <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />}
      {success && <FeedbackBanner type="success" message={success} onDismiss={() => setSuccess(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Total Outstanding Principal</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#C77C75]">
            {formatCurrency(totalOutstanding, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Monthly EMI Commitments</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#D2A65F]">
            {formatCurrency(totalMonthlyEmi, user.currency)}
          </p>
        </Surface>
        <Surface className="p-5">
          <p className="text-xs text-[#A5A49A]">Original Borrowed Principal</p>
          <p className="mt-2 text-2xl font-mono tabular-nums font-semibold text-[#F3F0E8]">
            {formatCurrency(totalPrincipal, user.currency)}
          </p>
        </Surface>
      </div>

      {/* Mode tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#181916] border border-[#34352F] rounded w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('portfolio')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded cursor-pointer ${
            activeTab === 'portfolio' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
          }`}
        >
          Loan Portfolio & Schedule
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('calculator')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded cursor-pointer inline-flex items-center gap-1.5 ${
            activeTab === 'calculator' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
          }`}
        >
          <Calculator className="w-3.5 h-3.5" />
          EMI Calculator
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('prepay-sim')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded cursor-pointer inline-flex items-center gap-1.5 ${
            activeTab === 'prepay-sim' ? 'bg-[#272823] text-[#F3F0E8]' : 'text-[#A5A49A] hover:text-[#F3F0E8]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Additional Repayment Simulator
        </button>
      </div>

      {activeTab === 'calculator' ? (
        <Surface className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[#F3F0E8]">Reducing-Balance EMI Calculator</h2>
              <p className="text-xs text-[#77776F] mt-1 font-mono">
                EMI = P × r × (1 + r)^n / ((1 + r)^n − 1)
              </p>
            </div>
            <Field label={`Principal Amount (${user.currency})`}>
              <input
                type="number"
                min="1000"
                step="1000"
                value={calcP}
                onChange={(e) => setCalcP(Math.max(0, Number(e.target.value)))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Annual Interest Rate (%)">
              <input
                type="number"
                min="0"
                max="50"
                step="0.1"
                value={calcR}
                onChange={(e) => setCalcR(Math.max(0, Number(e.target.value)))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Loan Tenure (Months)">
              <input
                type="number"
                min="1"
                max="360"
                value={calcN}
                onChange={(e) => setCalcN(Math.max(1, Number(e.target.value)))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <div className="lg:col-span-6 bg-[#181916] border border-[#34352F] rounded p-6 flex flex-col justify-between space-y-6">
            <div>
              <p className="text-xs text-[#A5A49A]">Estimated Monthly EMI</p>
              <p className="mt-2 text-3xl font-mono tabular-nums font-semibold text-[#C6A66A]">
                {formatCurrency(calcResult.emi, user.currency, true)}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4 pt-4 border-t border-[#34352F]">
              <div>
                <p className="text-xs text-[#77776F]">Principal</p>
                <p className="mt-1 text-base font-mono tabular-nums text-[#F3F0E8]">
                  {formatCurrency(calcP, user.currency)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#77776F]">Total Interest Payable</p>
                <p className="mt-1 text-base font-mono tabular-nums text-[#C77C75]">
                  {formatCurrency(calcResult.totalInterest, user.currency)}
                </p>
              </div>
              <div className="col-span-2 pt-3 border-t border-[#34352F]">
                <p className="text-xs text-[#77776F]">Total Payable Amount</p>
                <p className="mt-1 text-xl font-mono tabular-nums font-semibold text-[#D8C69E]">
                  {formatCurrency(calcResult.totalPayable, user.currency)}
                </p>
              </div>
            </div>
          </div>
        </Surface>
      ) : activeTab === 'prepay-sim' ? (
        <div className="space-y-5">
          {loans.length === 0 ? (
            <EmptyState
              title="Add a loan to run repayment simulations"
              description="Simulate how extra monthly payments or a lump-sum prepayment reduce tenure and interest."
              actionLabel="Add Loan"
              onAction={() => setModalOpen(true)}
            />
          ) : (
            <Surface className="p-6 space-y-6">
              <div>
                <h2 className="text-base font-semibold text-[#F3F0E8]">
                  Additional Repayment Simulator (Estimate Only)
                </h2>
                <p className="text-xs text-[#A5A49A] mt-1">
                  All figures below are non-binding estimates and do not modify your recorded loan schedule.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Select Loan">
                  <select
                    value={simLoanId}
                    onChange={(e) => setSimLoanId(Number(e.target.value))}
                    className={inputClass}
                  >
                    {loans.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.loanName} ({formatCurrency(l.outstandingNum, user.currency)} remaining)
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={`Extra Monthly Payment (${user.currency})`}>
                  <input
                    type="number"
                    min="0"
                    step="500"
                    value={extraMonthly}
                    onChange={(e) => setExtraMonthly(Math.max(0, Number(e.target.value)))}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </Field>
                <Field label={`One-Time Lump-Sum Payment (${user.currency})`}>
                  <input
                    type="number"
                    min="0"
                    step="5000"
                    value={lumpSum}
                    onChange={(e) => setLumpSum(Math.max(0, Number(e.target.value)))}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </Field>
              </div>

              {simOutput && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2">
                    <div className="bg-[#181916] border border-[#34352F] rounded p-4">
                      <p className="text-xs text-[#77776F]">Estimated Tenure Reduction</p>
                      <p className="mt-1.5 text-xl font-mono tabular-nums font-semibold text-[#86A98B]">
                        {simOutput.monthsSaved} months
                      </p>
                      <p className="text-xs text-[#A5A49A] mt-1 font-mono tabular-nums">
                        {simOutput.baselineMonths} → {simOutput.revisedMonths} mos
                      </p>
                    </div>
                    <div className="bg-[#181916] border border-[#34352F] rounded p-4">
                      <p className="text-xs text-[#77776F]">Estimated Interest Savings</p>
                      <p className="mt-1.5 text-xl font-mono tabular-nums font-semibold text-[#C6A66A]">
                        {formatCurrency(simOutput.interestSaved, user.currency)}
                      </p>
                    </div>
                    <div className="bg-[#181916] border border-[#34352F] rounded p-4">
                      <p className="text-xs text-[#77776F]">Baseline Remaining Interest</p>
                      <p className="mt-1.5 text-lg font-mono tabular-nums text-[#A5A49A]">
                        {formatCurrency(simOutput.baselineInterest, user.currency)}
                      </p>
                    </div>
                    <div className="bg-[#181916] border border-[#34352F] rounded p-4">
                      <p className="text-xs text-[#77776F]">Revised Estimated Interest</p>
                      <p className="mt-1.5 text-lg font-mono tabular-nums text-[#F3F0E8]">
                        {formatCurrency(simOutput.revisedInterest, user.currency)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-[#A5A49A] mb-3">
                      Revised Estimated Repayment Schedule (First 12 Installments)
                    </h3>
                    <div className="overflow-x-auto border border-[#34352F] rounded">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[#34352F] bg-[#181916] text-[#77776F]">
                            <th className="py-2.5 px-4">#</th>
                            <th className="py-2.5 px-4">Est. Date</th>
                            <th className="py-2.5 px-4 text-right">Payment</th>
                            <th className="py-2.5 px-4 text-right">Principal</th>
                            <th className="py-2.5 px-4 text-right">Interest</th>
                            <th className="py-2.5 px-4 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#34352F]/70 font-mono tabular-nums">
                          {simOutput.revisedSchedule.slice(0, 12).map((row) => (
                            <tr key={row.installmentNumber}>
                              <td className="py-2.5 px-4 text-[#A5A49A]">{row.installmentNumber}</td>
                              <td className="py-2.5 px-4 text-[#A5A49A]">
                                {formatDateDisplay(row.dueDate, user.dateFormat)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#F3F0E8]">
                                {formatCurrency(row.emiAmount, user.currency, true)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#86A98B]">
                                {formatCurrency(row.principalComponent, user.currency, true)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#C77C75]">
                                {formatCurrency(row.interestComponent, user.currency, true)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-[#D8C69E]">
                                {formatCurrency(row.remainingPrincipal, user.currency, true)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </Surface>
          )}
        </div>
      ) : loading ? (
        <Surface className="p-6 text-sm text-[#A5A49A]">Loading loans and schedules...</Surface>
      ) : loans.length === 0 ? (
        <EmptyState
          title="No loans recorded"
          description="Add a personal, home, vehicle, education, or gold loan to generate a full reducing-balance repayment schedule."
          actionLabel="Add Loan"
          onAction={() => setModalOpen(true)}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Loan Selector List */}
          <div className="xl:col-span-4 space-y-3">
            {loans.map((l) => {
              const isSelected = l.id === selectedLoan?.id;
              return (
                <div
                  key={l.id}
                  onClick={() => setSelectedLoanId(l.id)}
                  className={`p-5 rounded-md border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#272823] border-[#C6A66A]'
                      : 'bg-[#20211E] border-[#34352F] hover:border-[#C6A66A]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#F3F0E8]">{l.loanName}</p>
                      <p className="text-xs text-[#A5A49A] mt-0.5">
                        {l.lenderName} · {l.loanType} · {l.rateNum}% p.a.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(l);
                      }}
                      aria-label={`Delete ${l.loanName}`}
                      className="p-1 text-[#77776F] hover:text-[#C77C75] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="mt-4 h-1.5 bg-[#181916] rounded overflow-hidden">
                    <div className="h-full bg-[#86A98B]" style={{ width: `${l.completionPct}%` }} />
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[#A5A49A]">
                      EMI: {formatCurrency(l.emiNum, user.currency)}
                    </span>
                    <span className="text-[#D8C69E]">{l.completionPct}% repaid</span>
                  </div>
                  <p className="mt-1 text-xs font-mono tabular-nums text-[#77776F]">
                    {l.paidCount} paid · {l.pendingCount} pending
                    {l.overdueCount > 0 && (
                      <span className="text-[#C77C75]"> · {l.overdueCount} overdue</span>
                    )}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Selected Loan Details & Amortization Table */}
          {selectedLoan && (
            <Surface className="xl:col-span-8 overflow-hidden">
              <div className="p-5 border-b border-[#34352F] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#F3F0E8]">{selectedLoan.loanName}</h2>
                  <p className="text-xs text-[#A5A49A] mt-0.5">
                    {selectedLoan.lenderName} · {selectedLoan.tenureMonths} months · Due day {selectedLoan.emiDueDay} ·{' '}
                    <span className={selectedLoan.status === 'closed' ? 'text-[#86A98B]' : 'text-[#D8C69E]'}>
                      {selectedLoan.status === 'closed' ? 'Closed' : 'Active'}
                    </span>
                  </p>
                </div>
                {selectedLoan.status === 'active' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setPrepayLoanTarget(selectedLoan);
                      setPaidDate(getTodayISO());
                    }}
                  >
                    Record Prepayment
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-5 border-b border-[#34352F] bg-[#181916]/50 text-xs">
                <div>
                  <p className="text-[#77776F]">Remaining Principal</p>
                  <p className="mt-1 text-sm font-mono tabular-nums font-semibold text-[#C77C75]">
                    {formatCurrency(selectedLoan.outstandingNum, user.currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[#77776F]">Monthly EMI</p>
                  <p className="mt-1 text-sm font-mono tabular-nums font-semibold text-[#D8C69E]">
                    {formatCurrency(selectedLoan.emiNum, user.currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[#77776F]">Total Interest</p>
                  <p className="mt-1 text-sm font-mono tabular-nums font-semibold text-[#F3F0E8]">
                    {formatCurrency(selectedLoan.totalInterest, user.currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[#77776F]">Total Payable</p>
                  <p className="mt-1 text-sm font-mono tabular-nums font-semibold text-[#F3F0E8]">
                    {formatCurrency(selectedLoan.totalPayable, user.currency)}
                  </p>
                </div>
              </div>

              <div className="px-5 pt-4 flex items-center gap-4 border-b border-[#34352F]">
                <button
                  type="button"
                  onClick={() => setDetailTab('schedule')}
                  className={`pb-3 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                    detailTab === 'schedule'
                      ? 'border-[#C6A66A] text-[#F3F0E8]'
                      : 'border-transparent text-[#A5A49A] hover:text-[#F3F0E8]'
                  }`}
                >
                  Repayment Schedule ({selectedLoan.installments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('payments')}
                  className={`pb-3 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                    detailTab === 'payments'
                      ? 'border-[#C6A66A] text-[#F3F0E8]'
                      : 'border-transparent text-[#A5A49A] hover:text-[#F3F0E8]'
                  }`}
                >
                  Recorded Payments ({selectedLoan.payments.length})
                </button>
              </div>

              {detailTab === 'schedule' ? (
                <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[#20211E] border-b border-[#34352F] text-[#77776F]">
                      <tr>
                        <th className="py-3 px-4">#</th>
                        <th className="py-3 px-3">Due Date</th>
                        <th className="py-3 px-3 text-right">EMI</th>
                        <th className="py-3 px-3 text-right">Principal</th>
                        <th className="py-3 px-3 text-right">Interest</th>
                        <th className="py-3 px-3 text-right">Balance</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#34352F]/70 font-mono tabular-nums">
                      {selectedLoan.installments.map((inst) => (
                        <tr key={inst.id} className="hover:bg-[#272823]/50">
                          <td className="py-2.5 px-4 text-[#A5A49A]">{inst.installmentNumber}</td>
                          <td className="py-2.5 px-3 text-[#F3F0E8] whitespace-nowrap">
                            {formatDateDisplay(inst.dueDate, user.dateFormat)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#F3F0E8]">
                            {formatCurrency(inst.emiNum, user.currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#86A98B]">
                            {formatCurrency(inst.principalNum, user.currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#A5A49A]">
                            {formatCurrency(inst.interestNum, user.currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#D8C69E]">
                            {formatCurrency(inst.remainingNum, user.currency)}
                          </td>
                          <td className="py-2.5 px-3 font-sans">
                            <span
                              className={
                                inst.status === 'paid'
                                  ? 'text-[#86A98B]'
                                  : inst.status === 'overdue'
                                    ? 'text-[#C77C75] font-medium'
                                    : 'text-[#D2A65F]'
                              }
                            >
                              {inst.status === 'paid'
                                ? 'Paid'
                                : inst.status === 'overdue'
                                  ? 'Overdue'
                                  : 'Pending'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-sans">
                            {inst.status !== 'paid' ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setPayInstTarget({ loan: selectedLoan, inst });
                                  setPaidDate(getTodayISO());
                                }}
                              >
                                <Check className="w-3 h-3" />
                                Record Payment
                              </Button>
                            ) : (
                              <span className="text-[11px] text-[#77776F] font-mono">
                                {formatDateDisplay(inst.paidDate, user.dateFormat)}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : selectedLoan.payments.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No payments recorded for this loan yet"
                    description="Installments remain pending until you explicitly record a payment."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#34352F] text-[#77776F]">
                        <th className="py-3 px-5">Paid Date</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Method</th>
                        <th className="py-3 px-4">Notes</th>
                        <th className="py-3 px-5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#34352F]/70">
                      {selectedLoan.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3 px-5 font-mono tabular-nums text-[#A5A49A]">
                            {formatDateDisplay(p.paidDate, user.dateFormat)}
                          </td>
                          <td className="py-3 px-4 capitalize text-[#D8C69E]">{p.paymentType}</td>
                          <td className="py-3 px-4 text-[#A5A49A]">{p.paymentMethod}</td>
                          <td className="py-3 px-4 text-[#77776F]">{p.notes || '—'}</td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums text-[#86A98B]">
                            {formatCurrency(p.amountNum, user.currency, true)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Surface>
          )}
        </div>
      )}

      {/* Create Loan Modal */}
      <Modal open={modalOpen} title="Add Loan" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreateLoan} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Loan Name" required>
              <input
                type="text"
                required
                value={loanName}
                onChange={(e) => setLoanName(e.target.value)}
                placeholder="e.g. Home Mortgage Loan"
                className={inputClass}
              />
            </Field>
            <Field label="Lender Name" required>
              <input
                type="text"
                required
                value={lenderName}
                onChange={(e) => setLenderName(e.target.value)}
                placeholder="e.g. HDFC Bank"
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Loan Type" required>
              <select value={loanType} onChange={(e) => setLoanType(e.target.value)} className={inputClass}>
                {LOAN_TYPES.map((lt) => (
                  <option key={lt} value={lt}>
                    {lt} Loan
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Principal Amount (${user.currency})`} required>
              <input
                type="number"
                required
                min="1000"
                step="100"
                value={principalAmount}
                onChange={(e) => setPrincipalAmount(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Annual Rate (%)" required>
              <input
                type="number"
                required
                min="0"
                max="60"
                step="0.05"
                value={annualInterestRate}
                onChange={(e) => setAnnualInterestRate(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Tenure (Months)" required>
              <input
                type="number"
                required
                min="1"
                max="480"
                value={tenureMonths}
                onChange={(e) => setTenureMonths(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
            <Field label="EMI Due Day (1-28)" required>
              <input
                type="number"
                required
                min="1"
                max="28"
                value={emiDueDay}
                onChange={(e) => setEmiDueDay(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <Field label="Loan Start Date" required>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className={inputClass}
            />
          </Field>

          <div className="bg-[#181916] border border-[#34352F] rounded p-3.5 flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-[#A5A49A]">Calculated Monthly EMI:</span>
            <span className="text-sm font-semibold text-[#C6A66A]">
              {formatCurrency(formPreview.emi, user.currency, true)}
            </span>
          </div>

          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Generating Schedule...' : 'Create Loan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Record EMI Payment Modal */}
      <Modal
        open={Boolean(payInstTarget)}
        title={`Record EMI #${payInstTarget?.inst.installmentNumber || ''} Payment`}
        onClose={() => setPayInstTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handlePayInstallment} className="space-y-4">
          <div className="bg-[#181916] border border-[#34352F] rounded p-3.5 text-xs space-y-1">
            <p className="text-[#A5A49A]">{payInstTarget?.loan.loanName}</p>
            <p className="text-base font-mono tabular-nums font-semibold text-[#D8C69E]">
              {formatCurrency(payInstTarget?.inst.emiNum ?? 0, user.currency, true)}
            </p>
            <p className="text-[#77776F] font-mono tabular-nums">
              Principal: {formatCurrency(payInstTarget?.inst.principalNum ?? 0, user.currency)} · Interest:{' '}
              {formatCurrency(payInstTarget?.inst.interestNum ?? 0, user.currency)}
            </p>
          </div>
          <Field label="Payment Date" required>
            <input
              type="date"
              required
              value={paidDate}
              onChange={(e) => setPaidDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Payment Method" required>
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={inputClass}>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notes">
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Optional reference number"
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setPayInstTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Recording...' : 'Confirm Payment'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Prepayment Modal */}
      <Modal
        open={Boolean(prepayLoanTarget)}
        title={`Record Prepayment — ${prepayLoanTarget?.loanName || ''}`}
        onClose={() => setPrepayLoanTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRecordPrepayment} className="space-y-4">
          <p className="text-xs text-[#A5A49A]">
            Remaining principal:{' '}
            <span className="font-mono tabular-nums text-[#F3F0E8]">
              {formatCurrency(prepayLoanTarget?.outstandingNum ?? 0, user.currency)}
            </span>
            . Recording a prepayment reduces principal and re-amortizes remaining installments.
          </p>
          <Field label={`Prepayment Amount (${user.currency})`} required>
            <input
              type="number"
              required
              min="1"
              max={prepayLoanTarget?.outstandingNum || undefined}
              step="0.01"
              value={prepayAmount}
              onChange={(e) => setPrepayAmount(e.target.value)}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </Field>
          <Field label="Payment Date" required>
            <input
              type="date"
              required
              value={paidDate}
              onChange={(e) => setPaidDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Payment Method" required>
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={inputClass}>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setPrepayLoanTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Applying...' : 'Record Prepayment'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Loan"
        message={`Permanently delete "${deleteTarget?.loanName}" along with its repayment schedule and payment history?`}
        confirmLabel="Delete Loan"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteLoan}
      />
    </div>
  );
};
