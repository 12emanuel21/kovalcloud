import Link from 'next/link';
import { KobeLogo } from './Brand';

export function LandingFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-slate-800 bg-slate-950 text-slate-400">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:px-8 md:grid-cols-[1.5fr_1fr_1fr]">
        <div>
          <KobeLogo tone="dark" />
          <p className="mt-4 max-w-sm text-sm leading-relaxed">
            Mesas con código QR, pedidos por WhatsApp 24/7, caja, cocina y repartidores en un solo lugar. Hecho en Colombia para restaurantes de Latinoamérica.
          </p>
        </div>
        <nav aria-label="Secciones">
          <p className="text-sm font-semibold text-white">Producto</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li><a className="hover:text-white" href="#como-funciona">Cómo funciona</a></li>
            <li><a className="hover:text-white" href="#funciones">Funciones</a></li>
            <li><a className="hover:text-white" href="#planes">Planes</a></li>
            <li><a className="hover:text-white" href="#demo">Solicitar demo</a></li>
          </ul>
        </nav>
        <nav aria-label="Empresa">
          <p className="text-sm font-semibold text-white">KobePOS</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li><a className="hover:text-white" href="#nosotros">Quiénes somos</a></li>
            <li><Link className="hover:text-white" href="/login">Iniciar sesión</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-slate-800/80">
        <p className="mx-auto max-w-6xl px-5 py-5 text-xs sm:px-8">© {year} KobePOS. Todos los derechos reservados.</p>
      </div>
    </footer>
  );
}
