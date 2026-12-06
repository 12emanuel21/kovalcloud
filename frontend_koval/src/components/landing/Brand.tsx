/** Logo de KobePOS (mismo estilo del panel: cuadro esmeralda con la K y "Kobe" + "POS") */
export function KobeLogo({ tone = 'light', size = 'md' }: { tone?: 'light' | 'dark'; size?: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'h-10 w-10 text-lg' : 'h-9 w-9 text-base';
  const text = size === 'lg' ? 'text-2xl' : 'text-xl';
  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        aria-hidden
        className={`flex ${box} items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 font-black text-white shadow-lg shadow-emerald-600/25`}
      >
        K
      </span>
      <span className={`${text} font-black tracking-tight ${tone === 'light' ? 'text-slate-900' : 'text-white'}`}>
        Kobe<span className={tone === 'light' ? 'text-emerald-600' : 'text-emerald-400'}>POS</span>
      </span>
    </span>
  );
}
