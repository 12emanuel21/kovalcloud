import { DELIVERY_FEE_PENDING_NOTE } from './delivery-fee';
import { formatDailyNumber } from './daily-number';

/**
 * Confirmación inicial por WhatsApp. Con `paymentUrl` adjunta el link de pago (plan B si el cliente
 * cierra el checkout); sin él (Wompi apagado o link fallido) solo confirma la recepción del pedido.
 */
export function buildPaymentLinkMessage(
  restaurantName: string,
  dailyNumber: number,
  total: number,
  paymentUrl: string | null,
  /** Domicilio por definir: el total aún no lo incluye y el link llega cuando el local lo confirme */
  deliveryFeePending = false,
): string {
  if (deliveryFeePending) {
    return (
      `🧾 ¡Recibimos tu pedido ${formatDailyNumber(dailyNumber)} en ${restaurantName}! ` +
      `Productos: $${total.toLocaleString('es-CO')} COP.\n\n` +
      `${DELIVERY_FEE_PENDING_NOTE}. En instantes te lo confirmamos por este chat junto con el link de pago.`
    );
  }
  const received =
    `🧾 ¡Recibimos tu pedido ${formatDailyNumber(dailyNumber)} en ${restaurantName}! ` +
    `Total: $${total.toLocaleString('es-CO')} COP.`;
  if (!paymentUrl) return `${received}\n\nEl local te confirmará el pedido por este chat.`;
  return (
    `${received}\n\n` +
    `💳 Si no alcanzaste a pagar, puedes hacerlo aquí:\n${paymentUrl}\n\n` +
    'Apenas se confirme el pago te avisamos por este chat.'
  );
}
