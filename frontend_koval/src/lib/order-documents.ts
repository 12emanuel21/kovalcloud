/**
 * Comanda / ticket (impresora térmica de 58 u 80 mm) y comprobante PDF de un pedido. Son documentos
 * soporte internos: nunca se presentan como factura electrónica.
 */
export type TicketWidth = 58 | 80;

export const TICKET_FOOTER = 'Documento soporte interno — No equivale a factura electrónica';

/** Abre la comanda en una pestaña aparte, lista para imprimir (print=1 abre el diálogo de impresión) */
export function openOrderTicket(orderId: string, width: TicketWidth = 80) {
  window.open(`/ticket/${encodeURIComponent(orderId)}?w=${width}&print=1`, '_blank', 'noopener');
}

/** Descarga el comprobante PDF (GET /orders/:id/receipt/pdf) con el nombre que propone el backend */
export async function downloadOrderPdf(orderId: string, token: string | null): Promise<void> {
  const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('koval_token') : null);
  const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/receipt/pdf`, {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${currentToken}` },
  });
  if (!res.ok) throw new Error(res.status === 403 ? 'Tu cuenta no puede descargar comprobantes.' : 'No se pudo generar el comprobante PDF.');
  const filename = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `comprobante-${orderId}.pdf`;
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
