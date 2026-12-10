import 'server-only';
import Link from 'next/link';

type Entry={id:string;provider:string;body:string;status:string;scheduled_at:string|null};
export function PublicationCalendar({org,month,entries}:{org:string;month:string;entries:Entry[]}) {
 const [year,m]=month.split('-').map(Number);
 const first=new Date(Date.UTC(year,m-1,1));
 const offset=(first.getUTCDay()+6)%7;
 const days=new Date(Date.UTC(year,m,0)).getUTCDate();
 const shift=(n:number)=>new Date(Date.UTC(year,m-1+n,1)).toISOString().slice(0,7);
 const href=(value:string)=>'/workspace?org='+encodeURIComponent(org)+'&month='+value+'#publications';
 const labels:Record<string,string>={scheduled:'Programada',sending:'En ejecución',published:'Publicada',failed:'Fallida',uncertain:'Incierta',cancelled:'Cancelada'};
 return <div className="space-y-3">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <Link className="rounded border px-3 py-2" href={href(shift(-1))}>Anterior</Link>
 <h3 className="font-bold capitalize">{first.toLocaleDateString('es-MX',{month:'long',year:'numeric',timeZone:'UTC'})}</h3>
 <Link className="rounded border px-3 py-2" href={href(shift(1))}>Siguiente</Link>
 </div>
 <p className="text-xs">Calendario editorial en UTC. Selecciona una publicación para consultar su contenido.</p>
 <div className="overflow-x-auto"><div className="grid min-w-[630px] grid-cols-7 gap-1">
 {['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=><div key={d} className="p-2 text-center text-xs font-bold">{d}</div>)}
 {Array.from({length:offset},(_,i)=><div key={'blank-'+i}/>)}
 {Array.from({length:days},(_,i)=>{
 const date=month+'-'+String(i+1).padStart(2,'0');
 const items=entries.filter(e=>e.scheduled_at&&new Date(e.scheduled_at).toISOString().slice(0,10)===date);
 return <div key={date} className="min-h-24 space-y-1 rounded border p-2"><strong className="text-sm">{i+1}</strong>
 {items.map(e=><details key={e.id} className="rounded border p-1 text-xs"><summary className="cursor-pointer break-words">{e.provider} · {labels[e.status]??e.status}</summary><p>{new Date(e.scheduled_at!).toISOString().slice(11,16)} UTC</p><p className="whitespace-pre-wrap break-words">{e.body}</p></details>)}
 </div>;
 })}
 </div></div>
 </div>;
}
