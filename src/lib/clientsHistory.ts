import {
  isOrderRealizedPaidAndDelivered,
  type ClientHistoryOrder,
  type ClientHistoryOrderItem,
  type ClientHistoryRecord,
  type ClientsHistoryResponse,
  type CustomerPublic,
  type Order,
  type OrderItem,
  type OrderStatus,
  type PaymentMethod,
  type PaymentVerificationStatus,
} from './commerce';
import { getBdPhoneDedupeKey, normalizeBdPhone } from './phone';

export interface RawCustomerInput {
  id?: string | null;
  uid?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  defaultAddress?: string | null;
  default_address?: string | null;
  defaultCity?: string | null;
  default_city?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
}

export interface RawOrderInput {
  id?: string | null;
  orderNumber?: string | null;
  order_number?: string | null;
  customerUid?: string | null;
  customer_uid?: string | null;
  customerName?: string | null;
  customer_name?: string | null;
  customerPhone?: string | null;
  customer_phone?: string | null;
  customerEmail?: string | null;
  customer_email?: string | null;
  address?: string | null;
  city?: string | null;
  items?: unknown;
  subtotalBDT?: number | null;
  subtotal_bdt?: number | null;
  discountBDT?: number | null;
  discount_bdt?: number | null;
  deliveryFeeBDT?: number | null;
  delivery_fee_bdt?: number | null;
  totalBDT?: number | null;
  total_bdt?: number | null;
  paymentMethod?: string | null;
  payment_method?: string | null;
  paymentVerificationStatus?: string | null;
  payment_verification_status?: string | null;
  status?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
}

function normalizeOrderItem(raw: unknown): ClientHistoryOrderItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const it = raw as Partial<OrderItem> & Record<string, unknown>;
  const qty = Math.max(0, Math.round(Number(it.quantity ?? it.qty ?? 0)));
  const unitPrice = Number(it.unitPriceBDT ?? it.unit_price_bdt ?? it.price ?? 0);
  const safeUnit = Number.isFinite(unitPrice) ? unitPrice : 0;
  const titleEn = String(it.titleEn ?? it.title_en ?? it.title ?? 'Item').trim();
  const titleBn = String(it.titleBn ?? it.title_bn ?? titleEn).trim();
  const variant = String(it.variantLabel ?? it.variant_label ?? it.variant ?? '').trim();
  const color = String(it.color ?? '').trim();
  return {
    productId: String(it.productId ?? it.product_id ?? '').trim(),
    title: titleEn || titleBn || 'Item',
    titleEn: titleEn || titleBn || 'Item',
    titleBn: titleBn || titleEn || 'Item',
    variant,
    color,
    quantity: qty,
    unitPriceBDT: safeUnit,
    lineTotalBDT: qty * safeUnit,
  };
}

function normalizeOrder(raw: RawOrderInput): {
  order: ClientHistoryOrder;
  customerUid: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  city: string;
  address: string;
} {
  const orderNumber = String(raw.orderNumber ?? raw.order_number ?? raw.id ?? '').trim();
  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  const items = itemsRaw
    .map(normalizeOrderItem)
    .filter((x): x is ClientHistoryOrderItem => Boolean(x));

  const status = String(raw.status ?? 'pending') as OrderStatus;
  const paymentMethod = String(raw.paymentMethod ?? raw.payment_method ?? 'cod') as PaymentMethod;
  const paymentVerificationStatus = String(
    raw.paymentVerificationStatus ?? raw.payment_verification_status ?? 'pending_cod'
  ) as PaymentVerificationStatus;

  const subtotal = Number(raw.subtotalBDT ?? raw.subtotal_bdt ?? 0) || 0;
  const discount = Number(raw.discountBDT ?? raw.discount_bdt ?? 0) || 0;
  const delivery = Number(raw.deliveryFeeBDT ?? raw.delivery_fee_bdt ?? 0) || 0;
  const total = Number(raw.totalBDT ?? raw.total_bdt ?? 0) || 0;
  const createdAt = String(raw.createdAt ?? raw.created_at ?? '');

  return {
    order: {
      id: String(raw.id ?? orderNumber),
      orderNumber,
      status,
      paymentMethod,
      paymentVerificationStatus,
      subtotalBDT: subtotal,
      discountBDT: discount,
      deliveryFeeBDT: delivery,
      totalBDT: total,
      createdAt,
      items,
    },
    customerUid: raw.customerUid ?? raw.customer_uid ?? null,
    customerName: String(raw.customerName ?? raw.customer_name ?? '').trim(),
    customerPhone: String(raw.customerPhone ?? raw.customer_phone ?? '').trim(),
    customerEmail: String(raw.customerEmail ?? raw.customer_email ?? '').trim(),
    city: String(raw.city ?? '').trim(),
    address: String(raw.address ?? '').trim(),
  };
}

