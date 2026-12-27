import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cfg = window.NIAGARA_SUPABASE || {};

export const supabase = (cfg.url && cfg.anonKey)
  ? createClient(cfg.url, cfg.anonKey)
  : null;

/**
 * Normalize Moroccan phone numbers to international E.164 format (+212XXXXXXXXX).
 */
export function normalizePhone(raw = '') {
  const cleaned = String(raw).trim().replace(/[^\d+]/g, '');
  if (!cleaned) return '';

  let digits = cleaned.replace(/^\+/, '');
  if (digits.startsWith('00212')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('2120') && digits.length === 13) {
    digits = '212' + digits.slice(4);
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return '+212' + digits.slice(1);
  }
  if (digits.startsWith('212') && digits.length === 12) {
    return '+' + digits;
  }
  if (/^[567]\d{8}$/.test(digits)) {
    return '+212' + digits;
  }
  return cleaned.startsWith('+') ? cleaned : '+' + digits;
}

function phoneVariants(raw = '') {
  const norm = normalizePhone(raw);
  const set = new Set();
  if (norm) set.add(norm);
  if (norm.startsWith('+212') && norm.length === 13) {
    set.add('0' + norm.slice(4));
    set.add(norm.slice(1));
  }
  const rawCompact = String(raw).trim().replace(/\s+/g, '');
  if (rawCompact) set.add(rawCompact);
  return Array.from(set);
}

/**
 * Build the exact payload matching the live `public.orders` schema:
 *   customer_name, customer_phone, order_type, items_json, total_dh, notes, status
 */
export function buildOrdersPayload(order = {}) {
  const items_json = Array.isArray(order.items_json ?? order.items)
    ? (order.items_json ?? order.items).map((item) => ({
        name: item.name,
        quantity: Number(item.quantity ?? item.qty ?? 1),
        category: item.category || 'other',
        is_coffee: Boolean(item.is_coffee || item.category === 'hot' || item.category === 'iced'),
        unit_price: item.unit_price ?? item.unitPrice ?? null,
        options: item.options || item.optionsSummary || null,
        note: item.note || null
      }))
    : [];

  const noteParts = [];
  if (order.order_code) noteParts.push(`Ref: #${order.order_code}`);
  if (order.location) noteParts.push(`Lieu/Table: ${order.location}`);
  if (order.payment_method) noteParts.push(`Paiement: ${order.payment_method}`);
  if (order.delivery_fee && Number(order.delivery_fee) > 0) noteParts.push(`Livraison: ${order.delivery_fee} DH`);
  if (order.notes) noteParts.push(order.notes);

  return {
    customer_name: String(order.customer_name || order.customer || '').trim(),
    customer_phone: normalizePhone(order.customer_phone || order.phone || ''),
    order_type: order.order_type || order.type || 'dinein',
    items_json,
    total_dh: Number(order.total_dh ?? order.total ?? 0),
    notes: noteParts.length ? noteParts.join(' | ') : null,
    status: order.status || 'new'
  };
}

/**
 * Insert order into `public.orders` matching exact column names.
 * Does NOT silently open WhatsApp if Supabase insert fails — returns { saved: false, error }.
 * Opens WhatsApp automatically only when insert succeeds (or caller explicitly opts in).
 */
export async function submitOrderWithWhatsapp(order = {}, whatsappUrl = '') {
  if (!supabase) {
    const error = new Error('Supabase client is not configured');
    console.error('[Niagara] orders.insert aborted:', error.message);
    return { saved: false, data: null, error };
  }

  const payload = buildOrdersPayload(order);

  try {
    const { data, error } = await supabase.from('orders').insert(payload);
    if (error) {
      console.error('[Niagara] supabase.from("orders").insert failed:', error.message, error);
      return { saved: false, data: null, error };
    }
    if (whatsappUrl) {
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    }
    return { saved: true, data, error: null };
  } catch (err) {
    console.error('[Niagara] supabase.from("orders").insert exception:', err?.message || err, err);
    return { saved: false, data: null, error: err };
  }
}

/**
 * Fetch a single customer's loyalty card (read-only) by phone number.
 * Uses SECURITY DEFINER RPC `get_loyalty_card_by_phone` first, then falls back to `loyalty_cards`.
 */
export async function fetchCustomerLoyaltyCard(rawPhone = '') {
  const normalized = normalizePhone(rawPhone);
  if (!normalized || normalized.replace(/\D/g, '').length < 8) {
    return { card: null, error: new Error('INVALID_PHONE') };
  }
  if (!supabase) {
    return { card: null, error: new Error('SUPABASE_NOT_CONFIGURED') };
  }

  try {
    const rpcRes = await supabase.rpc('get_loyalty_card_by_phone', { p_phone: normalized });
    if (!rpcRes.error && rpcRes.data !== null && rpcRes.data !== undefined) {
      const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
      if (row) {
        return {
          card: {
            customer_name: row.customer_name || row.name || '',
            phone: row.phone || normalized,
            stamps_count: Math.max(0, Math.min(6, Number(row.stamps_count ?? 0))),
            free_drinks_available: Math.max(0, Number(row.free_drinks_available ?? 0))
          },
          error: null
        };
      }
      return { card: null, error: null };
    }

    const variants = phoneVariants(rawPhone);
    const { data, error } = await supabase
      .from('loyalty_cards')
      .select('phone, customer_name, stamps_count, free_drinks_available, total_orders, last_order_at, updated_at')
      .in('phone', variants)
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('[Niagara] loyalty_cards lookup failed:', error.message, error);
      return { card: null, error };
    }
    if (!data) {
      return { card: null, error: null };
    }
    return {
      card: {
        customer_name: data.customer_name || '',
        phone: data.phone || normalized,
        stamps_count: Math.max(0, Math.min(6, Number(data.stamps_count ?? 0))),
        free_drinks_available: Math.max(0, Number(data.free_drinks_available ?? 0))
      },
      error: null
    };
  } catch (err) {
    console.error('[Niagara] fetchCustomerLoyaltyCard exception:', err?.message || err);
    return { card: null, error: err };
  }
}
