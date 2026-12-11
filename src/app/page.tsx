import Link from 'next/link';
import { Sparkles, Bot, Megaphone, Search, Workflow, MessageSquare, ShieldCheck, ArrowRight, ChartNoAxesCombined } from 'lucide-react';

const areas = [
  { icon: MessageSquare, title: 'Ventas y atención', desc: 'Prepara conversaciones, propuestas y seguimiento comercial.' },
  { icon: Megaphone, title: 'Publicidad', desc: 'Diseña campañas y analiza indicadores de rendimiento.' },
  { icon: Sparkles, title: 'Contenido y redes', desc: 'Crea ideas, calendarios y mensajes alineados con tu marca.' },
  { icon: Search, title: 'Posicionamiento', desc: 'Planifica contenidos y mejora tu estrategia SEO.' },
  { icon: Workflow, title: 'Automatización', desc: 'Diseña flujos de trabajo e integra herramientas empresariales.' },
  { icon: ChartNoAxesCombined, title: 'Estrategia', desc: 'Organiza objetivos y decisiones con asistencia especializada.' },
];

export default function HomePage() {
  return <main className="mx-auto max-w-7xl space-y-12 px-5 py-6 md:px-10">
    <nav className="flex flex-wrap items-center justify-between gap-4" aria-label="Principal">
      <Link href="/" className="flex items-center gap-3 font-bold"><span className="rounded-xl bg-brand-green p-3 text-white"><Sparkles size={22}/></span><span>Tropi Intelligence<span className="block text-xs font-medium text-stone-600">AI SUITE</span></span></Link>
      <Link href="/login" className="btn-ghost">Iniciar sesión <ArrowRight size={16}/></Link>
    </nav>
    <section className="tropi-hero grid items-center gap-10 lg:grid-cols-2">
      <div className="space-y-6">
        <p className="tropi-kicker">Inteligencia empresarial · Prueba gratuita de 5 días</p>
        <h1 className="text-5xl font-bold leading-tight md:text-6xl">El potencial de tu negocio, multiplicado.</h1>
        <p className="max-w-xl text-lg">Un equipo de agentes especializados para conectar creatividad, estrategia y operaciones en un mismo espacio.</p>
        <Link href="/login?mode=signup" className="inline-flex items-center gap-3 rounded-xl bg-white px-6 py-4 font-bold !text-brand-green">Comenzar mi prueba gratuita <ArrowRight size={18}/></Link>
      </div>
      <div className="rounded-3xl border border-white/20 bg-white/10 p-6">
        <div className="flex items-center gap-3"><Bot size={32}/><span className="font-semibold">Tu ecosistema de IA</span></div>
        <div className="mt-6 grid grid-cols-2 gap-3">
          {[['35','Agentes en catálogo'],['10','Incluidos'],['25','En catálogo premium'],['1','Espacio empresarial']].map(([n,label])=><div key={label} className="rounded-2xl border border-white/20 p-4"><strong className="text-4xl">{n}</strong><p className="mt-2 text-sm">{label}</p></div>)}
        </div>
        <p className="mt-5 flex items-center gap-2 text-sm"><ShieldCheck size={18}/> Acceso por organización y permisos</p>
      </div>
    </section>
    <section className="space-y-6">
      <div><p className="tropi-kicker text-brand-green">Especialidades</p><h2 className="mt-2 text-3xl font-bold md:text-4xl">Inteligencia para cada área de tu empresa.</h2></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{areas.map(({icon:Icon,title,desc})=><article key={title} className="card space-y-4 p-6"><span className="inline-flex rounded-2xl bg-emerald-50 p-4 text-emerald-800"><Icon size={26}/></span><h3 className="text-xl font-bold">{title}</h3><p className="text-sm leading-relaxed text-stone-600">{desc}</p></article>)}</div>
    </section>
    <section id="planes" className="card grid gap-8 p-8 lg:grid-cols-2 lg:items-center">
      <div className="space-y-4"><p className="tropi-kicker text-brand-green">Plan Emprendedor</p><h2 className="text-4xl font-bold">Tu equipo de IA desde $299 MXN al mes.</h2><p className="text-stone-600">Precio mensual con impuestos incluidos. Empieza con cinco días sin tarjeta y decide después si deseas contratar.</p><Link href="/login?mode=signup" className="btn-primary">Crear mi cuenta gratuita <ArrowRight size={18}/></Link></div>
      <div className="space-y-3 rounded-2xl border p-6">{["10 agentes especializados","25 ejecuciones durante la prueba gratuita","300 ejecuciones mensuales con suscripción","Historial y configuración de tu negocio","Contratación y gestión de suscripción desde tu panel"].map(feature=><p key={feature} className="flex items-center gap-3 text-sm"><ShieldCheck size={20} className="shrink-0 text-brand-green"/>{feature}</p>)}<p className="border-t pt-4 text-sm text-stone-600">Al terminar la prueba o agotar sus ejecuciones, el acceso a los agentes requiere una suscripción. No se realiza ningún cobro automático por registrarte.</p></div>
    </section>
    <footer className="flex flex-wrap justify-between gap-4 border-t py-6 text-sm text-stone-600"><span>Tropi Intelligence · Agentes Tropi SaaS</span><Link href="/login">Acceder a la plataforma</Link></footer>
  </main>;
}
