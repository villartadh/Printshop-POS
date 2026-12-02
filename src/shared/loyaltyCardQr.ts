import type { Customer, InventoryItem, PrintService } from './types.ts';

export const LOYALTY_QR_PREFIX = 'PRINTSHOP-LOYALTY:';

export interface ParsedLoyaltyQrPayload {
  rawText: string;
  isExplicitLoyaltyPayload: boolean;
  customerId: string | null;
  memberCode: string | null;
  storeId: string | null;
  lookupCandidates: string[];
}

export type CustomerQrMatchMethod =
  | 'customer_id'
  | 'member_code'
  | 'phone'
  | 'email'
  | 'name';

export interface CustomerQrMatchResult {
  customer: Customer | null;
  matchedBy: CustomerQrMatchMethod | null;
  parsed: ParsedLoyaltyQrPayload;
}

export function buildLoyaltyMemberCode(
  customer: Pick<Customer, 'id'>,
): string {
  const cleaned = (customer.id || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 12);
  return `MEM-${cleaned || 'WALKIN'}`;
}

export function encodeLoyaltyCardQrPayload(
  customer: Pick<Customer, 'id'>,
  storeId?: string,
): string {
  const payload: {
    type: 'loyalty_card';
    customerId: string;
    code: string;
    storeId?: string;
  } = {
    type: 'loyalty_card',
    customerId: customer.id,
    code: buildLoyaltyMemberCode(customer),
  };
  const trimmedStore = (storeId || '').trim();
  if (trimmedStore) {
    payload.storeId = trimmedStore;
  }
  return JSON.stringify(payload);
}

function pushUnique(list: string[], value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return;
  const trimmed = String(value).trim();
  if (trimmed && !list.includes(trimmed)) {
    list.push(trimmed);
  }
}

export function parseLoyaltyCardQrPayload(rawText: string): ParsedLoyaltyQrPayload {
  if (typeof rawText !== 'string') {
    return {
      rawText: '',
      isExplicitLoyaltyPayload: false,
      customerId: null,
      memberCode: null,
      storeId: null,
      lookupCandidates: [],
    };
  }

  const trimmed = rawText.trim().slice(0, 2048);
  if (!trimmed) {
    return {
      rawText: '',
      isExplicitLoyaltyPayload: false,
      customerId: null,
      memberCode: null,
      storeId: null,
      lookupCandidates: [],
    };
  }

  const lookupCandidates: string[] = [];
  let isExplicitLoyaltyPayload = false;
  let customerId: string | null = null;
  let memberCode: string | null = null;
  let storeId: string | null = null;

  // 1. JSON loyalty QR payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const recordType = typeof record.type === 'string' ? record.type.toLowerCase() : '';
        if (
          recordType === 'loyalty_card' ||
          recordType === 'loyalty' ||
          typeof record.customerId === 'string' ||
          typeof record.loyaltyCode === 'string' ||
          typeof record.memberId === 'string'
        ) {
          isExplicitLoyaltyPayload = true;
        }

        if (typeof record.customerId === 'string' && record.customerId.trim()) {
          customerId = record.customerId.trim();
          pushUnique(lookupCandidates, customerId);
        }
        if (typeof record.memberId === 'string' && record.memberId.trim()) {
          if (!customerId) customerId = record.memberId.trim();
          pushUnique(lookupCandidates, record.memberId);
        }
        if (typeof record.code === 'string' && record.code.trim()) {
          memberCode = record.code.trim();
          pushUnique(lookupCandidates, memberCode);
        }
        if (typeof record.loyaltyCode === 'string' && record.loyaltyCode.trim()) {
          if (!memberCode) memberCode = record.loyaltyCode.trim();
          pushUnique(lookupCandidates, record.loyaltyCode);
        }
        if (typeof record.referenceCode === 'string' && record.referenceCode.trim()) {
          pushUnique(lookupCandidates, record.referenceCode);
        }
        if (typeof record.storeId === 'string' && record.storeId.trim()) {
          storeId = record.storeId.trim();
        }
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  // 2. Prefixed loyalty QR strings: PRINTSHOP-LOYALTY:<id>, LOYALTY:<id>, MEMBER:<id>
  const prefixMatch = trimmed.match(
    /^(?:PRINTSHOP-LOYALTY|LOYALTY_CARD|LOYALTY|MEMBER)\s*[:=]\s*(.+)$/i,
  );
  if (prefixMatch && prefixMatch[1]) {
    isExplicitLoyaltyPayload = true;
    const val = prefixMatch[1].trim();
    if (!customerId && !/^MEM-/i.test(val)) {
      customerId = val;
    }
    if (!memberCode && /^MEM-/i.test(val)) {
      memberCode = val.toUpperCase();
    }
    pushUnique(lookupCandidates, val);
  }

  // 3. URL / query-string payload (?customerId=...&code=...)
  if (
    trimmed.includes('=') &&
    (trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.includes('?') ||
      /^(customerId|loyalty|memberId|memberCode)=/i.test(trimmed))
  ) {
    try {
      const queryPart = trimmed.includes('?')
        ? trimmed.slice(trimmed.indexOf('?') + 1)
        : trimmed;
      const params = new URLSearchParams(queryPart);
      const qCustomerId = params.get('customerId') ?? params.get('memberId');
      const qCode = params.get('code') ?? params.get('loyalty') ?? params.get('memberCode');
      const qStore = params.get('storeId');
      if (qCustomerId || qCode) {
        isExplicitLoyaltyPayload = true;
      }
      if (qCustomerId && qCustomerId.trim()) {
        if (!customerId) customerId = qCustomerId.trim();
        pushUnique(lookupCandidates, qCustomerId);
      }
      if (qCode && qCode.trim()) {
        if (!memberCode) memberCode = qCode.trim();
        pushUnique(lookupCandidates, qCode);
      }
      if (qStore && qStore.trim() && !storeId) {
        storeId = qStore.trim();
      }
    } catch {
      // Fall back to raw value
    }
  }

  if (/^MEM-[A-Z0-9]{3,}$/i.test(trimmed)) {
    isExplicitLoyaltyPayload = true;
    if (!memberCode) memberCode = trimmed.toUpperCase();
  }

  pushUnique(lookupCandidates, trimmed);

  return {
    rawText: trimmed,
    isExplicitLoyaltyPayload,
    customerId,
    memberCode,
    storeId,
    lookupCandidates,
  };
}