/**
 * Pure helper to merge registered customer profiles and orders (including guest orders)
 * into a deduplicated Clients & Purchase History directory.
 * Dedupe precedence:
 *   1. Normalized Bangladesh phone key (`01XXXXXXXXX`, handling Bengali digits and +88/88 prefixes)
 *   2. Lowercase email address
 *   3. Order identifier fallback (`order:<orderNumber>`)
 */
export function buildClientsHistoryFromRecords(params: {
  customers: Array<RawCustomerInput | CustomerPublic>;
  orders: Array<RawOrderInput | Order>;
  search?: string;
}): ClientsHistoryResponse {
  const buckets = new Map<string, ClientHistoryRecord>();
  const uidToKey = new Map<string, string>();
  const emailToKey = new Map<string, string>();

  const registerAlias = (
    key: string,
    uid: string | null | undefined,
    email: string | undefined
  ) => {
    if (uid && !uidToKey.has(uid)) uidToKey.set(uid, key);
    const lcEmail = (email || '').trim().toLowerCase();
    if (lcEmail && !emailToKey.has(lcEmail)) emailToKey.set(lcEmail, key);
  };

  for (const rawCust of params.customers || []) {
    const c = rawCust as RawCustomerInput;
    const rawPhone = String(c.phone ?? '').trim();
    const normPhone = normalizeBdPhone(rawPhone) || '';
    const phoneKey = getBdPhoneDedupeKey(rawPhone);
    const email = String(c.email ?? '').trim();
    const lcEmail = email.toLowerCase();
    const uid = c.uid ? String(c.uid) : null;
    const city = String(c.defaultCity ?? c.default_city ?? '').trim();
    const address = String(c.defaultAddress ?? c.default_address ?? '').trim();
    const name = String(c.name ?? '').trim() || email || rawPhone || 'Customer';

    let key = phoneKey ? `phone:${phoneKey}` : lcEmail ? `email:${lcEmail}` : '';
    if (!key && uid) key = `uid:${uid}`;
    if (!key) continue;

    // Reuse existing bucket if same email or uid already registered
    if (!buckets.has(key) && lcEmail && emailToKey.has(lcEmail)) {
      key = emailToKey.get(lcEmail)!;
    } else if (!buckets.has(key) && uid && uidToKey.has(uid)) {
      key = uidToKey.get(uid)!;
    }

    const existing = buckets.get(key);
    if (existing) {
      existing.isRegistered = true;
      if (!existing.customerUid && uid) existing.customerUid = uid;
      if (!existing.name && name) existing.name = name;
      if (!existing.phone && (normPhone || rawPhone)) {
        existing.phone = normPhone || rawPhone;
        existing.normalizedPhone = normPhone || phoneKey;
      }
      if (!existing.email && email) existing.email = email;
      if (!existing.city && city) existing.city = city;
      if (!existing.address && address) existing.address = address;
    } else {
      buckets.set(key, {
        id: key,
        name,
        phone: normPhone || rawPhone,
        normalizedPhone: normPhone || phoneKey,
        email,
        city,
        address,
        isRegistered: true,
        customerUid: uid,
        orderCount: 0,
        totalUnits: 0,
        totalSpentBDT: 0,
        firstOrderAt: null,
        lastOrderAt: null,
        orders: [],
      });
    }
    registerAlias(key, uid, email);
  }

  for (const rawOrd of params.orders || []) {
    const normalized = normalizeOrder(rawOrd as RawOrderInput);
    const { order, customerUid, customerName, customerPhone, customerEmail, city, address } =
      normalized;
    const normPhone = normalizeBdPhone(customerPhone) || '';
    const phoneKey = getBdPhoneDedupeKey(customerPhone);
    const lcEmail = customerEmail.toLowerCase();

    let key = '';
    if (phoneKey && buckets.has(`phone:${phoneKey}`)) {
      key = `phone:${phoneKey}`;
    } else if (customerUid && uidToKey.has(customerUid)) {
      key = uidToKey.get(customerUid)!;
    } else if (lcEmail && emailToKey.has(lcEmail)) {
      key = emailToKey.get(lcEmail)!;
    } else if (phoneKey) {
      key = `phone:${phoneKey}`;
    } else if (lcEmail) {
      key = `email:${lcEmail}`;
    } else {
      key = `order:${order.orderNumber || order.id}`;
    }

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        id: key,
        name: customerName || customerEmail || normPhone || customerPhone || 'Guest Customer',
        phone: normPhone || customerPhone,
        normalizedPhone: normPhone || phoneKey,
        email: customerEmail,
        city,
        address,
        isRegistered: false,
        customerUid,
        orderCount: 0,
        totalUnits: 0,
        totalSpentBDT: 0,
        firstOrderAt: null,
        lastOrderAt: null,
        orders: [],
      };
      buckets.set(key, bucket);
    } else {
      if (
        (!bucket.name || bucket.name === 'Guest Customer' || bucket.name === 'Customer') &&
        customerName
      ) {
        bucket.name = customerName;
      }
      if (!bucket.phone && (normPhone || customerPhone)) {
        bucket.phone = normPhone || customerPhone;
        bucket.normalizedPhone = normPhone || phoneKey;
      }
      if (!bucket.email && customerEmail) bucket.email = customerEmail;
      if (!bucket.city && city) bucket.city = city;
      if (!bucket.address && address) bucket.address = address;
      if (!bucket.customerUid && customerUid) bucket.customerUid = customerUid;
    }
    registerAlias(key, customerUid, customerEmail);

    bucket.orders.push(order);
    bucket.orderCount += 1;

    if (order.status !== 'cancelled' && order.status !== 'returned_to_sender') {
      bucket.totalSpentBDT += Number(order.totalBDT || 0);
      bucket.totalUnits += order.items.reduce((sum, it) => sum + Math.max(0, it.quantity), 0);
    }

    if (order.createdAt) {
      if (!bucket.firstOrderAt || order.createdAt < bucket.firstOrderAt) {
        bucket.firstOrderAt = order.createdAt;
      }
      if (!bucket.lastOrderAt || order.createdAt > bucket.lastOrderAt) {
        bucket.lastOrderAt = order.createdAt;
      }
    }
  }

  let clients = Array.from(buckets.values()).map((client) => {
    const returnedCount = client.orders.filter(
      (o) => o.status === 'returned_to_sender'
    ).length;
    const cancelledCount = client.orders.filter(
      (o) =>
        o.status === 'cancelled' ||
        o.status === 'returned_to_sender' ||
        o.paymentVerificationStatus === 'failed'
    ).length;
    const realizedSpentBDT = Math.round(
      client.orders.reduce(
        (sum, o) => (isOrderRealizedPaidAndDelivered(o) ? sum + Number(o.totalBDT || 0) : sum),
        0
      )
    );
    return {
      ...client,
      cancelledCount,
      returnedCount,
      autoRiskFlag: (cancelledCount >= 2 || returnedCount >= 2 ? 'yellow' : 'green') as
        | 'green'
        | 'yellow',
      totalSpentBDT: Math.round(client.totalSpentBDT),
      realizedSpentBDT,
      orders: [...client.orders].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    };
  });

  clients.sort((a, b) => {
    const aTime = a.lastOrderAt || '';
    const bTime = b.lastOrderAt || '';
    if (aTime !== bTime) return bTime.localeCompare(aTime);
    if (a.totalSpentBDT !== b.totalSpentBDT) return b.totalSpentBDT - a.totalSpentBDT;
    return a.name.localeCompare(b.name);
  });

  const q = (params.search || '').trim().toLowerCase();
  if (q) {
    const qPhoneKey = getBdPhoneDedupeKey(q);
    clients = clients.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (c.email.toLowerCase().includes(q)) return true;
      if (c.phone.toLowerCase().includes(q)) return true;
      if (c.normalizedPhone && c.normalizedPhone.includes(q)) return true;
      if (qPhoneKey && c.normalizedPhone && c.normalizedPhone.includes(qPhoneKey)) return true;
      if (c.city.toLowerCase().includes(q)) return true;
      if (c.address.toLowerCase().includes(q)) return true;
      if (c.orders.some((o) => o.orderNumber.toLowerCase().includes(q))) return true;
      if (c.orders.some((o) => o.items.some((it) => it.title.toLowerCase().includes(q)))) {
        return true;
      }
      return false;
    });
  }

  const summary = clients.reduce(
    (acc, c) => {
      acc.totalClients += 1;
      if (c.isRegistered) acc.registeredClients += 1;
      if (c.orderCount >= 2) acc.repeatBuyers += 1;
      acc.lifetimeSpendBDT += c.totalSpentBDT;
      acc.totalUnitsSold += c.totalUnits;
      return acc;
    },
    {
      totalClients: 0,
      registeredClients: 0,
      repeatBuyers: 0,
      lifetimeSpendBDT: 0,
      totalUnitsSold: 0,
    }
  );

  return { ok: true, clients, summary };
}
