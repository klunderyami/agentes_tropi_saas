'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'signup' | 'recovery'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [setupRequired, setSetupRequired] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSetupRequired(params.get('setup') === 'supabase');
    if (params.get('mode') === 'signup') setMode('signup');
    if (params.get('reset') === 'success') setMessage('Contraseña actualizada. Inicia sesión con la nueva contraseña.');
    if (params.get('error') === 'confirmation_failed') setMessage('El enlace de confirmación no es válido o ya venció. Solicita uno nuevo.');
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    const supabase = getSupabaseClient();
    if (!supabase) {
      setMessage('Configura NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY para habilitar el acceso.');
      setBusy(false);
      return;
    }
    try {
      if (mode === 'recovery') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin + '/auth/callback?type=recovery' });
        if (error) throw error;
        setMessage('Si existe una cuenta, recibirás instrucciones para recuperar tu contraseña.');
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: { emailRedirectTo: window.location.origin + '/auth/callback' },
        });
        if (error) throw error;
        if (data.session) {
          window.location.assign('/workspace');
          return;
        }
        setMessage(data.session
          ? 'Cuenta creada. Puedes crear tu empresa al entrar.'
          : 'Registro recibido. Confirma tu correo para activar tu espacio de trabajo.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        if (error) throw error;
        const requested = new URLSearchParams(window.location.search).get('next') || '/workspace';
        window.location.assign(requested === '/workspace' ? requested : '/workspace');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No fue posible completar el acceso.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="tropi-login">
      <section className="tropi-hero"><p className="tropi-kicker">Tropi Intelligence · AI Suite</p><h2 className="mt-6 text-4xl font-bold leading-tight md:text-5xl">Tu negocio.<br/>Una nueva inteligencia.</h2><p className="mt-5 max-w-md text-lg">Un espacio para conectar estrategia, creatividad y automatización empresarial.</p><div className="mt-10 grid grid-cols-2 gap-4"><div className="rounded-2xl border border-white/20 p-4"><strong className="text-3xl">35</strong><p className="text-sm">Agentes especializados</p></div><div className="rounded-2xl border border-white/20 p-4"><strong className="text-3xl">IA</strong><p className="text-sm">Asistencia empresarial</p></div></div></section>
      <section className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-8 shadow-xl">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-green text-2xl font-black text-brand-cream">A</div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-green">Agentes Tropi SaaS</p>
          <h1 className="mt-2 text-2xl font-bold text-brand-tierra">{mode === 'recovery' ? 'Recuperar contraseña' : mode === 'login' ? 'Bienvenido de nuevo' : 'Crea tu espacio de trabajo'}</h1>
          <p className="mt-2 text-sm text-stone-600">Inteligencia y automatización para tu negocio.</p>
        </div>
        {setupRequired && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">La autenticación requiere configurar primero el proyecto Supabase del SaaS.</p>}
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm font-medium text-stone-700">Correo electrónico
            <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-green" />
          </label>
          {mode !== 'recovery' && <label className="block text-sm font-medium text-stone-700">Contraseña
            <input type="password" required minLength={mode === 'signup' ? 12 : 8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-green" />
          </label>}
          {mode === 'signup' && <p className="text-xs text-stone-600">La contraseña debe tener al menos 12 caracteres. Verifica tu correo antes de acceder.</p>}
          <button disabled={busy || !isSupabaseConfigured} className="w-full rounded-lg bg-brand-green px-4 py-3 font-semibold text-white hover:bg-brand-greenDarker disabled:opacity-50">
            {busy ? 'Procesando…' : mode === 'recovery' ? 'Enviar instrucciones' : mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
          </button>
        </form>
        {message && <p role="status" className="mt-4 rounded-lg bg-stone-100 p-3 text-sm text-stone-700">{message}</p>}
        {mode === 'login' && <button type="button" onClick={() => { setMode('recovery'); setMessage(''); }} className="mt-4 text-sm font-semibold text-brand-green">¿Olvidaste tu contraseña?</button>}
        <p className="mt-6 text-center text-sm text-stone-600">
          {mode === 'login' ? '¿No tienes cuenta?' : '¿Ya tienes cuenta?'}{' '}
          <button type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setMessage(''); }} className="font-semibold text-brand-green underline underline-offset-4">
            {mode === 'login' ? 'Regístrate' : 'Inicia sesión'}
          </button>
        </p>
      </section>
    </main>
  );
}
