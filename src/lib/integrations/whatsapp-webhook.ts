import 'server-only';

type IncomingMessage = {
  phoneNumberId: string;
  messageId: string;
  senderWaId: string;
  messageType: string;
  textBody: string | null;
  timestamp: number;
};

function object(value: unknown): Record<string,unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string,unknown> : null;
}

/** Parse only supported inbound metadata; never persist raw webhook payloads. */
export function parseWhatsAppWebhook(payload: unknown): IncomingMessage[] {
  const root=object(payload);
  if(root?.object!=='whatsapp_business_account'||!Array.isArray(root.entry)||root.entry.length>50) throw new Error('INVALID_WHATSAPP_WEBHOOK');
  const result: IncomingMessage[]=[];
  for(const rawEntry of root.entry){
    const entry=object(rawEntry);
    if(!entry||!Array.isArray(entry.changes)||entry.changes.length>50) throw new Error('INVALID_WHATSAPP_ENTRY');
    for(const rawChange of entry.changes){
      const change=object(rawChange);
      if(!change) throw new Error('INVALID_WHATSAPP_CHANGE');
      if(change.field!=='messages') continue;
      const value=object(change.value);
      if(!value) throw new Error('INVALID_WHATSAPP_VALUE');
      if(value.messages===undefined) continue; // Delivery status only: no inbound message.
      if(!Array.isArray(value.messages)) throw new Error('INVALID_WHATSAPP_MESSAGES');
      if(result.length+value.messages.length>40) throw new Error('WHATSAPP_BATCH_TOO_LARGE');
      const metadata=object(value.metadata);
      const phoneNumberId=metadata?.phone_number_id;
      if(typeof phoneNumberId!=='string'||!/^\d{5,30}$/.test(phoneNumberId)) throw new Error('INVALID_WHATSAPP_PHONE');
      for(const rawMessage of value.messages){
        const message=object(rawMessage);
        if (!message) throw new Error('INVALID_WHATSAPP_MESSAGE');
        const timestamp=message?.timestamp;
        const type=message?.type;
        const id=message?.id;
        const from=message?.from;
        const seconds=typeof timestamp==='string'&&/^\d{10}$/.test(timestamp) ? Number(timestamp) : NaN;
        if(typeof id!=='string'||id.length<1||id.length>255||
          typeof from!=='string'||!/^\d{4,30}$/.test(from)||
          typeof type!=='string'||! /^[a-z_]{1,40}$/.test(type)||
          !Number.isSafeInteger(seconds)||seconds<946684800||seconds>4102444800) throw new Error('INVALID_WHATSAPP_MESSAGE');
        const body=type==='text'?object(message.text)?.body:null;
        if(type==='text'&&(typeof body!=='string'||body.length>4096)) throw new Error('INVALID_WHATSAPP_TEXT');
        result.push({phoneNumberId,messageId:id,senderWaId:from,messageType:type,textBody:typeof body==='string'?body:null,timestamp:seconds});
      }
    }
  }
  return result;
}
