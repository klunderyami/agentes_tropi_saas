import 'server-only';

type Notice = 'trial_expiring' | 'trial_ended' | 'payment_failed' | 'renewed';
const messages: Record<Notice, {subject:string; text:string}> = {
 trial_expiring:{subject:'Tu prueba gratuita está por terminar',text:'Tu prueba de Tropi Intelligence está por terminar. Consulta tus ejecuciones restantes y el plan Emprendedor en tu panel.'},
 trial_ended:{subject:'Tu prueba gratuita ha terminado',text:'Tu historial permanece guardado. Entra a tu panel para consultar las opciones de suscripción.'},
 payment_failed:{subject:'Revisa tu suscripción',text:'No se pudo confirmar tu pago. Consulta el estado de tu suscripción y tu método de pago desde el panel.'},
 renewed:{subject:'Renovación de tu suscripción',text:'Tu renovación ha sido confirmada. Consulta tu periodo y ejecuciones disponibles desde el panel.'},
};

export async function sendBillingNotice(to:string, notice:Notice, deliveryId:string) {
 if(process.env.BILLING_EMAIL_ENABLED!=='true') throw new Error('EMAIL_DISABLED');
 const key=process.env.RESEND_API_KEY;
 const from=process.env.BILLING_EMAIL_FROM;
 if(!key||!from||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)||!/^[a-zA-Z0-9_-]{1,100}$/.test(deliveryId)) throw new Error('EMAIL_CONFIGURATION_INVALID');
 const message=messages[notice];
 const response=await fetch('https://api.resend.com/emails',{
  method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'billing-'+deliveryId},
  body:JSON.stringify({from,to:[to],subject:message.subject,text:message.text+'\n\nhttps://agentes-tropi-saas.vercel.app/workspace?section=plans'})
 });
 if(!response.ok) throw new Error('EMAIL_DELIVERY_FAILED');
 const result=await response.json() as {id?:string};
 if(typeof result.id!=='string'||!result.id) throw new Error('EMAIL_RESPONSE_INVALID');
 return result.id;
}
