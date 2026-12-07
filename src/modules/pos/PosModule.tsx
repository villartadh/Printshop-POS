import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calculator,
  Eye,
  FileText,
  Grid,
  List,
  PauseCircle,
  Percent,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  ScanBarcode,
  Search,
  ShoppingCart,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { evaluateCriticalSupplyThresholds } from '../../services/inventoryMonitorService.ts';
import {
  matchCustomerFromQrScan,
  matchServiceFromScan,
} from '../../shared/loyaltyCardQr.ts';
import {
  buildCustomerReference,
  calculateCartItemTotals,
  calculateLoyaltyPoints,
  calculateLoyaltyRedemption,
  calculateOrderTotals,
  calculateServicePrice,
  formatCurrency,
  getDefaultServiceSelection,
  recalculateCartItemQuantity,
} from '../../shared/pricingEngine.ts';
import { generateFreshMutationId } from '../../shared/offlineSyncModel.ts';
import type {
  CartItem,
  PaymentEntry,
  PrintService,
  ServiceConfigSelection,
  Transaction,
} from '../../shared/types.ts';
import { summarizeCustomerRewards } from '../../shared/customerRewards.ts';
import { Button, Input, QuantityStepper, Select } from '../../components/ui/Primitives.tsx';
import { BottomSheet, EmptyState } from '../../components/ui/Overlays.tsx';
import {
  getCategoryVisualTheme,
  getServiceVisualTheme,
  ServiceIcon,
} from '../../components/ui/ServiceIcon.tsx';
import { ServiceConfigurator } from './ServiceConfigurator.tsx';
import { CheckoutModal, type CheckoutLoyaltyRedemption } from './CheckoutModal.tsx';
import { PosQuickModals } from '../../components/pos/PosQuickModals.tsx';
import { PrintPricingCalculator } from '../../components/pos/PrintPricingCalculator.tsx';
import type { PrintQuoteResult } from '../../shared/printQuoteCalculator.ts';
import { ReceiptModal } from '../receipts/ReceiptModal.tsx';

interface PosModuleProps {
  layoutTier: 'desktop' | 'tablet' | 'mobile';
}

