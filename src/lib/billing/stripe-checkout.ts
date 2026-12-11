import 'server-only';
import { verifyEmprendedorPrice, stripeRequest } from './stripe-client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Internal transport only. The caller must authenticate the owner and atomically
// reserve a single checkout attempt per organization before invoking this service.
export async function createEmprendedorCheckout(organizationId: string, attemptId: string) {
  if (!UUID.test(organizationId) || !UUID.test(attemptId)) throw new Error('INVALID_CHECKOUT');
  const origin = 'https://agentes-tropi-saas.vercel.app';
  const price = await verifyEmprendedorPrice();
  const body = new URLSearchParams({
    mode: 'subscription',
    'line_items[0][price]': price,
    'line_items[0][quantity]': '1',
    client_reference_id: organizationId,
    'metadata[organization_id]': organizationId,
    'metadata[attempt_id]': attemptId,
    'subscription_data[metadata][organization_id]': organizationId,
    'subscription_data[metadata][attempt_id]': attemptId,
    'automatic_tax[enabled]': 'true',
    success_url: origin + '/workspace?section=plans&billing=processing&org=' + organizationId,
    cancel_url: origin + '/workspace?section=plans&billing=cancelled&org=' + organizationId,
  });
  const session = await stripeRequest('/checkout/sessions', body, 'emprendedor-' + attemptId) as {
    id?: string; url?: string;
  };
  if (!session.id || !/^cs_(test|live)_[A-Za-z0-9]+$/.test(session.id) || !session.url) throw new Error('INVALID_CHECKOUT_RESPONSE');
  const url = new URL(session.url);
  if (url.origin !== 'https://checkout.stripe.com' || url.username || url.password) throw new Error('INVALID_CHECKOUT_URL');
  return { id: session.id, url: url.href };
}
