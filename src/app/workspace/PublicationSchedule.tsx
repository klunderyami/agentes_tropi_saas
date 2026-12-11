'use client';
import {useState} from 'react';
export function PublicationSchedule(){
 const [local,setLocal]=useState('');
 const date=local?new Date(local):null;
 const iso=date&&Number.isFinite(date.getTime())?date.toISOString():'';
 return <div className="space-y-2"><label className="block text-sm">Fecha y hora de publicación (opcional)<input type="datetime-local" value={local} onChange={e=>setLocal(e.target.value)} className="block w-full rounded border p-2"/></label><input type="hidden" name="schedule" value={iso}/><p className="text-xs">Se utiliza la zona horaria de tu dispositivo. Si no eliges fecha, el contenido quedará aprobado sin programar.</p></div>;
}
