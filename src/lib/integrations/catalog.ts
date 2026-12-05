export const integrationCatalog = [
  { key: 'whatsapp', name: 'WhatsApp Business', fields: ['phone_number_id','business_account_id'], secretFields: ['access_token'] },
  { key: 'facebook', name: 'Facebook', fields: ['page_id'], secretFields: ['access_token'] },
  { key: 'instagram', name: 'Instagram', fields: ['account_id'], secretFields: ['access_token'] },
  { key: 'google', name: 'Google', fields: ['account_email'], secretFields: ['refresh_token'] },
  { key: 'n8n', name: 'n8n', fields: ['instance_url'], secretFields: ['api_key'] },
  { key: 'make', name: 'Make', fields: ['organization_id'], secretFields: ['api_token'] },
  { key: 'webhook', name: 'Webhooks', fields: ['endpoint_url'], secretFields: ['signing_secret'] },
] as const;
export type IntegrationKey = typeof integrationCatalog[number]['key'];
export function findIntegration(key: string) {
  return integrationCatalog.find(item => item.key === key);
}
