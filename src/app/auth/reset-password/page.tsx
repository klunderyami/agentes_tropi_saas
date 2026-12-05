'use client';

import { useState, type FormEvent } from 'react';
import { getSupabaseClient } from '@/lib/supabase';

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (password.length < 12 || password !== confirm) {
      setMessage('Usa al menos 12 caracteres y confirma la misma contraseña.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const client = getSupabaseClient();
      if (!client) throw new Error('Configuración no disponible.');
      const { data, error } = await client.auth.getUser();
      if (error || !data.user) throw new Error('Enlace inválido o vencido. Solicita otro.');
      const result = await client.auth.updateUser({ password });
      if (result.error) throw result.error;
      await client.auth.signOut({ scope: 'global' });
      window.location.assign('/login?reset=success');
    } catch {
      setMessage('No fue posible actualizar la contraseña. Verifica tu sesión o solicita otro enlace.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-brand-cream p-6">
      <section className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl">
        <h1 className="text-2xl font-bold text-brand-green">Nueva contraseña</h1>
        <p className="my-4 text-sm text-stone-600">Utiliza al menos 12 caracteres.</p>
        <form onSubmit={submit} className="space-y-4">
          <label className="block">Contraseña nueva<input className="mt-1 w-full rounded-lg border p-3" type="password" autoComplete="new-password" minLength={12} required value={password} onChange={e => setPassword(e.target.value)} /></label>
          <label className="block">Confirmar contraseña<input className="mt-1 w-full rounded-lg border p-3" type="password" autoComplete="new-password" minLength={12} required value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
          <button disabled={busy} className="w-full rounded-lg bg-brand-green p-3 font-semibold text-white disabled:opacity-50">{busy ? 'Guardando…' : 'Actualizar contraseña'}</button>
        </form>
        {message && <p role="status" className="mt-4 text-sm">{message}</p>}
        <a href="/login" className="mt-5 block text-sm underline">Volver al acceso</a>
      </section>
    </main>
  );
}
