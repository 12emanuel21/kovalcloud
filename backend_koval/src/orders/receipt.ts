import { RESTAURANT_TIMEZONE } from '../restaurants/business-hours';
import { formatDailyNumber } from './daily-number';

/**
 * Comanda / ticket y comprobante interno de un pedido (impresora térmica de 58/80 mm y PDF). Es un
 * documento soporte interno para la operación y el archivo contable: NO es una factura electrónica.
 */
export const RECEIPT_FOOTER = 'Documento soporte interno — No equivale a factura electrónica';

export interface ReceiptOrder {
  id: string;
  createdAt: Date;
  orderType?: string | null;
  channel?: string | null;
  status: string;
  customerName: string;
  customerPhone?: string | null;
  tableNumber?: string | null;
  deliveryAddress?: string | null;
  neighborhood?: string | null;
  notes?: string | null;
  subtotal?: number | null;
  deliveryFee?: number | null;
  deliveryFeePending?: boolean | null;
  total: number;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  items: Array<{ quantity: number; unitPrice: number; subtotal: number; menuItem?: { name: string } | null }>;
  restaurant: { name: string; phone?: string | null; address?: string | null };
  branch?: { name: string; address?: string | null } | null;
}

export interface Receipt {
  restaurantName: string;
  restaurantPhone: string | null;
  /** Sede (multisede) o, si no hay, la dirección del local */
  branchName: string | null;
  address: string | null;
  number: string;
  createdAt: string;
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
  /** null en la comanda de cocina (sin importes) */
  subtotal: number | null;
  deliveryFeeLabel: string | null;
  total: number | null;
  paymentLabel: string;
  footer: string;
}

const TYPE_LABELS: Record<string, string> = { DELIVERY: 'Domicilio', TAKEAWAY: 'Para recoger', DINE_IN: 'Mesa' };
const CHANNEL_LABELS: Record<string, string> = { WHATSAPP: 'WhatsApp', WEB_MENU: 'Carta web' };
const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  CONFIRMED: 'Confirmado',
  PREPARING: 'En cocina',
  DELIVERED: 'Listo / entregado',
  CANCELLED: 'Cancelado',
};
const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFERENCIA: 'Transferencia',
  WOMPI: 'Pago en línea (Wompi)',
  NEQUI: 'Nequi',
  DAVIPLATA: 'Daviplata',
  CARD: 'Tarjeta',
  PSE: 'PSE',
};

export const receiptMoney = (value: number) => `$${Math.round(value).toLocaleString('es-CO')}`;

/** Fecha y hora del pedido en la hora del local: "29/11/2026, 7:42 p. m." */
export function receiptDate(date: Date, timeZone = RESTAURANT_TIMEZONE): string {
  return date.toLocaleString('es-CO', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/**
 * Datos del ticket. withAmounts = false (cocina): sin precios ni totales, igual que el KDS.
 */
export function buildReceipt(order: ReceiptOrder, dailyNumber: number, withAmounts = true): Receipt {
  const isDelivery = order.orderType === 'DELIVERY';
  const deliveryFeeLabel = !isDelivery
    ? null
    : order.deliveryFeePending
      ? 'Por definir'
      : !withAmounts
        ? null
        : (order.deliveryFee ?? 0) === 0
          ? 'Gratis'
          : receiptMoney(order.deliveryFee ?? 0);
  const paid = order.paymentStatus === 'PAID';
  const method = PAYMENT_LABELS[order.paymentMethod ?? ''] ?? order.paymentMethod ?? 'Por definir';
  return {
    restaurantName: order.restaurant.name,
    restaurantPhone: order.restaurant.phone?.trim() || null,
    branchName: order.branch?.name ?? null,
    address: order.branch?.address?.trim() || order.restaurant.address?.trim() || null,
    number: formatDailyNumber(dailyNumber),
    createdAt: order.createdAt.toISOString(),
    dateLabel: receiptDate(order.createdAt),
    orderTypeLabel: TYPE_LABELS[order.orderType ?? ''] ?? 'Pedido',
    channelLabel: CHANNEL_LABELS[order.channel ?? ''] ?? null,
    statusLabel: STATUS_LABELS[order.status] ?? order.status,
    customerName: order.customerName,
    customerPhone: order.customerPhone ?? null,
    tableNumber: order.tableNumber ?? null,
    deliveryAddress: isDelivery ? [order.deliveryAddress, order.neighborhood].filter(Boolean).join(', ') || null : null,
    items: order.items.map((item) => ({
      quantity: item.quantity,
      name: item.menuItem?.name ?? 'Producto',
      unitPrice: withAmounts ? item.unitPrice : null,
      subtotal: withAmounts ? item.subtotal : null,
    })),
    notes: order.notes?.trim() || null,
    subtotal: withAmounts ? (order.subtotal ?? order.items.reduce((sum, item) => sum + item.subtotal, 0)) : null,
    deliveryFeeLabel,
    total: withAmounts ? order.total : null,
    paymentLabel: `${method}${paid ? ' · Pagado' : ''}`,
    footer: RECEIPT_FOOTER,
  };
}

/** Nombre del archivo PDF: comprobante-<restaurante>-<turno>-<fecha>.pdf */
export function receiptFilename(receipt: Receipt): string {
  const slug = receipt.restaurantName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  // Día del pedido en la hora del local (en-CA = AAAA-MM-DD)
  const day = new Date(receipt.createdAt).toLocaleDateString('en-CA', { timeZone: RESTAURANT_TIMEZONE });
  return `comprobante-${slug || 'pedido'}-${receipt.number.replace('#', '')}-${day}.pdf`;
}
