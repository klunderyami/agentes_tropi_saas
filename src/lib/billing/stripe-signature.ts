import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { stripeBillingConfig } from './stripe-config';

export function verifyStripeEvent(raw: Buffer, signature: string) {
  const config = stripeBillingConfig();
  if (raw.length > 1048576 || signature.length > 8192) throw new Error('INVALID_WEBHOOK');
  const parts = signature.split(',').map(x => x.trim());
  const timestamps = parts.filter(x => x.startsWith('t='));
  if (timestamps.length !== 1) throw new Error('INVALID_TIMESTAMP');
  const timestamp = timestamps[0].slice(2);
  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(Date.now()/1000 - Number(timestamp)) > 300) throw new Error('INVALID_TIMESTAMP');
  const expected = createHmac('sha256', config.webhookSecret).update(timestamp + '.').update(raw).digest();
  const valid = parts.filter(x => /^v1=[a-fA-F0-9]{64}$/.test(x)).some(x => timingSafeEqual(expected, Buffer.from(x.slice(3), 'hex')));
  if (!valid) throw new Error('INVALID_SIGNATURE');
  const event = JSON.parse(raw.toString('utf8')) as { id?: string; type?: string; livemode?: boolean; data?: { object?: unknown } };
  if (!event || typeof event.id !== 'string' || !/^evt_[A-Za-z0-9]+$/.test(event.id)
    || typeof event.type !== 'string' || event.livemode !== config.liveMode || !event.data?.object) throw new Error('INVALID_EVENT');
  return { id: event.id, type: event.type, object: event.data.object };
}
