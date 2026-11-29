'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { downloadOrderPdf, type TicketWidth } from '@/lib/order-documents';

/** GET /orders/:id/receipt (la cocina lo recibe sin importes) */
interface Receipt {
  restaurantName: string;
  restaurantPhone: string | null;
  branchName: string | null;
  address: string | null;
  number: string;
  dateLabel: string;
  orderTypeLabel: string;
  channelLabel: string | null;
  statusLabel: string;
  customerName: string;
  customerPhone: string | null;
  tableNumber: string | null;
  deliveryAddress: string | null;
  items: Array<{ quantity: number; name: string; unitPrice: number | null; subtotal: number | null }>;
  notes: string | null;
  subtotal: number | null;
  deliveryFeeLabel: string | null;
  total: number | null;
  paymentLabel: string;
  footer: string;
}

const money = (value: number) => `$${value.toLocaleString('es-CO')}`;
const branchLabel = (name: string) => (/^sede\b/i.test(name.trim()) ? name.trim() : `Sede ${name.trim()}`);

/** Comanda / ticket para impresora térmica: pestaña propia, sin el panel, con @media print */
export default function TicketPage() {
  return (
    <Suspense fallback={null}>
      <TicketScreen />
    </Suspense>
  );
}

function TicketScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const searchParams = useSearchParams();
  const autoPrint = searchParams.get('print') === '1';
  const { token, isLoading } = useAuth();
  const [width, setWidth] = useState<TicketWidth>(searchParams.get('w') === '58' ? 58 : 80);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (isLoading) return;
    const currentToken = token || localStorage.getItem('koval_token');
    if (!currentToken) return;
    let cancelled = false;
    fetch(`/api/orders/${encodeURIComponent(orderId)}/receipt`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${currentToken}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error(res.status === 404 ? 'Pedido no encontrado.' : 'No se pudo cargar la comanda.');
        return res.json() as Promise<Receipt>;
      })
      .then((data) => {
        if (!cancelled) setReceipt(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'No se pudo cargar la comanda.');
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, token, isLoading]);

  // Abierta desde "Imprimir Comanda / Ticket": el diálogo de impresión sale apenas carga
  useEffect(() => {
    if (!receipt || !autoPrint) return;
    const timer = setTimeout(() => window.print(), 300);
    return () => clearTimeout(timer);
  }, [receipt, autoPrint]);

  const signedOut = !isLoading && !token && typeof window !== 'undefined' && !localStorage.getItem('koval_token');
  const paperWidth = width === 58 ? '48mm' : '72mm';

  return (
    <main className="min-h-screen bg-neutral-200 py-6 text-black print:bg-white print:py-0">
      <style>{`
        @page { size: ${width}mm auto; margin: 0; }
        @media print {
          html, body { background: #fff !important; }
          .ticket-toolbar { display: none !important; }
          .ticket-paper { box-shadow: none !important; margin: 0 !important; }
        }
      `}</style>

      <div className="ticket-toolbar mx-auto mb-4 flex max-w-sm flex-wrap items-center justify-center gap-2 px-4">
        <div role="group" aria-label="Ancho de la tirilla" className="flex overflow-hidden rounded-lg border border-neutral-400 bg-white">
          {([58, 80] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setWidth(value)}
              aria-pressed={width === value}
              className={`min-h-11 px-4 text-sm font-semibold ${width === value ? 'bg-neutral-900 text-white' : 'text-neutral-700'}`}
            >
              {value} mm
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!receipt}
          className="min-h-11 rounded-lg bg-neutral-900 px-4 text-sm font-bold text-white disabled:opacity-50"
        >
          🖨️ Imprimir Comanda / Ticket
        </button>
        {receipt?.total !== null && receipt && (
          <button
            type="button"
            disabled={downloading}
            onClick={async () => {
              setDownloading(true);
              try {
                await downloadOrderPdf(orderId, token);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'No se pudo generar el comprobante PDF.');
              } finally {
                setDownloading(false);
              }
            }}
            className="min-h-11 rounded-lg border border-neutral-500 bg-white px-4 text-sm font-semibold text-neutral-800 disabled:opacity-50"
          >
            {downloading ? 'Generando...' : '📄 Descargar Comprobante PDF'}
          </button>
        )}
      </div>

      {error && <p className="ticket-toolbar mx-auto mb-4 max-w-sm px-4 text-center text-sm font-semibold text-red-700">{error}</p>}
      {signedOut && <p className="mx-auto max-w-sm px-4 text-center text-sm">Inicia sesión en el panel para imprimir la comanda.</p>}

      {receipt && (
        <article
          className="ticket-paper mx-auto bg-white px-[3mm] py-[4mm] font-mono text-[11px] leading-snug shadow-lg"
          style={{ width: paperWidth }}
          aria-label={`Comanda del pedido ${receipt.number}`}
        >
          <header className="text-center">
            <p className="text-[14px] font-bold uppercase">{receipt.restaurantName}</p>
            {receipt.branchName && <p className="font-semibold">{branchLabel(receipt.branchName)}</p>}
            {receipt.address && <p>{receipt.address}</p>}
            {receipt.restaurantPhone && <p>Tel. {receipt.restaurantPhone}</p>}
          </header>
          <Rule />
          <section className="text-center">
            <p className="text-[18px] font-black">PEDIDO {receipt.number}</p>
            <p>{receipt.dateLabel}</p>
            <p className="font-bold uppercase">{[receipt.orderTypeLabel, receipt.channelLabel].filter(Boolean).join(' · ')}</p>
          </section>
          <Rule />
          <section>
            <p>
              <b>Cliente:</b> {receipt.customerName}
            </p>
            {receipt.customerPhone && <p>Tel: {receipt.customerPhone}</p>}
            {receipt.tableNumber && <p className="text-[14px] font-black">MESA {receipt.tableNumber}</p>}
            {receipt.deliveryAddress && (
              <p>
                <b>Dirección:</b> {receipt.deliveryAddress}
              </p>
            )}
          </section>
          <Rule />
          <ul className="space-y-0.5">
            {receipt.items.map((item, index) => (
              <li key={index} className="flex justify-between gap-2">
                <span className={item.subtotal === null ? 'text-[13px] font-bold' : ''}>
                  {item.quantity}x {item.name}
                </span>
                {item.subtotal !== null && <span className="shrink-0">{money(item.subtotal)}</span>}
              </li>
            ))}
          </ul>
          {receipt.notes && (
            <>
              <Rule />
              <p className="font-bold">NOTAS:</p>
              <p className="whitespace-pre-wrap text-[12px] font-semibold">{receipt.notes}</p>
            </>
          )}
          <Rule />
          {receipt.subtotal !== null && <Row label="Subtotal" value={money(receipt.subtotal)} />}
          {receipt.deliveryFeeLabel && <Row label="Domicilio" value={receipt.deliveryFeeLabel} />}
          {receipt.total !== null && <Row label="TOTAL" value={money(receipt.total)} bold />}
          <p>Pago: {receipt.paymentLabel}</p>
          <Rule />
          <footer className="text-center text-[10px]">{receipt.footer}</footer>
        </article>
      )}
    </main>
  );
}

function Rule() {
  return <div className="my-1.5 border-t border-dashed border-black" aria-hidden />;
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <p className={`flex justify-between ${bold ? 'text-[13px] font-black' : ''}`}>
      <span>{label}</span>
      <span>{value}</span>
    </p>
  );
}
