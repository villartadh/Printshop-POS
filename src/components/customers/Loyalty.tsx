import React, { useMemo } from 'react';
import { Award, CreditCard, Eye } from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  LOYALTY_AMOUNT_PER_POINT,
  LOYALTY_REDEEM_VALUE_PER_POINT,
  formatCurrency,
} from '../../shared/pricingEngine.ts';
import { summarizeCustomerRewards } from '../../shared/customerRewards.ts';
import type { Customer, TaxAndCurrencyConfig, Transaction } from '../../shared/types.ts';

export interface LoyaltyProps {
  customer: Customer;
  transactions: Transaction[];
  taxCurrency?: TaxAndCurrencyConfig;
  onPreviewTransaction?: (txn: Transaction) => void;
  onGenerateCard?: () => void;
}

export const Loyalty: React.FC<LoyaltyProps> = ({
  customer,
  transactions,
  taxCurrency = DEFAULT_SETTINGS.taxAndCurrency,
  onPreviewTransaction,
  onGenerateCard,
}) => {
  const loyaltyTransactions = useMemo(() => {
    return transactions
      .filter((t) => {
        const belongsToCustomer =
          t.customerId === customer.id || t.customerReference?.customerId === customer.id;
        if (!belongsToCustomer) return false;
        const earned = Math.max(0, Math.floor(t.loyaltyPointsEarned ?? 0));
        const redeemed = Math.max(0, Math.floor(t.loyaltyPointsRedeemed ?? 0));
        return earned > 0 || redeemed > 0;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [customer.id, transactions]);

  const rewardsSummary = useMemo(
    () => summarizeCustomerRewards(customer, transactions),
    [customer, transactions],
  );

  const totalPoints = Math.max(0, Math.floor(customer.loyaltyPoints || 0));
  const redeemableValue = totalPoints * LOYALTY_REDEEM_VALUE_PER_POINT;

  return (
    <section
      aria-label="Customer loyalty summary"
      className="rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] p-4 space-y-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--pos-border)]">
        <div className="flex items-start gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-[var(--pos-primary)]/10 text-[var(--pos-primary)] flex items-center justify-center shrink-0">
            <Award className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[var(--pos-text)]">Loyalty Points</h3>
            <p className="text-[11px] text-[var(--pos-text-muted)]">
              Earn 1 pt per {formatCurrency(LOYALTY_AMOUNT_PER_POINT, taxCurrency)} · Redeem 1 pt ={' '}
              {formatCurrency(LOYALTY_REDEEM_VALUE_PER_POINT, taxCurrency)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {onGenerateCard && (
            <button
              type="button"
              onClick={onGenerateCard}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)] text-xs font-medium text-[var(--pos-text)] hover:border-[var(--pos-primary)] hover:text-[var(--pos-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Loyalty Card
            </button>
          )}
          <div className="text-right">
            <div className="text-xl font-bold font-mono-num text-[var(--pos-text)]" data-testid="loyalty-total-points">
              {totalPoints.toLocaleString()} pts
            </div>
            <div className="text-[11px] font-mono-num text-[var(--pos-text-muted)]">
              Redeem value: {formatCurrency(redeemableValue, taxCurrency)}
            </div>
          </div>
        </div>
      </div>

      {rewardsSummary && (
        <div className="grid grid-cols-3 gap-2.5 text-xs pb-2 border-b border-[var(--pos-border)]">
          <div>
            <div className="text-[11px] text-[var(--pos-text-muted)]">Purchases</div>
            <div className="font-mono-num font-semibold text-[var(--pos-text)]">
              {rewardsSummary.totalPurchasesCount} orders
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--pos-text-muted)]">Lifetime Spend</div>
            <div className="font-mono-num font-semibold text-[var(--pos-text)]">
              {formatCurrency(rewardsSummary.totalLifetimeSpend, taxCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--pos-text-muted)]">History Earned</div>
            <div className="font-mono-num font-semibold text-[#16A34A]">
              +{rewardsSummary.totalPointsEarnedFromHistory.toLocaleString()} pts
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--pos-text)]">
            Recent Point-Earning Transactions ({loyaltyTransactions.length})
          </span>
        </div>

        {loyaltyTransactions.length === 0 ? (
          <p className="text-xs text-[var(--pos-text-muted)] py-2">
            No point-earning transactions recorded yet.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
            {loyaltyTransactions.map((t) => {
              const earned = Math.max(0, Math.floor(t.loyaltyPointsEarned ?? 0));
              const redeemed = Math.max(0, Math.floor(t.loyaltyPointsRedeemed ?? 0));
              const isReversed = t.paymentStatus === 'voided' || t.paymentStatus === 'refunded';

              return (
                <div
                  key={t.id}
                  className="text-xs px-2.5 py-2 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/40 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--pos-text)] truncate">
                      {t.receiptNumber} · {new Date(t.createdAt).toLocaleDateString()}
                      {isReversed ? ` · ${t.paymentStatus.toUpperCase()}` : ''}
                    </div>
                    <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
                      Sale total {formatCurrency(t.totalAmount, taxCurrency)}
                      {(t.loyaltyDiscountAmount ?? 0) > 0
                        ? ` · Saved ${formatCurrency(t.loyaltyDiscountAmount ?? 0, taxCurrency)}`
                        : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right font-mono-num">
                      {earned > 0 && (
                        <div className="font-semibold text-[#16A34A]">+{earned} pts</div>
                      )}
                      {redeemed > 0 && (
                        <div className="text-[11px] font-medium text-[#D97706]">
                          -{redeemed} pts
                        </div>
                      )}
                    </div>
                    {onPreviewTransaction && (
                      <button
                        type="button"
                        onClick={() => onPreviewTransaction(t)}
                        aria-label={`Preview receipt ${t.receiptNumber}`}
                        title="Preview receipt"
                        className="p-1 rounded border border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-primary)] hover:border-[var(--pos-primary)] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
