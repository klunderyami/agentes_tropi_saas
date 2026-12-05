import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function encryptionKey(): Buffer {
  const raw = process.env.INTEGRATION_ENCRYPTION_KEY;
  if (!raw || !/^[a-f0-9]{64}$/i.test(raw)) throw new Error('INTEGRATION_ENCRYPTION_NOT_CONFIGURED');
  return Buffer.from(raw, 'hex');
}
function associatedData(org: string, provider: string): Buffer {
  return Buffer.from(JSON.stringify(['workspace-integration', 1, org, provider]), 'utf8');
}
export function encryptCredentials(org: string, provider: string, credentials: Record<string,string>): string {
  const plaintext = Buffer.from(JSON.stringify(credentials), 'utf8');
  if (plaintext.length > 16384) throw new Error('CREDENTIALS_TOO_LARGE');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(associatedData(org, provider));
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}
export function decryptCredentials(org: string, provider: string, envelope: string): Record<string,string> {
  const parts = envelope.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1' || envelope.length > 24000) throw new Error('INVALID_CREDENTIAL_ENVELOPE');
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  if (iv.length !== 12 || tag.length !== 16) throw new Error('INVALID_CREDENTIAL_ENVELOPE');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  decipher.setAAD(associatedData(org, provider));
  decipher.setAuthTag(tag);
  const value: unknown = JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(v => typeof v !== 'string')) throw new Error('INVALID_CREDENTIAL_PAYLOAD');
  return value as Record<string,string>;
}