function normalizePhone(value: string): string {
  return value.replace(/[^0-9+]/g, '');
}

export function matchCustomerFromQrScan(
  rawText: string,
  customers: Customer[],
): CustomerQrMatchResult {
  const parsed = parseLoyaltyCardQrPayload(rawText);
  const safeCustomers = Array.isArray(customers) ? customers.filter(Boolean) : [];

  if (parsed.lookupCandidates.length === 0 || safeCustomers.length === 0) {
    return { customer: null, matchedBy: null, parsed };
  }

  const lowerTargets = parsed.lookupCandidates.map((c) => c.toLowerCase());

  // 1. Exact customer ID match
  for (const target of lowerTargets) {
    const found = safeCustomers.find((c) => (c.id || '').trim().toLowerCase() === target);
    if (found) {
      return { customer: found, matchedBy: 'customer_id', parsed };
    }
  }

  // 2. Derived member code match (MEM-...)
  for (const target of lowerTargets) {
    const found = safeCustomers.find(
      (c) => buildLoyaltyMemberCode(c).toLowerCase() === target,
    );
    if (found) {
      return { customer: found, matchedBy: 'member_code', parsed };
    }
  }

  // 3. Exact email match
  for (const target of lowerTargets) {
    const found = safeCustomers.find(
      (c) => (c.email || '').trim().toLowerCase() === target && target.includes('@'),
    );
    if (found) {
      return { customer: found, matchedBy: 'email', parsed };
    }
  }

  // 4. Normalized phone match (minimum 7 digits)
  for (const candidate of parsed.lookupCandidates) {
    const normalizedTarget = normalizePhone(candidate);
    if (normalizedTarget.length < 7) continue;
    const found = safeCustomers.find((c) => {
      const custPhone = normalizePhone(c.phone || '');
      return custPhone.length >= 7 && custPhone === normalizedTarget;
    });
    if (found) {
      return { customer: found, matchedBy: 'phone', parsed };
    }
  }

  // 5. Exact name fallback (only for non-structured plain input >= 3 chars)
  if (!parsed.isExplicitLoyaltyPayload && parsed.rawText.length >= 3) {
    const targetName = parsed.rawText.toLowerCase();
    const found = safeCustomers.find(
      (c) => (c.name || '').trim().toLowerCase() === targetName,
    );
    if (found) {
      return { customer: found, matchedBy: 'name', parsed };
    }
  }

  return { customer: null, matchedBy: null, parsed };
}

export function matchServiceFromScan(
  rawText: string,
  services: PrintService[],
  inventory?: InventoryItem[],
): PrintService | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed || !Array.isArray(services) || services.length === 0) return null;

  const candidates: string[] = [];
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const rec = parsed as Record<string, unknown>;
        pushUnique(candidates, rec.barcode);
        pushUnique(candidates, rec.sku);
        pushUnique(candidates, rec.serviceId);
        pushUnique(candidates, rec.code);
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  const prefixMatch = trimmed.match(/^(?:barcode|sku|service|code)\s*[:=]\s*(.+)$/i);
  if (prefixMatch && prefixMatch[1]) {
    pushUnique(candidates, prefixMatch[1]);
  }
  pushUnique(candidates, trimmed);

  const activeServices = services.filter((s) => s && !s.isArchived);
  const lowerTargets = candidates.map((c) => c.toLowerCase());

  for (const target of lowerTargets) {
    const byBarcode = activeServices.find(
      (s) => (s.barcode || '').trim().toLowerCase() === target,
    );
    if (byBarcode) return byBarcode;
    const bySku = activeServices.find((s) => (s.sku || '').trim().toLowerCase() === target);
    if (bySku) return bySku;
    const byId = activeServices.find((s) => (s.id || '').trim().toLowerCase() === target);
    if (byId) return byId;
  }

  if (Array.isArray(inventory) && inventory.length > 0) {
    const matchedInv =
      inventory.find(
        (item) =>
          item.itemType === 'finished_product' &&
          lowerTargets.some(
            (target) =>
              (item.barcode || '').trim().toLowerCase() === target ||
              (item.sku || '').trim().toLowerCase() === target,
          ),
      ) ||
      inventory.find((item) =>
        lowerTargets.some(
          (target) =>
            (item.barcode || '').trim().toLowerCase() === target ||
            (item.sku || '').trim().toLowerCase() === target,
        ),
      );

    if (matchedInv) {
      const linkedService = activeServices.find((s) =>
        (s.consumables || []).some((c) => c.inventoryItemId === matchedInv.id),
      );
      if (linkedService) return linkedService;
    }
  }

  return null;
}
