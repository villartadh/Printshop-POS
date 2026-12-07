import React, { useEffect, useRef, useState } from 'react';
import { Award, CheckCircle2, CreditCard, Plus, ScanBarcode, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  LOYALTY_REDEEM_VALUE_PER_POINT,
  calculateLoyaltyPoints,
  calculateLoyaltyRedemption,
  formatCurrency,
} from '../../shared/pricingEngine.ts';
import { calculateCheckoutRewardsProjection } from '../../shared/customerRewards.ts';
import type {
  Customer,
  PaymentEntry,
  PaymentMethodConfig,
  TaxBreakdownLine,
  TaxRegionRule,
  Transaction,
} from '../../shared/types.ts';
import { Button, Input, Select } from '../../components/ui/Primitives.tsx';
import { BottomSheet, Modal } from '../../components/ui/Overlays.tsx';

export interface CheckoutLoyaltyRedemption {
  pointsRedeemed: number;
  discountAmount: number;
}

interface CheckoutModalProps {
  open: boolean;
  onClose: () => void;
  totalAmount: number;
  taxAmount?: number;
  taxRegionName?: string;
  taxBreakdown?: TaxBreakdownLine[];
  regionalTaxRates?: TaxRegionRule[];
  selectedTaxRegionId?: string;
  onChangeTaxRegion?: (regionId: string) => void;
  customer?: Customer | null;
  customerTransactions?: Transaction[];
  customerName: string;
  hasLinkedCustomer?: boolean;
  customerAvailablePoints?: number;
  isMobileLayout: boolean;
  onScanMoreItems?: () => void;
  onCompletePayment: (
    payments: PaymentEntry[],
    allowPartial: boolean,
    loyaltyRedemption?: CheckoutLoyaltyRedemption,
  ) => Promise<void>;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  open,
  onClose,
  totalAmount,
  taxAmount = 0,
  taxRegionName,
  taxBreakdown = [],
  regionalTaxRates = [],
  selectedTaxRegionId = '',
  onChangeTaxRegion,
  customer = null,
  customerTransactions = [],
  customerName,
  hasLinkedCustomer = false,
  customerAvailablePoints = 0,
  isMobileLayout,
  onScanMoreItems,
  onCompletePayment,
}) => {
  const { settings, notify } = useApp();
  const enabledMethods = settings.paymentMethods.filter((m) => m.enabled);
  const taxCurr = settings.taxAndCurrency;

  const [selectedMethodId, setSelectedMethodId] = useState(enabledMethods[0]?.id || 'cash');
  const [tenderAmount, setTenderAmount] = useState<string>('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [operatorVerified, setOperatorVerified] = useState(false);
  const [splitPayments, setSplitPayments] = useState<PaymentEntry[]>([]);
  const [allowPartial, setAllowPartial] = useState(false);
  const [redeemEnabled, setRedeemEnabled] = useState(false);
  const [pointsToRedeemInput, setPointsToRedeemInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const wasOpenRef = useRef(false);
  const prevTotalAmountRef = useRef(totalAmount);
  const splitPaymentsCountRef = useRef(0);
  splitPaymentsCountRef.current = splitPayments.length;
  const defaultMethodId = enabledMethods[0]?.id || 'cash';

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setSelectedMethodId(defaultMethodId);
      setTenderAmount(totalAmount.toFixed(taxCurr.decimalPlaces));
      setReferenceNumber('');
      setOperatorVerified(false);
      setSplitPayments([]);
      setAllowPartial(false);
      setRedeemEnabled(false);
      setPointsToRedeemInput('');
    }
  }, [open, defaultMethodId, totalAmount, taxCurr.decimalPlaces]);

  useEffect(() => {
    if (!open) {
      prevTotalAmountRef.current = totalAmount;
      return;
    }
    if (prevTotalAmountRef.current !== totalAmount) {
      prevTotalAmountRef.current = totalAmount;
      if (splitPaymentsCountRef.current === 0) {
        const pts = redeemEnabled
          ? Math.max(0, Math.floor(Number(pointsToRedeemInput) || 0))
          : 0;
        const nextCalc = calculateLoyaltyRedemption(
          totalAmount,
          Math.max(0, Math.floor(customerAvailablePoints || 0)),
          pts,
          {
            transactionType: 'sale',
            hasCustomer: hasLinkedCustomer,
          },
        );
        setTenderAmount(nextCalc.finalTotalAmount.toFixed(taxCurr.decimalPlaces));
      }
    }
  }, [
    open,
    totalAmount,
    taxCurr.decimalPlaces,
    redeemEnabled,
    pointsToRedeemInput,
    customerAvailablePoints,
    hasLinkedCustomer,
  ]);

  if (!open) return null;

  const activeMethod: PaymentMethodConfig | undefined =
    enabledMethods.find((m) => m.id === selectedMethodId) || enabledMethods[0];

  const availablePoints = Math.max(0, Math.floor(customerAvailablePoints || 0));
  const maxRedemption = calculateLoyaltyRedemption(totalAmount, availablePoints, availablePoints, {
    transactionType: 'sale',
    hasCustomer: hasLinkedCustomer,
  });
  const canRedeemLoyalty =
    hasLinkedCustomer && availablePoints > 0 && maxRedemption.maxRedeemablePoints > 0;

  const parsedRequestedPoints = redeemEnabled
    ? Math.max(0, Math.floor(Number(pointsToRedeemInput) || 0))
    : 0;
  const rewardsProjection = calculateCheckoutRewardsProjection({
    customer,
    hasLinkedCustomer,
    availablePoints,
    transactions: customerTransactions,
    orderTotalBeforeLoyalty: totalAmount,
    pointsToRedeem: parsedRequestedPoints,
  });
  const loyaltyRedemption = {
    pointsRedeemed: rewardsProjection.pointsRedeemed,
    maxRedeemablePoints: rewardsProjection.maxRedeemablePoints,
    discountAmount: rewardsProjection.discountAmount,
    finalTotalAmount: rewardsProjection.payableTotal,
  };
  const payableTotal = loyaltyRedemption.finalTotalAmount;

  const paidSoFar = splitPayments.reduce((s, p) => s + p.amount, 0);
  const remainingBeforeCurrent = Math.max(0, Number((payableTotal - paidSoFar).toFixed(2)));
  const currentInputVal = Math.max(0, Number(tenderAmount) || 0);
  const totalEntered = Number((paidSoFar + currentInputVal).toFixed(2));
  const changeAmount = Math.max(0, Number((totalEntered - payableTotal).toFixed(2)));
  const balanceRemaining = Math.max(0, Number((payableTotal - totalEntered).toFixed(2)));

  const syncTenderAfterRedemption = (nextPoints: number) => {
    const nextCalc = calculateLoyaltyRedemption(totalAmount, availablePoints, nextPoints, {
      transactionType: 'sale',
      hasCustomer: hasLinkedCustomer,
    });
    const nextRem = Math.max(0, Number((nextCalc.finalTotalAmount - paidSoFar).toFixed(2)));
    setTenderAmount(nextRem.toFixed(taxCurr.decimalPlaces));
  };

  const handleToggleRedeem = (checked: boolean) => {
    setRedeemEnabled(checked);
    if (checked) {
      const initialPts = maxRedemption.maxRedeemablePoints;
      setPointsToRedeemInput(String(initialPts));
      syncTenderAfterRedemption(initialPts);
    } else {
      setPointsToRedeemInput('');
      syncTenderAfterRedemption(0);
    }
  };

  const handlePointsInputChange = (raw: string) => {
    const cleaned = raw === '' ? '' : String(Math.max(0, Math.floor(Number(raw) || 0)));
    const clampedNum = Math.min(
      maxRedemption.maxRedeemablePoints,
      Math.max(0, Math.floor(Number(cleaned) || 0)),
    );
    setPointsToRedeemInput(raw === '' ? '' : String(clampedNum));
    syncTenderAfterRedemption(raw === '' ? 0 : clampedNum);
  };

  const buildPaymentEntry = (): PaymentEntry | null => {
    if (!activeMethod || currentInputVal <= 0) return null;
    if (activeMethod.requiresReference && !referenceNumber.trim()) {
      notify(`Please enter a reference number for ${activeMethod.name}.`, 'error');
      return null;
    }
    return {
      id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      methodId: activeMethod.id,
      methodName: activeMethod.name,
      methodType: activeMethod.type,
      amount: currentInputVal,
      referenceNumber: referenceNumber.trim(),
      verificationStatus: activeMethod.requiresVerification
        ? operatorVerified
          ? 'verified'
          : 'pending_verification'
        : 'verified',
      paidAt: new Date().toISOString(),
    };
  };

  const handleAddSplit = () => {
    const entry = buildPaymentEntry();
    if (!entry) return;
    const nextList = [...splitPayments, entry];
    setSplitPayments(nextList);
    const nextRem = Math.max(
      0,
      Number((payableTotal - nextList.reduce((s, p) => s + p.amount, 0)).toFixed(2)),
    );
    setTenderAmount(nextRem > 0 ? nextRem.toFixed(taxCurr.decimalPlaces) : '0.00');
    setReferenceNumber('');
    setOperatorVerified(false);
  };

  const handleSubmit = async () => {
    const finalPayments = [...splitPayments];
    if (currentInputVal > 0) {
      const entry = buildPaymentEntry();
      if (!entry) return;
      finalPayments.push(entry);
    }

    const finalPaid = finalPayments.reduce((s, p) => s + p.amount, 0);
    if (!allowPartial && finalPaid + 0.001 < payableTotal) {
      notify(
        `Amount received is short by ${formatCurrency(payableTotal - finalPaid, taxCurr)}. Enable partial payment or collect full amount.`,
        'error',
      );
      return;
    }
    if (allowPartial && finalPayments.length === 0) {
      // Allow zero-deposit partial / pay later if explicitly toggled
    }

    setSubmitting(true);
    try {
      const redemptionPayload =
        loyaltyRedemption.pointsRedeemed > 0
          ? {
              pointsRedeemed: loyaltyRedemption.pointsRedeemed,
              discountAmount: loyaltyRedemption.discountAmount,
            }
          : undefined;
      await onCompletePayment(finalPayments, allowPartial, redemptionPayload);
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to complete payment.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const content = (
    <div className="space-y-4">
      <div className="p-4 rounded-xl bg-[var(--pos-nav-bg)] text-white flex items-center justify-between gap-3">
        <div>
          <div className="text-xs text-teal-200">Total Amount Due · {customerName}</div>
          <div className="text-2xl font-bold font-mono-num mt-0.5" data-testid="checkout-payable-total">
            {formatCurrency(payableTotal, taxCurr)}
          </div>
          {loyaltyRedemption.pointsRedeemed > 0 && (
            <div className="text-[11px] text-teal-200/95 mt-1 font-mono-num">
              Original {formatCurrency(totalAmount, taxCurr)} · Redeemed {loyaltyRedemption.pointsRedeemed} pts (-
              {formatCurrency(loyaltyRedemption.discountAmount, taxCurr)})
            </div>
          )}
          {hasLinkedCustomer && payableTotal > 0 && (
            <div className="text-[11px] text-teal-200/90 mt-1 font-mono-num">
              Earns +{calculateLoyaltyPoints(payableTotal, { transactionType: 'sale', hasCustomer: true })} loyalty pts
            </div>
          )}
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          {onScanMoreItems && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onScanMoreItems();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <ScanBarcode className="w-3.5 h-3.5" />
              Scan Item
            </button>
          )}
          {paidSoFar > 0 && (
            <div className="text-right">
              <div className="text-xs text-teal-200">Remaining</div>
              <div className="text-lg font-semibold font-mono-num">
                {formatCurrency(remainingBeforeCurrent, taxCurr)}
              </div>
            </div>
          )}
        </div>
      </div>

      {taxCurr.taxEnabled && (regionalTaxRates.length > 0 || taxBreakdown.length > 0) && (
        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--pos-text)]">
              Tax Details{taxRegionName ? ` · ${taxRegionName}` : ''}
            </span>
            <span className="font-mono-num font-semibold text-[var(--pos-text)]">
              {formatCurrency(taxAmount, taxCurr)}
            </span>
          </div>
          {regionalTaxRates.length > 0 && onChangeTaxRegion && (
            <Select
              aria-label="Checkout tax region"
              value={selectedTaxRegionId}
              onChange={(e) => onChangeTaxRegion(e.target.value)}
              options={[
                {
                  value: '',
                  label: `Store Default (${taxCurr.taxName} ${taxCurr.taxRatePercent}%)`,
                },
                ...regionalTaxRates.map((r) => ({
                  value: r.id,
                  label: `${r.name} (${r.taxName} ${r.ratePercent}%)`,
                })),
              ]}
            />
          )}
          {taxBreakdown.length > 0 && (
            <div className="space-y-1 pt-0.5 text-[11px] text-[var(--pos-text-muted)]">
              {taxBreakdown.map((line) => (
                <div key={line.id} className="flex justify-between gap-2">
                  <span className="truncate">
                    {line.label} ({line.ratePercent}%{line.taxInclusive ? ' incl.' : ''})
                  </span>
                  <span className="font-mono-num shrink-0">
                    {formatCurrency(line.taxAmount, taxCurr)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {hasLinkedCustomer && (
        <div
          data-testid="checkout-customer-rewards"
          className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--pos-text)]">
              <Award className="w-3.5 h-3.5 text-[var(--pos-primary)] shrink-0" />
              <span>Customer Rewards · {customerName}</span>
            </div>
            <div className="text-xs font-mono-num font-bold text-[var(--pos-primary)]" data-testid="checkout-loyalty-balance">
              Balance: {rewardsProjection.currentBalance.toLocaleString()} pts
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[var(--pos-border)]/70 text-[11px]">
            <div>
              <div className="text-[var(--pos-text-muted)]">Current Balance</div>
              <div className="font-mono-num font-semibold text-[var(--pos-text)]">
                {rewardsProjection.currentBalance.toLocaleString()} pts (
                {formatCurrency(rewardsProjection.redeemableValue, taxCurr)})
              </div>
            </div>
            <div>
              <div className="text-[var(--pos-text-muted)]">Order Reward</div>
              <div
                className="font-mono-num font-semibold text-[#16A34A]"
                data-testid="checkout-loyalty-earned"
              >
                +{rewardsProjection.pointsEarnedThisOrder} pts
              </div>
            </div>
            <div>
              <div className="text-[var(--pos-text-muted)]">After Checkout</div>
              <div
                className="font-mono-num font-semibold text-[var(--pos-text)]"
                data-testid="checkout-loyalty-projected"
              >
                {rewardsProjection.projectedBalanceAfterOrder.toLocaleString()} pts
              </div>
            </div>
          </div>

          {rewardsProjection.rewardsSummary &&
            rewardsProjection.rewardsSummary.totalPurchasesCount > 0 && (
              <div className="pt-1.5 border-t border-[var(--pos-border)]/70 space-y-1 text-[11px]">
                <div className="flex items-center justify-between text-[var(--pos-text-muted)]">
                  <span>
                    Purchase History ({rewardsProjection.rewardsSummary.totalPurchasesCount} order
                    {rewardsProjection.rewardsSummary.totalPurchasesCount === 1 ? '' : 's'})
                  </span>
                  <span className="font-mono-num font-medium text-[var(--pos-text)]">
                    Lifetime {formatCurrency(rewardsProjection.rewardsSummary.totalLifetimeSpend, taxCurr)}
                  </span>
                </div>
                {rewardsProjection.rewardsSummary.recentPurchases.slice(0, 2).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 text-[var(--pos-text-muted)] font-mono-num"
                  >
                    <span className="truncate">
                      {p.receiptNumber} · {new Date(p.createdAt).toLocaleDateString()}
                    </span>
                    <span className="shrink-0">
                      {formatCurrency(p.totalAmount, taxCurr)}
                      {p.loyaltyPointsEarned > 0 ? ` (+${p.loyaltyPointsEarned} pts)` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}

          {canRedeemLoyalty && (
            <div className="pt-2 border-t border-[var(--pos-border)]/70 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--pos-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={redeemEnabled}
                    onChange={(e) => handleToggleRedeem(e.target.checked)}
                    className="h-4 w-4 accent-[var(--pos-primary)]"
                  />
                  <span>Redeem Points</span>
                </label>
                <span className="text-[11px] font-mono-num text-[var(--pos-text-muted)]">
                  Available: {availablePoints.toLocaleString()} pts (1 pt ={' '}
                  {formatCurrency(LOYALTY_REDEEM_VALUE_PER_POINT, taxCurr)})
                </span>
              </div>

              {redeemEnabled && (
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="flex-1 min-w-[140px]">
                    <Input
                      label={`Points to Redeem (max ${maxRedemption.maxRedeemablePoints})`}
                      type="number"
                      min="0"
                      max={maxRedemption.maxRedeemablePoints}
                      step="1"
                      value={pointsToRedeemInput}
                      onChange={(e) => handlePointsInputChange(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handlePointsInputChange(String(maxRedemption.maxRedeemablePoints))}
                  >
                    Use Max ({maxRedemption.maxRedeemablePoints})
                  </Button>
                  <div className="text-xs font-mono-num font-semibold text-[#16A34A] pb-2">
                    Discount: -{formatCurrency(loyaltyRedemption.discountAmount, taxCurr)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div>
        <label className="block text-xs font-medium text-[var(--pos-text-muted)] mb-1.5">
          Payment Method
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {enabledMethods.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setSelectedMethodId(m.id);
                setOperatorVerified(false);
              }}
              style={{ borderRadius: 'var(--pos-radius)' }}
              className={`px-3 py-2.5 text-xs font-medium border text-left transition-colors cursor-pointer ${
                selectedMethodId === m.id
                  ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)]/10 text-[var(--pos-text)] font-semibold'
                  : 'border-[var(--pos-border)] bg-[var(--pos-surface)] text-[var(--pos-text-muted)]'
              }`}
            >
              {m.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label={`Amount Tendered (${taxCurr.currencySymbol})`}
          type="number"
          step="0.01"
          min="0"
          value={tenderAmount}
          onChange={(e) => setTenderAmount(e.target.value)}
        />
        {activeMethod?.requiresReference && (
          <Input
            label="Reference / Approval #"
            placeholder="e.g. GCash Ref / Auth Code"
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
          />
        )}
      </div>

      {activeMethod?.type === 'cash' && (
        <div className="flex flex-wrap gap-2">
          {[remainingBeforeCurrent, 100, 200, 500, 1000].map((amt, idx) => (
            <button
              key={`${amt}-${idx}`}
              type="button"
              onClick={() => setTenderAmount(amt.toFixed(taxCurr.decimalPlaces))}
              className="px-3 py-1.5 rounded-lg border border-[var(--pos-border)] text-xs font-mono-num font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {idx === 0 ? 'Exact' : formatCurrency(amt, taxCurr)}
            </button>
          ))}
        </div>
      )}

      {activeMethod?.requiresVerification && (
        <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[var(--pos-border)] bg-slate-50/60 dark:bg-slate-900/40 cursor-pointer">
          <input
            type="checkbox"
            checked={operatorVerified}
            onChange={(e) => setOperatorVerified(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[var(--pos-primary)]"
          />
          <div className="text-xs">
            <div className="font-semibold text-[var(--pos-text)]">
              Confirm electronic payment received
            </div>
            <div className="text-[var(--pos-text-muted)]">
              Leave unchecked to record as pending verification until confirmed.
            </div>
          </div>
        </label>
      )}

      {splitPayments.length > 0 && (
        <div className="space-y-1.5 border border-[var(--pos-border)] rounded-lg p-3">
          <div className="text-xs font-semibold text-[var(--pos-text-muted)]">Split Payments</div>
          {splitPayments.map((p) => (
            <div key={p.id} className="flex items-center justify-between text-xs">
              <span>
                {p.methodName}
                {p.referenceNumber ? ` · ${p.referenceNumber}` : ''}
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono-num font-semibold">
                  {formatCurrency(p.amount, taxCurr)}
                </span>
                <button
                  type="button"
                  onClick={() => setSplitPayments((prev) => prev.filter((x) => x.id !== p.id))}
                  className="text-[#DC2626] hover:opacity-80 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button type="button" variant="outline" size="sm" onClick={handleAddSplit}>
          <Plus className="w-3.5 h-3.5" />
          Add Split Payment
        </Button>

        <label className="flex items-center gap-2 text-xs text-[var(--pos-text)] cursor-pointer">
          <input
            type="checkbox"
            checked={allowPartial}
            onChange={(e) => setAllowPartial(e.target.checked)}
            className="h-4 w-4 accent-[var(--pos-primary)]"
          />
          Allow partial / down payment
        </label>
      </div>

      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-[var(--pos-border)] flex items-center justify-between text-sm">
        {changeAmount > 0 ? (
          <>
            <span className="font-medium text-[var(--pos-text-muted)]">Change Due</span>
            <span className="font-mono-num font-bold text-[#16A34A]">
              {formatCurrency(changeAmount, taxCurr)}
            </span>
          </>
        ) : balanceRemaining > 0 ? (
          <>
            <span className="font-medium text-[var(--pos-text-muted)]">Remaining Balance</span>
            <span className="font-mono-num font-bold text-[#D97706]">
              {formatCurrency(balanceRemaining, taxCurr)}
            </span>
          </>
        ) : (
          <>
            <span className="font-medium text-[var(--pos-text-muted)]">Settlement Status</span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#16A34A] text-xs">
              <CheckCircle2 className="w-4 h-4" />
              Settled in Full
            </span>
          </>
        )}
      </div>
    </div>
  );

  const footer = (
    <div className="w-full flex items-center justify-end gap-2.5">
      <Button variant="secondary" onClick={onClose}>
        Cancel
      </Button>
      <Button loading={submitting} onClick={() => void handleSubmit()}>
        <CreditCard className="w-4 h-4" />
        Complete Payment
      </Button>
    </div>
  );

  if (isMobileLayout) {
    return (
      <BottomSheet
        open={open}
        onClose={onClose}
        title="Receive Payment"
        subtitle={customerName}
        footer={footer}
      >
        {content}
      </BottomSheet>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Receive Payment"
      subtitle={customerName}
      maxWidth="md"
      footer={footer}
    >
      {content}
    </Modal>
  );
};