export const PosModule: React.FC<PosModuleProps> = ({ layoutTier }) => {
  const {
    settings,
    categories,
    services,
    inventory,
    customers,
    transactions,
    session,
    activeShift,
    submitTransaction,
    deleteHeldOrder,
    createCustomer,
    hasPermission,
    supplyReorderAlerts,
    openReorderRequestModal,
    notify,
  } = useApp();

  const taxCurr = settings.taxAndCurrency;
  const canApplyDiscounts = hasPermission ? hasPermission('apply_discounts') : true;
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [quickFilter, setQuickFilter] = useState<'all' | 'favorites' | 'recent'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(settings.posLayout.defaultView);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedTaxRegionId, setSelectedTaxRegionId] = useState<string>(
    taxCurr.activeRegionId || '',
  );
  const [orderDiscountType, setOrderDiscountType] = useState<'none' | 'percent' | 'fixed'>('none');
  const [orderDiscountValue, setOrderDiscountValue] = useState<number>(0);
  const [orderNotes, setOrderNotes] = useState('');

  useEffect(() => {
    setSelectedTaxRegionId(taxCurr.activeRegionId || '');
  }, [taxCurr.activeRegionId]);

  // Dialogs & sheets
  const [configService, setConfigService] = useState<PrintService | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [customItemOpen, setCustomItemOpen] = useState(false);
  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [recallModalOpen, setRecallModalOpen] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [supplyAlertDismissed, setSupplyAlertDismissed] = useState(false);
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState<'barcode' | 'loyalty'>('barcode');
  const [receiptTxn, setReceiptTxn] = useState<Transaction | null>(null);
  const [receiptIsDraft, setReceiptIsDraft] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);

  // Custom service form
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('50');
  const [customQty, setCustomQty] = useState('1');

  // Quick customer form
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) || null;
  const selectedCustomerRewards = useMemo(
    () => summarizeCustomerRewards(selectedCustomer, transactions),
    [selectedCustomer, transactions],
  );
  const activeSupplyAlerts = useMemo(
    () => supplyReorderAlerts ?? evaluateCriticalSupplyThresholds(inventory).triggeredAlerts,
    [supplyReorderAlerts, inventory],
  );
  const heldOrders = useMemo(
    () => transactions.filter((t) => t.type === 'held'),
    [transactions],
  );

  const autoCustomerDiscountRef = useRef<{ customerId: string; rate: number } | null>(null);
  const orderDiscountRef = useRef({ type: orderDiscountType, value: orderDiscountValue });
  orderDiscountRef.current = { type: orderDiscountType, value: orderDiscountValue };

  // Apply or clear automatic customer group discount cleanly when switching customers
  useEffect(() => {
    const prevAuto = autoCustomerDiscountRef.current;
    const currentDiscount = orderDiscountRef.current;

    if (canApplyDiscounts && selectedCustomer && selectedCustomer.discountPercent > 0) {
      const canApplyAuto =
        currentDiscount.type === 'none' ||
        (prevAuto !== null &&
          currentDiscount.type === 'percent' &&
          currentDiscount.value === prevAuto.rate);
      if (canApplyAuto) {
        setOrderDiscountType('percent');
        setOrderDiscountValue(selectedCustomer.discountPercent);
        autoCustomerDiscountRef.current = {
          customerId: selectedCustomer.id,
          rate: selectedCustomer.discountPercent,
        };
      }
      return;
    }

    if (
      prevAuto &&
      currentDiscount.type === 'percent' &&
      currentDiscount.value === prevAuto.rate
    ) {
      setOrderDiscountType('none');
      setOrderDiscountValue(0);
    }
    autoCustomerDiscountRef.current = null;
  }, [selectedCustomer, canApplyDiscounts]);

  const orderTotals = useMemo(
    () =>
      calculateOrderTotals(cart, orderDiscountType, orderDiscountValue, taxCurr, {
        regionId: selectedTaxRegionId,
        services,
        categories,
      }),
    [cart, orderDiscountType, orderDiscountValue, taxCurr, selectedTaxRegionId, services, categories],
  );

  const recentServiceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const txn of transactions.slice(0, 15)) {
      for (const item of txn.items) {
        ids.add(item.serviceId);
      }
    }
    return ids;
  }, [transactions]);

  const visibleServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = services
      .filter((s) => !s.isArchived)
      .filter((s) => (selectedCategoryId === 'all' ? true : s.categoryId === selectedCategoryId))
      .filter((s) => {
        if (quickFilter === 'favorites') return s.isFavorite;
        if (quickFilter === 'recent') return recentServiceIds.has(s.id);
        return true;
      })
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.sku.toLowerCase().includes(q) ||
          (s.barcode || '').toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q)
        );
      });

    if (settings.posLayout.sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.basePrice - b.basePrice);
    }
    if (settings.posLayout.sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.basePrice - a.basePrice);
    }
    if (settings.posLayout.sortBy === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [services, selectedCategoryId, quickFilter, searchQuery, recentServiceIds, settings.posLayout.sortBy]);

  const addConfiguredServiceToCart = (
    service: PrintService,
    config: ServiceConfigSelection,
  ) => {
    const calc = calculateServicePrice(service, config, taxCurr);
    const baseItem: Omit<CartItem, 'lineDiscount' | 'lineTotal'> = {
      id: `ci_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      serviceId: service.id,
      categoryId: service.categoryId,
      sku: service.sku,
      serviceName: service.name,
      pricingMethod: service.pricingMethod,
      unitLabel: service.unitLabel,
      unitPrice: calc.unitPrice,
      effectiveQuantity: calc.effectiveQuantity,
      displaySummary: calc.displaySummary,
      config,
      discountType: 'none',
      discountValue: 0,
      lineSubtotal: calc.lineSubtotal,
      costTotal: calc.estimatedCost,
      requiresProductionJob: service.requiresProductionJob,
      consumables: service.consumables,
    };
    const totals = calculateCartItemTotals(baseItem, taxCurr);
    setCart((prev) => [...prev, { ...baseItem, ...totals }]);
  };

  const handleQuickAddService = (service: PrintService) => {
    if (service.requiresConfiguration) {
      setConfigService(service);
    } else {
      addConfiguredServiceToCart(service, getDefaultServiceSelection(service));
    }
  };

  const handleUpdateCartQuantity = (itemId: string, nextQty: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const matchingService = !item.isCustomItem
          ? services.find((s) => s.id === item.serviceId)
          : undefined;
        return recalculateCartItemQuantity(item, nextQty, matchingService, taxCurr);
      }),
    );
  };

  const handlePosScanCodeDetailed = (rawCode: string): {
    matched: boolean;
    kind: 'service' | 'customer' | 'unknown';
    label: string;
    detail?: string;
    requiresConfiguration?: boolean;
  } => {
    const trimmed = rawCode.trim();
    if (!trimmed) {
      return { matched: false, kind: 'unknown', label: 'Empty scan' };
    }

    const customerMatch = matchCustomerFromQrScan(trimmed, customers);
    if (customerMatch.customer) {
      setSelectedCustomerId(customerMatch.customer.id);
      setSearchQuery('');
      notify(
        `Linked loyalty member ${customerMatch.customer.name} (${customerMatch.customer.loyaltyPoints} pts).`,
        'success',
      );
      return {
        matched: true,
        kind: 'customer',
        label: customerMatch.customer.name,
        detail: `${customerMatch.customer.loyaltyPoints} pts linked`,
      };
    }

    const matchedService = matchServiceFromScan(trimmed, services, inventory);
    if (matchedService) {
      setSearchQuery('');
      if (matchedService.requiresConfiguration) {
        setConfigService(matchedService);
        notify(`Configure ${matchedService.name} options to add to order.`, 'info');
        return {
          matched: true,
          kind: 'service',
          label: matchedService.name,
          detail: 'Configure options',
          requiresConfiguration: true,
        };
      }

      const existingIdx = cart.findIndex(
        (item) =>
          !item.isCustomItem &&
          item.serviceId === matchedService.id &&
          item.discountType === 'none',
      );

      if (existingIdx !== -1) {
        const current = cart[existingIdx];
        const currentQty = matchedService.allowPagesAndCopies
          ? Math.max(1, Math.round(current.config?.copies ?? 1))
          : Math.max(1, Math.round(current.config?.quantity ?? 1));
        const nextQty = currentQty + 1;
        handleUpdateCartQuantity(current.id, nextQty);
        notify(`${matchedService.name} quantity updated to ${nextQty}.`, 'success');
        return {
          matched: true,
          kind: 'service',
          label: matchedService.name,
          detail: `Qty ${nextQty} · ${formatCurrency(matchedService.basePrice, taxCurr)}`,
        };
      }

      addConfiguredServiceToCart(matchedService, getDefaultServiceSelection(matchedService));
      notify(`Added ${matchedService.name} to order.`, 'success');
      return {
        matched: true,
        kind: 'service',
        label: matchedService.name,
        detail: `Qty 1 · ${formatCurrency(matchedService.basePrice, taxCurr)}`,
      };
    }

    notify(`No matching loyalty QR or product barcode found for "${trimmed}".`, 'info');
    return {
      matched: false,
      kind: 'unknown',
      label: `No product match for "${trimmed}"`,
      detail: 'Check barcode or SKU',
    };
  };

  const handlePosScanCode = (rawCode: string): boolean => {
    return handlePosScanCodeDetailed(rawCode).matched;
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && searchQuery.trim()) {
      const matched = handlePosScanCode(searchQuery);
      if (matched) {
        e.preventDefault();
      }
    }
  };

  const generateReceiptNumber = (prefix: 'OR' | 'QT' | 'HLD') => {
    const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `${prefix}-${stamp}-${suffix}`;
  };

  const handleSaveOrder = useCallback(
    async (type: 'held' | 'quotation') => {
      if (cart.length === 0 || !session) return;
      const customerReference = buildCustomerReference(selectedCustomer);
      const txn: Transaction = {
        id: generateFreshMutationId('txn'),
        receiptNumber: generateReceiptNumber(type === 'quotation' ? 'QT' : 'HLD'),
        clientMutationId: generateFreshMutationId('mut'),
        type,
        customerId: customerReference.customerId,
        customerName: customerReference.name,
        customerReference,
        loyaltyPointsEarned: calculateLoyaltyPoints(orderTotals.totalAmount, {
          transactionType: type,
          hasCustomer: Boolean(customerReference.customerId),
        }),
        cashierId: session.user.id,
        cashierName: session.user.fullName,
        shiftId: activeShift?.id || null,
        items: cart,
        subtotal: orderTotals.subtotal,
        itemDiscountsTotal: orderTotals.itemDiscountsTotal,
        orderDiscountType,
        orderDiscountValue,
        orderDiscountAmount: orderTotals.orderDiscountAmount,
        taxAmount: orderTotals.taxAmount,
        taxRegionId: orderTotals.taxRegionId,
        taxRegionName: orderTotals.taxRegionName,
        taxRatePercent: orderTotals.effectiveTaxRatePercent,
        taxBreakdown: orderTotals.taxBreakdown,
        totalAmount: orderTotals.totalAmount,
        amountPaid: 0,
        changeAmount: 0,
        balanceDue: orderTotals.totalAmount,
        paymentStatus: 'unpaid',
        payments: [],
        notes: orderNotes,
        syncStatus: 'synced',
        createdAt: new Date().toISOString(),
      };
      try {
        const res = await submitTransaction(txn);
        setCart([]);
        setOrderNotes('');
        setNoteOpen(false);
        setOrderDiscountType('none');
        setOrderDiscountValue(0);
        autoCustomerDiscountRef.current = null;
        setSelectedTaxRegionId(taxCurr.activeRegionId || '');
        setMobileCartOpen(false);
        if (type === 'quotation') {
          setReceiptIsDraft(false);
          setReceiptTxn(res.transaction);
          notify('Quotation saved.', 'success');
        } else {
          notify('Order placed on hold.', 'info');
        }
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to save order. Please try again.',
          'error',
        );
      }
    },
    [
      activeShift?.id,
      cart,
      notify,
      orderDiscountType,
      orderDiscountValue,
      orderNotes,
      orderTotals,
      selectedCustomer,
      session,
      submitTransaction,
      taxCurr.activeRegionId,
    ],
  );

  // Keyboard shortcuts for Desktop POS productivity (F4, F7, F8, F9, F10, F12)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditableTarget = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable),
      );
      if (e.key === 'F4') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (isEditableTarget) return;
      if (e.key === 'F7') {
        e.preventDefault();
        setCustomItemOpen(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (!canApplyDiscounts) {
          notify('Permission denied: discounts are disabled for your role.', 'error');
          return;
        }
        setDiscountModalOpen(true);
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (cart.length > 0) void handleSaveOrder('held');
      } else if (e.key === 'F10') {
        e.preventDefault();
        setRecallModalOpen(true);
      } else if (e.key === 'F12') {
        e.preventDefault();
        if (cart.length > 0) setCheckoutOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cart.length, canApplyDiscounts, handleSaveOrder, notify]);

  const handlePreviewDraftReceipt = () => {
    if (cart.length === 0) return;
    const customerReference = buildCustomerReference(selectedCustomer);
    const draftTxn: Transaction = {
      id: `draft_${Date.now()}`,
      receiptNumber: 'DRAFT-PREVIEW',
      clientMutationId: 'draft_preview',
      type: 'sale',
      customerId: customerReference.customerId,
      customerName: customerReference.name,
      customerReference,
      loyaltyPointsEarned: calculateLoyaltyPoints(orderTotals.totalAmount, {
        transactionType: 'sale',
        hasCustomer: Boolean(customerReference.customerId),
      }),
      cashierId: session?.user.id || 'cashier',
      cashierName: session?.user.fullName || 'Cashier',
      shiftId: activeShift?.id || null,
      items: cart,
      subtotal: orderTotals.subtotal,
      itemDiscountsTotal: orderTotals.itemDiscountsTotal,
      orderDiscountType,
      orderDiscountValue,
      orderDiscountAmount: orderTotals.orderDiscountAmount,
      taxAmount: orderTotals.taxAmount,
      taxRegionId: orderTotals.taxRegionId,
      taxRegionName: orderTotals.taxRegionName,
      taxRatePercent: orderTotals.effectiveTaxRatePercent,
      taxBreakdown: orderTotals.taxBreakdown,
      totalAmount: orderTotals.totalAmount,
      amountPaid: 0,
      changeAmount: 0,
      balanceDue: orderTotals.totalAmount,
      paymentStatus: 'unpaid',
      payments: [],
      notes: orderNotes,
      syncStatus: 'synced',
      createdAt: new Date().toISOString(),
    };
    setReceiptIsDraft(true);
    setReceiptTxn(draftTxn);
  };

  const handleCompletePayment = async (
    payments: PaymentEntry[],
    allowPartial: boolean,
    loyaltyRedemption?: CheckoutLoyaltyRedemption,
  ) => {
    if (!session || cart.length === 0) return;
    const customerReference = buildCustomerReference(selectedCustomer);
    const requestedPoints = selectedCustomer
      ? Math.max(0, Math.floor(loyaltyRedemption?.pointsRedeemed ?? 0))
      : 0;
    const redemptionCalc = calculateLoyaltyRedemption(
      orderTotals.totalAmount,
      selectedCustomer?.loyaltyPoints ?? 0,
      requestedPoints,
      {
        transactionType: 'sale',
        hasCustomer: Boolean(customerReference.customerId),
      },
    );
    const finalTotalAmount = redemptionCalc.finalTotalAmount;

    const totalPaidRaw = payments.reduce((s, p) => s + p.amount, 0);
    const changeAmount = Math.max(0, Number((totalPaidRaw - finalTotalAmount).toFixed(2)));
    const appliedPaid = Math.min(finalTotalAmount, totalPaidRaw);
    const balanceDue = Math.max(0, Number((finalTotalAmount - appliedPaid).toFixed(2)));
    const paymentStatus: Transaction['paymentStatus'] =
      balanceDue <= 0 ? 'paid' : appliedPaid > 0 ? 'partial' : allowPartial ? 'unpaid' : 'paid';
    const loyaltyPointsEarned = calculateLoyaltyPoints(finalTotalAmount, {
      transactionType: 'sale',
      hasCustomer: Boolean(customerReference.customerId),
    });

    const txn: Transaction = {
      id: generateFreshMutationId('txn'),
      receiptNumber: generateReceiptNumber('OR'),
      clientMutationId: generateFreshMutationId('mut'),
      type: 'sale',
      customerId: customerReference.customerId,
      customerName: customerReference.name,
      customerReference,
      loyaltyPointsEarned,
      loyaltyPointsRedeemed: redemptionCalc.pointsRedeemed,
      loyaltyDiscountAmount: redemptionCalc.discountAmount,
      cashierId: session.user.id,
      cashierName: session.user.fullName,
      shiftId: activeShift?.id || null,
      items: cart,
      subtotal: orderTotals.subtotal,
      itemDiscountsTotal: orderTotals.itemDiscountsTotal,
      orderDiscountType,
      orderDiscountValue,
      orderDiscountAmount: orderTotals.orderDiscountAmount,
      taxAmount: orderTotals.taxAmount,
      taxRegionId: orderTotals.taxRegionId,
      taxRegionName: orderTotals.taxRegionName,
      taxRatePercent: orderTotals.effectiveTaxRatePercent,
      taxBreakdown: orderTotals.taxBreakdown,
      totalAmount: finalTotalAmount,
      amountPaid: appliedPaid,
      changeAmount,
      balanceDue,
      paymentStatus,
      payments,
      notes: orderNotes,
      syncStatus: 'synced',
      createdAt: new Date().toISOString(),
    };

    const res = await submitTransaction(txn);
    setCart([]);
    setOrderNotes('');
    setNoteOpen(false);
    setOrderDiscountType('none');
    setOrderDiscountValue(0);
    autoCustomerDiscountRef.current = null;
    setSelectedTaxRegionId(taxCurr.activeRegionId || '');
    setMobileCartOpen(false);
    setReceiptIsDraft(false);
    setReceiptTxn(res.transaction);
    notify(`Sale ${res.transaction.receiptNumber} completed.`, 'success');
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Math.max(0, Number(customPrice) || 0);
    const qty = Math.max(1, Number(customQty) || 1);
    if (!customName.trim() || price <= 0) return;
    const lineSubtotal = Number((price * qty).toFixed(2));
    const item: CartItem = {
      id: `ci_custom_${Date.now()}`,
      serviceId: 'custom',
      sku: 'CUSTOM',
      serviceName: customName.trim(),
      pricingMethod: 'fixed',
      unitLabel: 'pc',
      unitPrice: price,
      effectiveQuantity: qty,
      displaySummary: 'Custom Service',
      config: {
        quantity: qty,
        pages: 1,
        copies: 1,
        width: 1,
        height: 1,
        dimensionUnit: 'ft',
        selectedAttributes: {},
        isRush: false,
        designFee: 0,
        laborFee: 0,
        notes: '',
      },
      discountType: 'none',
      discountValue: 0,
      lineSubtotal,
      lineDiscount: 0,
      lineTotal: lineSubtotal,
      costTotal: 0,
      requiresProductionJob: false,
      consumables: [],
      isCustomItem: true,
    };
    setCart((prev) => [...prev, item]);
    setCustomName('');
    setCustomPrice('50');
    setCustomQty('1');
    setCustomItemOpen(false);
  };

  const handleAddCalculatedQuote = (quote: PrintQuoteResult) => {
    const unitPrice = Number((quote.finalTotal / quote.quantity).toFixed(2));
    const item: CartItem = {
      id: `ci_quote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      serviceId: 'custom',
      sku: `QUOTE-${quote.paperType.weightLabel.toUpperCase()}`,
      serviceName: `Custom Print · ${quote.paperType.name}`,
      pricingMethod: 'per_sqft',
      unitLabel: 'pc',
      unitPrice,
      effectiveQuantity: quote.quantity,
      displaySummary: quote.summaryLabel,
      config: {
        quantity: quote.quantity,
        pages: 1,
        copies: 1,
        width: quote.width,
        height: quote.height,
        dimensionUnit: quote.dimensionUnit,
        selectedAttributes: {
          paperType: quote.paperType.name,
          finishing: quote.finishingOption,
        },
        isRush: quote.rushSurcharge > 0,
        designFee: quote.designFee,
        laborFee: 0,
        notes: quote.summaryLabel,
      },
      discountType: 'none',
      discountValue: 0,
      lineSubtotal: quote.finalTotal,
      lineDiscount: 0,
      lineTotal: quote.finalTotal,
      costTotal: quote.estimatedCost,
      requiresProductionJob: true,
      consumables: [],
      isCustomItem: true,
    };
    setCart((prev) => [...prev, item]);
    notify(`Added calculated print quote (${quote.summaryLabel}) to order.`, 'success');
  };

  const handleRecallOrder = async (held: Transaction) => {
    try {
      await deleteHeldOrder(held.id);
      setCart(held.items);
      setSelectedCustomerId(held.customerId || '');
      setOrderDiscountType(held.orderDiscountType);
      setOrderDiscountValue(held.orderDiscountValue);
      autoCustomerDiscountRef.current = null;
      setOrderNotes(held.notes);
      setRecallModalOpen(false);
      notify(`Recalled order ${held.receiptNumber}.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to recall held order.', 'error');
    }
  };

  const gridColsCls =
    layoutTier === 'mobile'
      ? 'grid-cols-2'
      : layoutTier === 'tablet'
        ? 'grid-cols-2 md:grid-cols-3'
        : settings.posLayout.gridColumnsDesktop === 4
          ? 'grid-cols-2 xl:grid-cols-4'
          : settings.posLayout.gridColumnsDesktop === 2
            ? 'grid-cols-2'
            : 'grid-cols-2 lg:grid-cols-3';

  const cartPanelContent = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--pos-border)]">
        <div>
          <h3 className="text-sm font-semibold text-[var(--pos-text)]">
            Current order ({cart.length})
          </h3>
          <p className="text-[11px] text-[var(--pos-text-muted)]">
            {activeShift ? `Shift open · ${activeShift.cashierName}` : 'No active cash shift'}
          </p>
        </div>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setCart([]);
              setOrderNotes('');
              setNoteOpen(false);
            }}
            className="text-xs font-medium text-[#DC2626] hover:underline cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {/* Customer Selector */}
      <div className="py-3 border-b border-[var(--pos-border)] flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <Select
            value={selectedCustomerId}
            onChange={(e) => setSelectedCustomerId(e.target.value)}
            options={[
              { value: '', label: 'Walk-in customer' },
              ...customers.map((c) => ({
                value: c.id,
                label: `${c.name}${c.discountPercent > 0 ? ` (${c.discountPercent}% off)` : ''}`,
              })),
            ]}
          />
        </div>
        <button
          type="button"
          title="Scan Loyalty Card QR"
          aria-label="Scan Loyalty Card QR"
          onClick={() => {
            setScannerMode('loyalty');
            setScannerOpen(true);
          }}
          style={{ borderRadius: 'var(--pos-radius)' }}
          className="h-10 w-10 border border-[var(--pos-border)] flex items-center justify-center text-[var(--pos-text-muted)] hover:text-[var(--pos-primary)] hover:border-[var(--pos-primary)] hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
        >
          <QrCode className="w-4 h-4" />
        </button>
        <button
          type="button"
          title="Quick add customer"
          onClick={() => setQuickCustomerOpen(true)}
          style={{ borderRadius: 'var(--pos-radius)' }}
          className="h-10 w-10 border border-[var(--pos-border)] flex items-center justify-center text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
        </button>
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto py-3 space-y-2.5 min-h-[160px]">
        {cart.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4">
            <ShoppingCart className="w-8 h-8 text-[var(--pos-text-muted)]/40 mb-2" />
            <p className="text-xs font-medium text-[var(--pos-text-muted)]">
              Tap a printing service to add it to the order
            </p>
          </div>
        ) : (
          cart.map((item) => (
            <div
              key={item.id}
              className="p-2.5 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--pos-text)] truncate">
                    {item.serviceName}
                  </div>
                  <div className="text-[11px] text-[var(--pos-text-muted)] truncate">
                    {item.displaySummary}
                  </div>
                </div>
                <div className="text-xs font-mono-num font-bold text-[var(--pos-text)] shrink-0">
                  {formatCurrency(item.lineTotal, taxCurr)}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <QuantityStepper
                  compact
                  value={(() => {
                    const srv = !item.isCustomItem
                      ? services.find((s) => s.id === item.serviceId)
                      : undefined;
                    if (srv?.allowPagesAndCopies) {
                      return Math.max(1, Math.round(item.config?.copies ?? 1));
                    }
                    if (srv) {
                      return Math.max(1, Math.round(item.config?.quantity ?? 1));
                    }
                    return Math.max(1, Math.round(item.effectiveQuantity));
                  })()}
                  onChange={(next) => handleUpdateCartQuantity(item.id, next)}
                />
                <button
                  type="button"
                  onClick={() => setCart((prev) => prev.filter((x) => x.id !== item.id))}
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--pos-text-muted)] hover:text-[#DC2626] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Remove item"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Totals & Actions */}
      <div className="pt-3 border-t border-[var(--pos-border)] space-y-2.5">
        {cart.length > 0 && (
          <>
            {(noteOpen || orderNotes.trim().length > 0) ? (
              <Input
                placeholder="Order note or job deadline..."
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                autoFocus={noteOpen}
              />
            ) : (
              <button
                type="button"
                onClick={() => setNoteOpen(true)}
                className="text-xs text-[var(--pos-text-muted)] hover:text-[var(--pos-primary)] transition-colors cursor-pointer"
              >
                + Add order note
              </button>
            )}

            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-[var(--pos-text-muted)]">
                <span>Subtotal</span>
                <span className="font-mono-num">{formatCurrency(orderTotals.subtotal, taxCurr)}</span>
              </div>
              {(orderTotals.orderDiscountAmount + orderTotals.itemDiscountsTotal > 0 || canApplyDiscounts) && (
                <div className="flex justify-between items-center text-[var(--pos-text-muted)]">
                  {canApplyDiscounts ? (
                    <button
                      type="button"
                      onClick={() => setDiscountModalOpen(true)}
                      className="inline-flex items-center gap-1 hover:text-[var(--pos-primary)] cursor-pointer"
                    >
                      <span>Discount</span>
                      <Percent className="w-3 h-3" />
                    </button>
                  ) : (
                    <span title="Discounts are restricted for your role">Discount</span>
                  )}
                  <span className="font-mono-num text-[#16A34A]">
                    -{formatCurrency(orderTotals.orderDiscountAmount + orderTotals.itemDiscountsTotal, taxCurr)}
                  </span>
                </div>
              )}
              {taxCurr.taxEnabled && (taxCurr.regionalTaxRates?.length ?? 0) > 0 && (
                <div className="py-1">
                  <Select
                    aria-label="Order tax region"
                    value={selectedTaxRegionId}
                    onChange={(e) => setSelectedTaxRegionId(e.target.value)}
                    options={[
                      {
                        value: '',
                        label: `Store Default (${taxCurr.taxName} ${taxCurr.taxRatePercent}%)`,
                      },
                      ...(taxCurr.regionalTaxRates || []).map((r) => ({
                        value: r.id,
                        label: `${r.name} (${r.taxName} ${r.ratePercent}%)`,
                      })),
                    ]}
                  />
                </div>
              )}
              {taxCurr.taxEnabled && (
                orderTotals.taxBreakdown.length > 0 ? (
                  <div className="space-y-0.5">
                    {orderTotals.taxBreakdown.map((line) => (
                      <div
                        key={line.id}
                        className="flex justify-between text-[var(--pos-text-muted)]"
                      >
                        <span className="truncate pr-2">
                          {line.label} ({line.ratePercent}%{line.taxInclusive ? ' incl.' : ''})
                        </span>
                        <span className="font-mono-num shrink-0">
                          {formatCurrency(line.taxAmount, taxCurr)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex justify-between text-[var(--pos-text-muted)]">
                    <span>
                      {taxCurr.taxName} ({orderTotals.effectiveTaxRatePercent}%)
                    </span>
                    <span className="font-mono-num">{formatCurrency(orderTotals.taxAmount, taxCurr)}</span>
                  </div>
                )
              )}
              {selectedCustomer && (
                <div className="pt-1 border-t border-[var(--pos-border)]/70 space-y-0.5 text-[11px]">
                  <div className="flex justify-between text-[var(--pos-text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Award className="w-3 h-3 text-[var(--pos-primary)]" />
                      <span>Rewards Balance ({selectedCustomer.name})</span>
                    </span>
                    <span className="font-mono-num font-semibold text-[var(--pos-text)]">
                      {selectedCustomer.loyaltyPoints.toLocaleString()} pts
                      {selectedCustomerRewards && selectedCustomerRewards.totalPurchasesCount > 0
                        ? ` · ${selectedCustomerRewards.totalPurchasesCount} orders`
                        : ''}
                    </span>
                  </div>
                  {orderTotals.totalAmount > 0 && (
                    <div className="flex justify-between text-[var(--pos-text-muted)]">
                      <span>Loyalty points ({selectedCustomer.name})</span>
                      <span className="font-mono-num font-semibold text-[var(--pos-primary)]">
                        +{calculateLoyaltyPoints(orderTotals.totalAmount, { transactionType: 'sale', hasCustomer: true })} pts
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        <div className="flex justify-between items-center pt-1">
          <span className="text-sm font-semibold text-[var(--pos-text)]">Total</span>
          <span className="text-lg font-bold font-mono-num text-[var(--pos-text)]">
            {formatCurrency(orderTotals.totalAmount, taxCurr)}
          </span>
        </div>

        <Button
          size="lg"
          className="w-full"
          disabled={cart.length === 0}
          onClick={() => setCheckoutOpen(true)}
        >
          Receive payment {layoutTier === 'desktop' ? '(F12)' : ''}
        </Button>

        <div className="grid grid-cols-4 gap-1 pt-0.5">
          <Button
            variant="ghost"
            size="sm"
            disabled={cart.length === 0}
            onClick={() => void handleSaveOrder('held')}
            className="px-1.5 text-[11px]"
            title="Put order on hold (F9)"
          >
            <PauseCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Hold</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={cart.length === 0}
            onClick={() => void handleSaveOrder('quotation')}
            className="px-1.5 text-[11px]"
            title="Save as quotation"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>Quote</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={cart.length === 0}
            onClick={handlePreviewDraftReceipt}
            className="px-1.5 text-[11px]"
            title="Preview draft receipt"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>Preview Receipt</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={transactions.filter((t) => t.type === 'sale').length === 0}
            onClick={() => {
              const latest = transactions.find((t) => t.type === 'sale');
              if (latest) {
                setReceiptIsDraft(false);
                setReceiptTxn(latest);
              }
            }}
            className="px-1.5 text-[11px]"
            title="View last completed receipt"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Last Receipt</span>
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col lg:flex-row gap-4 h-full min-h-0">
      {/* Left / Main Catalog Pane */}
      <div className="flex-1 min-w-0 flex flex-col gap-3">
        {!supplyAlertDismissed && activeSupplyAlerts.length > 0 && (
          <div
            data-testid="pos-supply-reorder-alert"
            style={{ borderRadius: 'var(--pos-radius)' }}
            className="px-3 py-2 border border-[#D97706]/35 bg-[#D97706]/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
              <span className="text-[var(--pos-text)] truncate">
                <strong>{activeSupplyAlerts.length}</strong> supply item
                {activeSupplyAlerts.length === 1 ? '' : 's'} below reorder threshold:{' '}
                <span className="font-mono-num text-[var(--pos-text-muted)]">
                  {activeSupplyAlerts
                    .slice(0, 2)
                    .map((a) => `${a.name} (${a.quantityOnHand}/${a.reorderThreshold} ${a.unit})`)
                    .join(' · ')}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {openReorderRequestModal && (
                <button
                  type="button"
                  onClick={() => openReorderRequestModal('all_low_stock')}
                  className="font-semibold text-[var(--pos-accent-text)] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Reorder List
                </button>
              )}
              <button
                type="button"
                onClick={() => setSupplyAlertDismissed(true)}
                aria-label="Dismiss supply alert"
                className="p-0.5 rounded text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Search & Shortcut Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[200px]">
            <Input
              ref={searchInputRef}
              leftIcon={<Search className="w-4 h-4" />}
              placeholder={
                layoutTier === 'desktop'
                  ? 'Search services or scan barcode… (F4)'
                  : 'Search services…'
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
          </div>

          <Button
            variant="outline"
            size="md"
            onClick={() => {
              setScannerMode('barcode');
              setScannerOpen(true);
            }}
            title="Camera barcode checkout scan"
            aria-label="Scan barcode or QR"
          >
            <ScanBarcode className="w-4 h-4" />
            <span className="hidden sm:inline">Scan Barcode</span>
          </Button>

          <Button
            variant="outline"
            size="md"
            onClick={() => setCustomItemOpen(true)}
            title="Add custom printing service (F7)"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Custom</span>
          </Button>

          <Button
            variant={calculatorOpen ? 'primary' : 'outline'}
            size="md"
            aria-pressed={calculatorOpen}
            onClick={() => setCalculatorOpen((prev) => !prev)}
            title="Toggle standalone dynamic print pricing calculator"
          >
            <Calculator className="w-4 h-4" />
            <span className="hidden sm:inline">Price Calculator</span>
          </Button>

          <Button
            variant="outline"
            size="md"
            onClick={() => setRecallModalOpen(true)}
            title="Recall held order (F10)"
          >
            <RotateCcw className="w-4 h-4" />
            <span className="hidden sm:inline">
              Recall{heldOrders.length > 0 ? ` (${heldOrders.length})` : ''}
            </span>
          </Button>

          <div className="hidden sm:flex items-center border border-[var(--pos-border)] rounded-lg p-0.5 bg-[var(--pos-surface)]">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-md cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-slate-100 dark:bg-white/10 text-[var(--pos-text)]'
                  : 'text-[var(--pos-text-muted)]'
              }`}
              aria-label="Grid view"
            >
              <Grid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`p-1.5 rounded-md cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-slate-100 dark:bg-white/10 text-[var(--pos-text)]'
                  : 'text-[var(--pos-text-muted)]'
              }`}
              aria-label="List view"
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>

        {calculatorOpen ? (
          <div className="flex-1 overflow-y-auto pr-0.5 pb-20 lg:pb-2">
            <PrintPricingCalculator
              taxCurrency={taxCurr}
              onAddToOrder={handleAddCalculatedQuote}
              onClose={() => setCalculatorOpen(false)}
              onNotify={notify}
            />
          </div>
        ) : (
          <>
        {/* Category Strip + Favorites / Recent Filter */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                selectedCategoryId === 'all'
                  ? 'bg-[var(--pos-primary)] text-white shadow-xs'
                  : 'bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              <span>All</span>
            </button>
            {categories.map((cat) => {
              const catVisual = getCategoryVisualTheme(cat.name, cat.id);
              const isSelected = selectedCategoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--pos-primary)] text-white shadow-xs'
                      : 'bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isSelected ? 'bg-white' : catVisual.theme.dotClass
                    }`}
                  />
                  <ServiceIcon
                    name={catVisual.iconName}
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-white' : 'text-[var(--pos-text-muted)]'
                    }`}
                  />
                  <span>{cat.name}</span>
                </button>
              );
            })}
          </div>

          {settings.posLayout.showQuickItemsBar && (
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-white/10 rounded-lg shrink-0">
              {(['all', 'favorites', 'recent'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setQuickFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize cursor-pointer transition-colors ${
                    quickFilter === tab
                      ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                      : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Service Grid / List */}
        <div className="flex-1 overflow-y-auto pr-0.5 pb-20 lg:pb-2">
          {visibleServices.length === 0 ? (
            <EmptyState
              title="No matching printing services"
              description="Clear the search filter or add a new printing service in the Services module."
              actionLabel="Add Custom Service"
              onAction={() => setCustomItemOpen(true)}
            />
          ) : viewMode === 'grid' ? (
            <div className={`grid ${gridColsCls} gap-3`}>
              {visibleServices.map((srv) => {
                const catName =
                  categories.find((c) => c.id === srv.categoryId)?.name || 'Service';
                const visual = getServiceVisualTheme({
                  iconName: srv.iconName,
                  categoryName: catName,
                  categoryId: srv.categoryId,
                });
                return (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => handleQuickAddService(srv)}
                    style={{ borderRadius: 'var(--pos-radius)' }}
                    data-service-theme={visual.id}
                    className={`group text-left bg-[var(--pos-surface)] dark:bg-[#F8FAFC] dark:hover:bg-white border border-[var(--pos-border)] dark:border-slate-300 ${visual.hoverBorderClass} p-3 transition-all hover:shadow-sm active:scale-[0.98] flex flex-col justify-between gap-2.5 cursor-pointer`}
                  >
                    <div
                      className={`w-full h-16 rounded-lg ${visual.headerBgClass} flex items-center justify-center relative`}
                    >
                      <span
                        className={`h-11 w-11 rounded-xl border ${visual.badgeBgClass} ${visual.badgeBorderClass} ${visual.badgeTextClass} flex items-center justify-center shadow-2xs transition-transform duration-150 group-hover:scale-105`}
                      >
                        <ServiceIcon name={srv.iconName} className="w-6 h-6" />
                      </span>
                      {srv.isFavorite && (
                        <Star
                          aria-label="Favorite service"
                          className="w-3.5 h-3.5 absolute top-2 right-2 text-amber-500 fill-amber-400"
                        />
                      )}
                    </div>
                    <div className="min-w-0 w-full">
                      <div className="text-sm font-semibold text-[var(--pos-text)] dark:text-slate-900 truncate">
                        {srv.name}
                      </div>
                      {settings.posLayout.showCategoryOnCard && (
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--pos-text-muted)] dark:text-slate-600 truncate mt-0.5">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${visual.dotClass}`} />
                          <span className="truncate">
                            {catName} · {srv.sku}
                          </span>
                        </div>
                      )}
                    </div>
                    {settings.posLayout.showPriceOnCard && (
                      <div className="flex items-center justify-between w-full pt-0.5">
                        <span className="text-xs font-mono-num font-bold text-slate-900 dark:text-slate-900">
                          {formatCurrency(srv.basePrice, taxCurr)}
                          {settings.posLayout.showUnitOnCard ? `/${srv.unitLabel}` : ''}
                        </span>
                        <span className="h-6 w-6 rounded-full border border-[var(--pos-primary)]/45 bg-[var(--pos-primary)]/10 text-[var(--pos-primary)] flex items-center justify-center group-hover:bg-[var(--pos-primary)] group-hover:text-white transition-colors">
                          <Plus className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              {visibleServices.map((srv) => {
                const catName =
                  categories.find((c) => c.id === srv.categoryId)?.name || 'Service';
                const visual = getServiceVisualTheme({
                  iconName: srv.iconName,
                  categoryName: catName,
                  categoryId: srv.categoryId,
                });
                return (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => handleQuickAddService(srv)}
                    style={{ borderRadius: 'var(--pos-radius)' }}
                    data-service-theme={visual.id}
                    className={`group w-full text-left bg-[var(--pos-surface)] dark:bg-[#F8FAFC] dark:hover:bg-white border border-[var(--pos-border)] dark:border-slate-300 ${visual.hoverBorderClass} px-3.5 py-2.5 flex items-center justify-between gap-3 transition-all hover:shadow-sm cursor-pointer`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`h-10 w-10 rounded-xl border ${visual.badgeBgClass} ${visual.badgeBorderClass} ${visual.badgeTextClass} flex items-center justify-center shrink-0`}
                      >
                        <ServiceIcon name={srv.iconName} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--pos-text)] dark:text-slate-900 truncate flex items-center gap-1.5">
                          <span className="truncate">{srv.name}</span>
                          {srv.isFavorite && (
                            <Star className="w-3 h-3 text-amber-500 fill-amber-400 shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-[var(--pos-text-muted)] dark:text-slate-600 truncate">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${visual.dotClass}`} />
                          <span className="truncate">
                            {catName} · {srv.sku} ·{' '}
                            {srv.description || srv.pricingMethod.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm font-mono-num font-bold text-slate-900 dark:text-slate-900">
                        {formatCurrency(srv.basePrice, taxCurr)}/{srv.unitLabel}
                      </span>
                      <span className="h-7 w-7 rounded-full border border-[var(--pos-primary)]/45 bg-[var(--pos-primary)]/10 text-[var(--pos-primary)] flex items-center justify-center group-hover:bg-[var(--pos-primary)] group-hover:text-white transition-colors">
                        <Plus className="w-4 h-4" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
          </>
        )}
      </div>

      {/* Desktop & Tablet Landscape Persistent Right Cart Panel */}
      {layoutTier !== 'mobile' && (
        <aside
          style={{
            width:
              layoutTier === 'tablet'
                ? '310px'
                : `${Math.max(300, Math.min(440, settings.posLayout.cartPanelWidthPx))}px`,
            borderRadius: 'var(--pos-radius)',
          }}
          className="shrink-0 bg-[var(--pos-surface)] border border-[var(--pos-border)] p-4 flex flex-col max-h-[calc(100dvh-110px)]"
        >
          {cartPanelContent}
        </aside>
      )}

      {/* Mobile Sticky Cart Summary Bar (strictly compact above bottom nav) */}
      {layoutTier === 'mobile' && (
        <div className="fixed bottom-16 left-0 right-0 z-30 px-3 pb-2 pointer-events-none">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            style={{ borderRadius: 'var(--pos-radius)' }}
            className="pointer-events-auto w-full h-12 px-4 bg-[var(--pos-primary)] hover:bg-[var(--pos-primary-hover)] text-white shadow-lg flex items-center justify-between text-sm font-semibold cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingCart className="w-4 h-4" />
              <span>View cart · {cart.length} item(s)</span>
            </span>
            <span className="font-mono-num">
              {formatCurrency(orderTotals.totalAmount, taxCurr)}
            </span>
          </button>
        </div>
      )}

      {/* Mobile Cart Sheet */}
      <BottomSheet
        open={mobileCartOpen}
        onClose={() => setMobileCartOpen(false)}
        title="Current Order"
        subtitle={`${cart.length} item(s)`}
      >
        {cartPanelContent}
      </BottomSheet>

      {/* Dynamic Service Configurator */}
      <ServiceConfigurator
        open={Boolean(configService)}
        service={configService}
        onClose={() => setConfigService(null)}
        onConfirm={addConfiguredServiceToCart}
        isMobileLayout={layoutTier === 'mobile'}
      />

      {/* Checkout Modal */}
      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        totalAmount={orderTotals.totalAmount}
        taxAmount={orderTotals.taxAmount}
        taxRegionName={orderTotals.taxRegionName}
        taxBreakdown={orderTotals.taxBreakdown}
        regionalTaxRates={taxCurr.regionalTaxRates}
        selectedTaxRegionId={selectedTaxRegionId}
        onChangeTaxRegion={setSelectedTaxRegionId}
        customer={selectedCustomer}
        customerTransactions={transactions}
        customerName={selectedCustomer?.name || 'Walk-in Customer'}
        hasLinkedCustomer={Boolean(selectedCustomer)}
        customerAvailablePoints={selectedCustomer?.loyaltyPoints ?? 0}
        isMobileLayout={layoutTier === 'mobile'}
        onScanMoreItems={() => {
          setScannerMode('barcode');
          setScannerOpen(true);
        }}
        onCompletePayment={handleCompletePayment}
      />

      <PosQuickModals
        taxCurrency={taxCurr}
        customItemOpen={customItemOpen}
        onCloseCustomItem={() => setCustomItemOpen(false)}
        customName={customName}
        onChangeCustomName={setCustomName}
        customPrice={customPrice}
        onChangeCustomPrice={setCustomPrice}
        customQty={customQty}
        onChangeCustomQty={setCustomQty}
        onSubmitCustomItem={handleAddCustomItem}
        discountModalOpen={discountModalOpen}
        onCloseDiscountModal={() => setDiscountModalOpen(false)}
        orderDiscountType={orderDiscountType}
        onChangeOrderDiscountType={setOrderDiscountType}
        orderDiscountValue={orderDiscountValue}
        onChangeOrderDiscountValue={setOrderDiscountValue}
        recallModalOpen={recallModalOpen}
        onCloseRecallModal={() => setRecallModalOpen(false)}
        heldOrders={heldOrders}
        onRecallOrder={handleRecallOrder}
        quickCustomerOpen={quickCustomerOpen}
        onCloseQuickCustomer={() => setQuickCustomerOpen(false)}
        newCustName={newCustName}
        onChangeNewCustName={setNewCustName}
        newCustPhone={newCustPhone}
        onChangeNewCustPhone={setNewCustPhone}
        onSubmitQuickCustomer={async () => {
          if (!newCustName.trim()) return;
          const created = await createCustomer({ name: newCustName, phone: newCustPhone });
          setSelectedCustomerId(created.id);
          setNewCustName('');
          setNewCustPhone('');
          setQuickCustomerOpen(false);
        }}
        scannerOpen={scannerOpen}
        onCloseScanner={() => setScannerOpen(false)}
        searchQuery={searchQuery}
        onChangeSearchQuery={setSearchQuery}
        onScanCode={handlePosScanCode}
        onScanCodeDetailed={handlePosScanCodeDetailed}
        defaultContinuousScan={scannerMode === 'barcode'}
        scannerMode={scannerMode}
        cartItemCount={cart.length}
        cartTotal={orderTotals.totalAmount}
        onProceedToCheckout={() => setCheckoutOpen(true)}
        onNotify={notify}
      />

      {/* Receipt Preview */}
      <ReceiptModal
        open={Boolean(receiptTxn)}
        onClose={() => {
          setReceiptTxn(null);
          setReceiptIsDraft(false);
        }}
        transaction={receiptTxn}
        isDraft={receiptIsDraft}
      />
    </div>
  );
};
