/** Formatos compartidos del panel SuperAdmin (pesos colombianos, dólares, fechas, tokens) */

/** Pesos con sufijo explícito: "$1.376 COP" (los dólares llevan "US$") */
export const cop = (value: number) => `$${Math.round(value).toLocaleString('es-CO')} COP`;

export const usd = (value: number) =>
  `US$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: value < 1 ? 4 : 2 })}`;

/** Montos de pocos pesos (costo por pedido): con decimales, "$2,8" en vez de "$3" */
export const copSmall = (value: number) =>
  value < 100 ? `$${value.toLocaleString('es-CO', { maximumFractionDigits: 2 })} COP` : cop(value);

export const tokens = (value: number) =>
  value >= 1_000_000 ? `${(value / 1_000_000).toFixed(2)} M` : value >= 1000 ? `${(value / 1000).toFixed(1)} k` : String(value);

/** "hace 5 min", "hace 2 h"... a partir de minutos transcurridos */
export const ago = (minutes: number | null | undefined) =>
  minutes === null || minutes === undefined
    ? ''
    : minutes < 1
      ? 'hace instantes'
      : minutes < 60
        ? `hace ${minutes} min`
        : minutes < 1440
          ? `hace ${Math.round(minutes / 60)} h`
          : `hace ${Math.round(minutes / 1440)} d`;

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
/** Fecha corta sin punto tras el mes: "10 dic 2026" */
export const formatDateShort = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const formatDay = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
