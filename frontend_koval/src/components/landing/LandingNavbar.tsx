'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LayoutDashboard, LogIn, Menu, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { homePathForRole } from '@/lib/roles';
import { KobeLogo } from './Brand';
import { requestDemo, scrollToSection } from './scroll';

const LINKS = [
  { id: 'como-funciona', label: 'Cómo funciona' },
  { id: 'funciones', label: 'Funciones' },
  { id: 'nosotros', label: 'Nosotros' },
  { id: 'planes', label: 'Planes' },
];

/** Barra fija: enlaces a secciones, "Iniciar sesión" (o "Ir a mi panel" con sesión) y "Solicitar demo" */
export function LandingNavbar() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const hasSession = !isLoading && isAuthenticated && Boolean(user);
  const panelHref = homePathForRole(user?.role);

  useEffect(() => {
    // Fondo sólido al bajar
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    // Estado inicial en el siguiente frame (página recargada a mitad de scroll), sin setState síncrono
    const frame = requestAnimationFrame(onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const go = (id: string) => {
    setOpen(false);
    scrollToSection(id);
  };
  const demo = () => {
    setOpen(false);
    requestDemo();
  };

  const sessionLink = hasSession ? (
    <Link
      href={panelHref}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-50 px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100"
    >
      <LayoutDashboard className="h-4 w-4" aria-hidden /> Ir a mi panel
    </Link>
  ) : (
    <Link
      href="/login"
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:text-slate-900"
    >
      <LogIn className="h-4 w-4" aria-hidden /> Iniciar sesión
    </Link>
  );

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,box-shadow,border-color] duration-200 ${
        scrolled || open ? 'border-b border-slate-200/80 bg-white/90 shadow-sm backdrop-blur-md' : 'border-b border-transparent bg-white/0'
      }`}
    >
      <nav aria-label="Principal" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <a href="#inicio" onClick={(e) => (e.preventDefault(), go('inicio'))} aria-label="KobePOS, ir al inicio" className="rounded-lg">
          <KobeLogo />
        </a>

        <ul className="hidden items-center gap-1 lg:flex">
          {LINKS.map((link) => (
            <li key={link.id}>
              <a
                href={`#${link.id}`}
                onClick={(e) => (e.preventDefault(), go(link.id))}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                {link.label}
              </a>
            </li>
          ))}
          <li>
            <a
              href="#demo"
              onClick={(e) => (e.preventDefault(), demo())}
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              Solicitar demo
            </a>
          </li>
        </ul>

        <div className="hidden items-center gap-2 lg:flex">
          {sessionLink}
          <button
            type="button"
            onClick={demo}
            className="inline-flex min-h-11 items-center rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-md shadow-emerald-600/25 transition hover:bg-emerald-700"
          >
            Demo gratis
          </button>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="landing-mobile-menu"
          aria-label={open ? 'Cerrar menú' : 'Abrir menú'}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 lg:hidden"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </nav>

      {open && (
        <div id="landing-mobile-menu" className="border-t border-slate-200 bg-white px-4 pb-5 pt-2 shadow-lg lg:hidden">
          <ul className="flex flex-col">
            {LINKS.map((link) => (
              <li key={link.id}>
                <a
                  href={`#${link.id}`}
                  onClick={(e) => (e.preventDefault(), go(link.id))}
                  className="flex min-h-12 items-center rounded-lg px-2 text-base font-medium text-slate-700 active:bg-slate-100"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid gap-2">
            <button type="button" onClick={demo} className="min-h-12 rounded-xl bg-emerald-600 text-base font-bold text-white shadow-md shadow-emerald-600/25">
              Solicitar demostración gratis
            </button>
            {sessionLink}
          </div>
        </div>
      )}
    </header>
  );
}
