import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cfg = window.NIAGARA_SUPABASE || {};

export const supabase = (cfg.url && cfg.anonKey)
  ? createClient(cfg.url, cfg.anonKey)
  : null;

/**
 * Normalize Moroccan phone numbers to international E.164 format (+212XXXXXXXXX).
 * Examples:
 *   "06 57 20 96 13" -> "+212657209613"
 *   "00212657209613" -> "+212657209613"
 *   "212657209613"   -> "+212657209613"
 *   "+212657209613"  -> "+212657209613"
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

/**
 * Build possible stored representations (international + local Moroccan)
 * so lookups match whether records were saved as +2126... or 06...
 */
function phoneVariants(raw = '') {
  const norm = normalizePhone(raw);
  const set = new Set();
  if (norm) set.add(norm);
  if (norm.startsWith('+212') && norm.length === 13) {
    const local = '0' + norm.slice(4);
    set.add(local);
    set.add(norm.slice(1)); // 2126...
  }
  const rawCompact = String(raw).trim().replace(/\s+/g, '');
  if (rawCompact) set.add(rawCompact);
  return Array.from(set);
}

/**
 * Save order to Supabase `orders` table first, then always open WhatsApp link
 * inside `finally` even if a network or permission error happens.
 */
export async function submitOrderWithWhatsapp(order = {}, whatsappUrl = '') {
  let saved = false;
  let error = null;
  let data = null;

  try {
    if (!supabase) {
      throw new Error('Supabase client is not configured');
    }

    const items = Array.isArray(order.items)
      ? order.items.map((item) => ({
          name: item.name,
          quantity: Number(item.quantity ?? item.qty ?? 1),
          category: item.category || 'other',
          is_coffee: Boolean(item.is_coffee),
          unit_price: item.unit_price ?? item.unitPrice ?? null,
          options: item.options || item.optionsSummary || null,
          note: item.note || null
        }))
      : [];

    const payload = {
      order_code: order.order_code || order.id || null,
      customer_name: order.customer_name || order.customer || '',
      phone: normalizePhone(order.phone || ''),
      order_type: order.order_type || order.type || 'dinein',
      location: order.location || null,
      payment_method: order.payment_method || order.payment || null,
      items,
      subtotal: Number(order.subtotal ?? 0),
      delivery_fee: Number(order.delivery_fee ?? order.delivery ?? 0),
      total: Number(order.total ?? 0),
      notes: order.notes || null,
      status: order.status || 'new'
    };

    const res = await supabase.from('orders').insert(payload);
    if (res.error) {
      error = res.error;
      console.warn('[Niagara] Order insert failed:', res.error.message);
    } else {
      saved = true;
      data = res.data;
    }
  } catch (err) {
    error = err;
    console.warn('[Niagara] Order submission error:', err?.message || err);
  } finally {
    if (whatsappUrl) {
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    }
  }

  return { saved, data, error };
}

/**
 * Fetch a single customer's loyalty card (read-only) by phone number.
 * Tries optional RPC `get_loyalty_card_by_phone` first (recommended for strict RLS),
 * then falls back to querying `loyalty_cards` directly.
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
    // Attempt 1: SECURITY DEFINER RPC (safe with strict RLS on loyalty_cards)
    const rpcRes = await supabase.rpc('get_loyalty_card_by_phone', { p_phone: normalized });
    if (!rpcRes.error && rpcRes.data) {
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

    // Attempt 2: Direct SELECT (works when anon SELECT policy is enabled)
    const variants = phoneVariants(rawPhone);
    const { data, error } = await supabase
      .from('loyalty_cards')
      .select('customer_name, phone, stamps_count, free_drinks_available')
      .in('phone', variants)
      .limit(1)
      .maybeSingle();

    if (error) {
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
    return { card: null, error: err };
  }
}
