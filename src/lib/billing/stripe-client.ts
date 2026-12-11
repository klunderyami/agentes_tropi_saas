import 'server-only';
import { EMPRENDEDOR, stripeBillingConfig } from './stripe-config';

export async function stripeRequest(path: string, body?: URLSearchParams, idempotencyKey?: string): Promise<unknown> {
  const config = stripeBillingConfig();
  if (!/^\/[a-zA-Z0-9_/-]+$/.test(path) || path.includes('//')) throw new Error('INVALID_STRIPE_PATH');
  if (body && !idempotencyKey) throw new Error('IDEMPOTENCY_REQUIRED');
  const response = await fetch('https://api.stripe.com/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + config.secretKey,
      'Stripe-Version': '2025-03-31.basil',
      ...(body ? {'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': idempotencyKey!} : {}),
    },
    body,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('STRIPE_REQUEST_FAILED');
  return response.json();
}

export async function verifyEmprendedorPrice() {
  const config = stripeBillingConfig();
  const price = await stripeRequest('/prices/' + config.priceId) as {
    id?: string; active?: boolean; livemode?: boolean; currency?: string;
    unit_amount?: number; tax_behavior?: string; type?: string;
    recurring?: { interval?: string; interval_count?: number; usage_type?: string };
  };
  if (price.id !== config.priceId || price.active !== true || price.livemode !== config.liveMode
    || price.currency !== EMPRENDEDOR.currency || price.unit_amount !== EMPRENDEDOR.unitAmount
    || price.tax_behavior !== EMPRENDEDOR.taxBehavior || price.type !== 'recurring'
    || price.recurring?.interval !== EMPRENDEDOR.interval || price.recurring?.interval_count !== 1
    || price.recurring?.usage_type !== 'licensed') throw new Error('STRIPE_PRICE_MISMATCH');
  return config.priceId;
}
