import React, { useMemo, useState } from 'react';
import { CreditCard, Eye, Plus, QrCode, Wallet } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import type { Customer, CustomerGroup, Transaction } from '../../shared/types.ts';
import { Button, Card, Input, Select, StatusIndicator } from '../../components/ui/Primitives.tsx';
import { DataTable } from '../../components/ui/DataTable.tsx';
import { Modal } from '../../components/ui/Overlays.tsx';
import { Loyalty } from '../../components/customers/Loyalty.tsx';
import { PrintableLoyaltyCardModal } from '../../components/customers/PrintableLoyaltyCardModal.tsx';
import { LoyaltyQrScannerModal } from '../../components/customers/LoyaltyQrScannerModal.tsx';
import { ReceiptModal } from '../receipts/ReceiptModal.tsx';

export const CustomersModule: React.FC = () => {
  const {
    settings,
    customers,
    transactions,
    printJobs,
    createCustomer,
    collectCustomerBalance,
    hasPermission,
    notify,
  } = useApp();
  const taxCurr = settings.taxAndCurrency;
  const canManageCustomers = hasPermission ? hasPermission('manage_customers') : true;

  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Customer | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [previewTxn, setPreviewTxn] = useState<Transaction | null>(null);
  const [cardTarget, setCardTarget] = useState<Customer | null>(null);
  const [qrScanOpen, setQrScanOpen] = useState(false);

  // Add customer form
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [group, setGroup] = useState<CustomerGroup>('regular');
  const [discountPercent, setDiscountPercent] = useState('0');
  const [notes, setNotes] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? customers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.phone.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q),
        )
      : customers;
  }, [customers, search]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createCustomer({
        name,
        phone,
        email,
        address,
        group,
        discountPercent: Number(discountPercent) || 0,
        notes,
      });
      setName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setNotes('');
      setAddOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save customer profile.', 'error');
    }
  };

  const activeSelected = useMemo(
    () => (selected ? customers.find((c) => c.id === selected.id) || selected : null),
    [customers, selected],
  );

  const selectedTxns = useMemo(
    () =>
      activeSelected
        ? transactions.filter(
            (t) =>
              t.customerId === activeSelected.id ||
              t.customerReference?.customerId === activeSelected.id,
          )
        : [],
    [activeSelected, transactions],
  );
  const selectedJobs = useMemo(
    () => (activeSelected ? printJobs.filter((j) => j.customerId === activeSelected.id) : []),
    [activeSelected, printJobs],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--pos-text)]">Customers & Balances</h1>
          <p className="text-xs text-[var(--pos-text-muted)]">
            Manage client profiles, group discounts, loyalty points, and account receivables
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setQrScanOpen(true)}>
            <QrCode className="w-4 h-4" />
            Scan Loyalty QR
          </Button>
          {customers.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCardTarget(activeSelected || customers[0])}
            >
              <CreditCard className="w-4 h-4" />
              Loyalty Card
            </Button>
          )}
          {canManageCustomers && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="w-4 h-4" />
              Add Customer
            </Button>
          )}
        </div>
      </div>

      <Input
        placeholder="Search customer name, phone, or email..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <DataTable
        rows={filtered}
        rowKey={(c) => c.id}
        onRowClick={(c) => {
          setSelected(c);
          setPayAmount(String(c.outstandingBalance || ''));
        }}
        columns={[
          {
            key: 'name',
            label: 'Customer',
            render: (c) => (
              <div>
                <div className="text-sm font-semibold">{c.name}</div>
                <div className="text-[11px] text-[var(--pos-text-muted)]">
                  {c.group.toUpperCase()} · {c.phone || c.email || 'No contact'}
                </div>
              </div>
            ),
          },
          {
            key: 'points',
            label: 'Loyalty',
            hideOnMobile: true,
            align: 'right',
            render: (c) => <span className="font-mono-num text-xs">{c.loyaltyPoints} pts</span>,
          },
          {
            key: 'spent',
            label: 'Total Spent',
            align: 'right',
            hideOnMobile: true,
            render: (c) => (
              <span className="font-mono-num">{formatCurrency(c.totalSpent, taxCurr)}</span>
            ),
          },
          {
            key: 'balance',
            label: 'Balance Due',
            align: 'right',
            render: (c) =>
              c.outstandingBalance > 0 ? (
                <StatusIndicator
                  tone="warning"
                  label={formatCurrency(c.outstandingBalance, taxCurr)}
                />
              ) : (
                <span className="text-xs text-[var(--pos-text-muted)]">Settled</span>
              ),
          },
        ]}
      />

      {/* Customer Detail Modal */}
      <Modal
        open={Boolean(activeSelected)}
        onClose={() => setSelected(null)}
        title={activeSelected?.name || ''}
        subtitle={
          activeSelected
            ? `${activeSelected.group.toUpperCase()} · ${activeSelected.discountPercent}% Group Discount`
            : ''
        }
        maxWidth="lg"
      >
        {activeSelected && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Card>
                <div className="text-xs text-[var(--pos-text-muted)]">Loyalty Points</div>
                <div className="text-lg font-bold font-mono-num mt-0.5">{activeSelected.loyaltyPoints}</div>
              </Card>
              <Card>
                <div className="text-xs text-[var(--pos-text-muted)]">Total Spend</div>
                <div className="text-lg font-bold font-mono-num mt-0.5">
                  {formatCurrency(activeSelected.totalSpent, taxCurr)}
                </div>
              </Card>
              <Card>
                <div className="text-xs text-[var(--pos-text-muted)]">Outstanding</div>
                <div className="text-lg font-bold font-mono-num text-[#D97706] mt-0.5">
                  {formatCurrency(activeSelected.outstandingBalance, taxCurr)}
                </div>
              </Card>
            </div>

            <Loyalty
              customer={activeSelected}
              transactions={transactions}
              taxCurrency={taxCurr}
              onPreviewTransaction={(txn) => setPreviewTxn(txn)}
              onGenerateCard={() => setCardTarget(activeSelected)}
            />

            {canManageCustomers && activeSelected.outstandingBalance > 0 && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const amt = Number(payAmount) || 0;
                  if (amt <= 0) return;
                  try {
                    await collectCustomerBalance(activeSelected.id, amt);
                    setSelected(null);
                  } catch (err) {
                    notify(
                      err instanceof Error ? err.message : 'Unable to record balance payment.',
                      'error',
                    );
                  }
                }}
                className="p-3.5 rounded-lg border border-[var(--pos-border)] bg-slate-50/60 dark:bg-slate-900/40 flex flex-wrap items-end gap-3"
              >
                <div className="flex-1 min-w-[160px]">
                  <Input
                    label={`Collect Balance Payment (${taxCurr.currencySymbol})`}
                    type="number"
                    min="1"
                    step="0.01"
                    max={activeSelected.outstandingBalance}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </div>
                <Button type="submit">
                  <Wallet className="w-4 h-4" />
                  Record Payment
                </Button>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <h3 className="text-xs font-semibold text-[var(--pos-text)] mb-2">
                  Recent Purchases ({selectedTxns.length})
                </h3>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {selectedTxns.length === 0 ? (
                    <p className="text-xs text-[var(--pos-text-muted)]">No transactions yet.</p>
                  ) : (
                    selectedTxns.map((t) => (
                      <div
                        key={t.id}
                        className="text-xs p-2 rounded border border-[var(--pos-border)] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 truncate">
                          {t.receiptNumber} · {new Date(t.createdAt).toLocaleDateString()}
                          {(t.loyaltyPointsEarned ?? 0) > 0 ? ` · +${t.loyaltyPointsEarned} pts` : ''}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono-num font-semibold">
                            {formatCurrency(t.totalAmount, taxCurr)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPreviewTxn(t)}
                            aria-label={`Preview receipt ${t.receiptNumber}`}
                            title="Preview receipt"
                            className="p-1 rounded border border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-primary)] hover:border-[var(--pos-primary)] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-[var(--pos-text)] mb-2">
                  Print Jobs ({selectedJobs.length})
                </h3>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {selectedJobs.length === 0 ? (
                    <p className="text-xs text-[var(--pos-text-muted)]">No print jobs yet.</p>
                  ) : (
                    selectedJobs.map((j) => (
                      <div
                        key={j.id}
                        className="text-xs p-2 rounded border border-[var(--pos-border)] flex justify-between"
                      >
                        <span className="truncate">{j.title}</span>
                        <span className="capitalize text-[var(--pos-text-muted)] shrink-0 ml-2">
                          {j.productionStatus.replace(/_/g, ' ')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Customer Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="New Customer Profile" maxWidth="md">
        <form onSubmit={handleAdd} className="space-y-3.5">
          <Input label="Customer / Company Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <Input label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Customer Group"
              value={group}
              onChange={(e) => setGroup(e.target.value as CustomerGroup)}
              options={[
                { value: 'regular', label: 'Regular' },
                { value: 'vip', label: 'VIP' },
                { value: 'corporate', label: 'Corporate' },
                { value: 'student', label: 'Student' },
                { value: 'reseller', label: 'Reseller / Trade' },
              ]}
            />
            <Input
              label="Default Discount (%)"
              type="number"
              min="0"
              max="100"
              value={discountPercent}
              onChange={(e) => setDiscountPercent(e.target.value)}
            />
          </div>
          <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Customer</Button>
          </div>
        </form>
      </Modal>

      <ReceiptModal
        open={Boolean(previewTxn)}
        onClose={() => setPreviewTxn(null)}
        transaction={previewTxn}
      />

      <PrintableLoyaltyCardModal
        open={Boolean(cardTarget)}
        onClose={() => setCardTarget(null)}
        customer={cardTarget}
        customers={customers}
        onSelectCustomer={(cust) => setCardTarget(cust)}
        branding={settings.branding}
        taxCurrency={taxCurr}
        onNotify={notify}
      />

      <LoyaltyQrScannerModal
        open={qrScanOpen}
        onClose={() => setQrScanOpen(false)}
        customers={customers}
        onCustomerMatched={(cust) => {
          setSelected(cust);
          setPayAmount(String(cust.outstandingBalance || ''));
        }}
        onNotify={notify}
      />
    </div>
  );
};
