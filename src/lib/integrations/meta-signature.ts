import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

export function safeEqual(a:string,b:string):boolean {
  const x=Buffer.from(a,'utf8'), y=Buffer.from(b,'utf8');
  return x.length===y.length && timingSafeEqual(x,y);
}
export function validMetaSignature(body:Uint8Array,signature:string|null):boolean {
  const secret=process.env.META_APP_SECRET;
  if(!secret||!signature||!/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  return safeEqual(signature,'sha256='+createHmac('sha256',secret).update(body).digest('hex'));
}
export function validMetaChallenge(mode:string|null,token:string|null):boolean {
  const expected=process.env.META_WEBHOOK_VERIFY_TOKEN;
  return mode==='subscribe' && !!expected && !!token && safeEqual(expected,token);
}
