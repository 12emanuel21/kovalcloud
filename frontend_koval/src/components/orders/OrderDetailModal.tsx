'use client';

import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { downloadOrderPdf, openOrderTicket } from '@/lib/order-documents';
import { X } from 'lucide-react';
import { orderNumberLabel } from '@/lib/order-number';
import { formatCustomerPhone } from '@/lib/customer-phone';

/** Lo mínimo para el detalle; el tablero y el dashboard pasan su propio tipo de pedido */
export interface OrderDetail {
  id: string;
  dailyNumber?: number;
  customerName: string;
  customerPhone?: string | null;
  orderType?: string | null;
  channel?: string | null;
  status: string;
  tableNumber?: string | null;
  deliveryAddress?: string | null;
  neighborhood?: string | null;
  notes?: string | null;
  /** null para la cocina (sin importes) */
  total: number | null;
  subtotal?: number | null;
  deliveryFee?: number | null;
  deliveryFeePending?: boolean | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  driverName?: string | null;
  branch?: { name: string } | null;
  createdAt: string;
  items?: Array<{
    id?: string;
    quantity: number;
    subtotal?: number | null;
    menuItem?: { name: string } | null;
  }>;
}

const money = (value: number) => `$${value.toLocaleString('es-CO')}`;

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  CONFIRMED: 'Confirmado',
  PREPARING: 'En cocina',
  DELIVERED: 'Listo / entregado',
  CANCELLED: 'Cancelado',
};
const TYPE_LABELS: Record<string, string> = { DELIVERY: '🛵 Domicilio', TAKEAWAY: '🛍️ Para recoger', DINE_IN: '🍽️ Mesa' };
const CHANNEL_LABELS: Record<string, string> = { WHATSAPP: 'WhatsApp', WEB_MENU: 'Carta web' };
const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFERENCIA: 'Transferencia',
  WOMPI: 'Pago en línea (Wompi)',
  NEQUI: 'Nequi',
  DAVIPLATA: 'Daviplata',
  CARD: 'Tarjeta',
  PSE: 'PSE',
};
const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PAID: 'Pagado',
  PENDING: 'Pendiente de pago',
  FAILED: 'Pago fallido',
  CANCELLED: 'Pago cancelado',
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-slate-400">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-slate-100 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/**
 * Detalle completo de un pedido (productos, notas, dirección, sede, domicilio, pago y estado). Se abre
 * al tocar una fila de "Últimos pedidos" o una tarjeta del tablero. Escape o clic fuera lo cierra.
 */
export default function OrderDetailModal({
  order,
  branchName,
  onClose,
}: {
  order: OrderDetail;
  /** Nombre de la sede si el pedido solo trae branchId (eventos en vivo) */
  branchName?: string | null;
  onClose: () => void;
}) {
  const { token } = useAuth();
  const [downloading, setDownloading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isDelivery = order.orderType === 'DELIVERY';
  const showMoney = order.total !== null;
  const branch = order.branch?.name ?? branchName ?? null;
  const address = [order.deliveryAddress, order.neighborhood].filter(Boolean).join(', ');

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="order-detail-title">
      <button type="button" aria-label="Cerrar detalle" onClick={onClose} className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-sm" />
      <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-800 bg-slate-900 shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <h2 id="order-detail-title" className="text-base font-bold text-white">
              Pedido {orderNumberLabel(order)}
            </h2>
            <p className="truncate text-xs text-slate-400">
              {order.customerName}
              {order.customerPhone ? ` · ${formatCustomerPhone(order.customerPhone)}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto px-5 py-4">
          <dl className="divide-y divide-slate-800/70">
            <Row label="Estado">{STATUS_LABELS[order.status] ?? order.status}</Row>
            {order.orderType && <Row label="Tipo">{TYPE_LABELS[order.orderType] ?? order.orderType}</Row>}
            {order.channel && <Row label="Canal">{CHANNEL_LABELS[order.channel] ?? order.channel}</Row>}
            <Row label="Hora">{new Date(order.createdAt).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}</Row>
            {branch && <Row label="Sede">{branch}</Row>}
            {order.tableNumber && <Row label="Mesa">{order.tableNumber}</Row>}
            {isDelivery && <Row label="Dirección">{address || '—'}</Row>}
            {order.driverName && <Row label="Repartidor">{order.driverName}</Row>}
          </dl>

          <section aria-label="Productos">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Productos</h3>
            <ul className="space-y-1.5">
              {(order.items ?? []).map((item, index) => (
                <li key={item.id ?? index} className="flex items-start justify-between gap-3 text-sm">
                  <span className="text-slate-200">
                    <span className="font-bold text-emerald-400">{item.quantity}x</span> {item.menuItem?.name ?? 'Producto'}
                  </span>
                  {showMoney && typeof item.subtotal === 'number' && <span className="shrink-0 font-mono text-slate-300">{money(item.subtotal)}</span>}
                </li>
              ))}
            </ul>
          </section>

          {order.notes && (
            <section aria-label="Notas">
              <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Notas</h3>
              <p className="whitespace-pre-wrap rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-sm text-amber-100">{order.notes}</p>
            </section>
          )}

          <dl className="divide-y divide-slate-800/70 border-t border-slate-800 pt-2">
            {showMoney && typeof order.subtotal === 'number' && <Row label="Productos">{money(order.subtotal)}</Row>}
            {isDelivery && (
              <Row label="Domicilio">
                {order.deliveryFeePending
                  ? 'Por definir'
                  : typeof order.deliveryFee === 'number'
                    ? order.deliveryFee === 0
                      ? 'Gratis'
                      : money(order.deliveryFee)
                    : 'Confirmado'}
              </Row>
            )}
            <Row label="Pago">
              {PAYMENT_LABELS[order.paymentMethod ?? ''] ?? order.paymentMethod ?? '—'}
              {order.paymentStatus ? ` · ${PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}` : ''}
            </Row>
            {showMoney && (
              <div className="flex items-center justify-between py-2">
                <dt className="text-sm font-bold text-white">Total</dt>
                <dd className="text-lg font-extrabold text-emerald-400">{money(order.total as number)}</dd>
              </div>
            )}
          </dl>
        </div>

        {/* Comanda térmica y comprobante interno (no son factura electrónica) */}
        <div className="space-y-2 border-t border-slate-800 px-5 py-3">
          {docError && <p className="text-xs text-rose-300">{docError}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => openOrderTicket(order.id)}
              className="flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-700 px-3 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
            >
              🖨️ Imprimir Comanda / Ticket
            </button>
            {showMoney && (
              <button
                type="button"
                disabled={downloading}
                onClick={async () => {
                  setDownloading(true);
                  setDocError(null);
                  try {
                    await downloadOrderPdf(order.id, token);
                  } catch (err) {
                    setDocError(err instanceof Error ? err.message : 'No se pudo generar el comprobante PDF.');
                  } finally {
                    setDownloading(false);
                  }
                }}
                className="flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-700 px-3 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:opacity-60"
              >
                {downloading ? 'Generando...' : '📄 Descargar Comprobante PDF'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
