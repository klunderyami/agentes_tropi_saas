import 'server-only';
import { stripeRequest } from './stripe-client';

// Caller must authenticate the organization owner and resolve customerId from
// the organization's persisted Stripe subscription, never from form input.
export async function createBillingPortal(customerId: string, requestId: string) {
  if (!/^cus_[A-Za-z0-9]+$/.test(customerId) || !/^[0-9a-f-]{36}$/i.test(requestId)) throw new Error('INVALID_PORTAL_REQUEST');
  const result = await stripeRequest('/billing_portal/sessions', new URLSearchParams({
    customer: customerId,
    return_url: 'https://agentes-tropi-saas.vercel.app/workspace?section=plans',
  }), 'portal-' + requestId) as {url?: string};
  if (!result.url) throw new Error('INVALID_PORTAL_RESPONSE');
  const url = new URL(result.url);
  if (url.origin !== 'https://billing.stripe.com' || url.username || url.password) throw new Error('INVALID_PORTAL_URL');
  return url.href;
}
