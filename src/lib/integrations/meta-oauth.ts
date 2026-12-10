import 'server-only';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';

export function metaOAuthConfig() {
  const appId = process.env.META_APP_ID?.trim();
  const secret = process.env.META_APP_SECRET?.trim();
  const rawVersion = process.env.META_GRAPH_API_VERSION?.trim();
  const version = rawVersion && /^\d+\.\d+$/.test(rawVersion) ? 'v'+rawVersion : rawVersion;
  const origin = process.env.META_OAUTH_ORIGIN?.trim().replace(/\/$/, '');
  if (!appId || !/^\d+$/.test(appId)) throw new Error('META_APP_ID_INVALID');
  if (!secret) throw new Error('META_APP_SECRET_MISSING');
  if (!version || !/^v\d+\.\d+$/.test(version)) throw new Error('META_GRAPH_API_VERSION_INVALID');
  if (!origin) throw new Error('META_OAUTH_ORIGIN_MISSING');
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) throw new Error('INVALID_META_ORIGIN');
  return { appId, secret, version, origin, redirectUri: origin + '/api/integrations/meta/callback' };
}

export type MetaState = { org: string; user: string; nonce: string; expires: number };
function sign(value: string) {
  return createHmac('sha256', metaOAuthConfig().secret).update('tropi-meta-oauth-v1:' + value).digest('base64url');
}
export function createMetaState(org: string, user: string) {
  const state: MetaState = { org, user, nonce: randomBytes(32).toString('base64url'), expires: Date.now() + 600000 };
  const payload = Buffer.from(JSON.stringify(state)).toString('base64url');
  return payload + '.' + sign(payload);
}
export function readMetaState(value: string): MetaState {
  if (value.length > 2048) throw new Error('INVALID_STATE');
  const parts = value.split('.');
  if (parts.length !== 2) throw new Error('INVALID_STATE');
  const [payload, signature] = parts;
  const a = Buffer.from(signature), b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a,b)) throw new Error('INVALID_STATE');
  const state = JSON.parse(Buffer.from(payload,'base64url').toString('utf8')) as MetaState;
  if (!state.org || !state.user || !state.nonce || !Number.isFinite(state.expires) || state.expires <= Date.now()) throw new Error('INVALID_STATE');
  return state;
}
export function metaAuthorizationUrl(state: string) {
  const config = metaOAuthConfig();
  const url = new URL('https://www.facebook.com/' + config.version + '/dialog/oauth');
  url.search = new URLSearchParams({client_id:config.appId,redirect_uri:config.redirectUri,response_type:'code',state,scope:['pages_show_list','pages_read_engagement','instagram_basic',...(process.env.META_FACEBOOK_PUBLISH_SCOPE_ENABLED==='true'?['pages_manage_posts']:[]),...(process.env.META_INSTAGRAM_PUBLISH_SCOPE_ENABLED==='true'?['instagram_content_publish']:[])].join(',')}).toString();
  return url;
}
