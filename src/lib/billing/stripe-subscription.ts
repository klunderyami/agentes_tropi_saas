import 'server-only';
import { stripeRequest, verifyEmprendedorPrice } from './stripe-client';
import { stripeBillingConfig } from './stripe-config';

function configPrice(){return stripeBillingConfig().priceId;}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readEmprendedorSubscription(id: string) {
  if (!/^sub_[A-Za-z0-9]+$/.test(id)) throw new Error('INVALID_SUBSCRIPTION');
  const priceId = configPrice();
  const config = stripeBillingConfig();
  const sub = await stripeRequest('/subscriptions/' + id) as {
    id: string; livemode: boolean; status: string; customer: string;
    latest_invoice: string; cancel_at_period_end: boolean;
    metadata?: { organization_id?: string; attempt_id?: string };
    items?: { has_more?: boolean; data?: Array<{ price?: { id?: string }; quantity?: number; current_period_start?: number; current_period_end?: number }> };
  };
  if(sub.id===id && sub.livemode===config.liveMode && !sub.metadata?.organization_id && !sub.metadata?.attempt_id && !sub.items?.data?.some(i=>i.price?.id===priceId)) return null;
  await verifyEmprendedorPrice();
  const org = sub.metadata?.organization_id;
  const attempt = sub.metadata?.attempt_id;
  const item = sub.items?.data?.[0];
  if (sub.id !== id || sub.livemode !== config.liveMode || !org || !UUID.test(org)
    || !attempt || !UUID.test(attempt) || !/^cus_[A-Za-z0-9]+$/.test(sub.customer)
    || sub.items?.has_more !== false || sub.items.data?.length !== 1
    || item?.price?.id !== priceId || item.quantity !== 1) throw new Error('SUBSCRIPTION_MISMATCH');
  const start = item.current_period_start;
  const end = item.current_period_end;
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isSafeInteger(start)
    || !Number.isSafeInteger(end) || start <= 0 || end <= start) throw new Error('INVALID_PERIOD');
  let paid = false;
  if (sub.status === 'active' && /^in_[A-Za-z0-9]+$/.test(sub.latest_invoice)) {
    const invoice = await stripeRequest('/invoices/' + sub.latest_invoice) as {
      id?: string; customer?: string; livemode?: boolean; status?: string; currency?: string;
      parent?: { subscription_details?: { subscription?: string } };
    };
    paid = invoice.id === sub.latest_invoice && invoice.customer === sub.customer
      && invoice.livemode === config.liveMode && invoice.status === 'paid'
      && invoice.currency === 'mxn' && invoice.parent?.subscription_details?.subscription === id;
  }
  return { organizationId: org, attemptId: attempt, subscriptionId: id, customerId: sub.customer,
    status: sub.status, paid, periodStart: new Date(start * 1000).toISOString(),
    periodEnd: new Date(end * 1000).toISOString(), cancelAtPeriodEnd: sub.cancel_at_period_end === true,
    eligible: paid && start <= Date.now()/1000 && end > Date.now()/1000 };
}
// Eligibility is not authorization to grant access. Match the persisted checkout
// attempt, enforce event idempotency and reconcile transactionally before provisioning.
