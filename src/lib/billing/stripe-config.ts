import 'server-only';

export const EMPRENDEDOR = Object.freeze({
  planKey: 'basico',
  currency: 'mxn',
  unitAmount: 29900,
  interval: 'month',
  taxBehavior: 'inclusive',
  monthlyRuns: 300,
  agents: 10,
} as const);

export function stripeBillingConfig() {
  if (process.env.STRIPE_BILLING_ENABLED !== 'true') {
    throw new Error('BILLING_DISABLED');
  }
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  const priceId = process.env.STRIPE_PRICE_EMPRENDEDOR?.trim();
  if (!secretKey || !/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(secretKey)
    || !webhookSecret || !/^whsec_[A-Za-z0-9]+$/.test(webhookSecret)
    || !priceId || !/^price_[A-Za-z0-9]+$/.test(priceId)) {
    throw new Error('BILLING_CONFIGURATION_INVALID');
  }
  return { secretKey, webhookSecret, priceId, liveMode: secretKey.includes('_live_') };
}
