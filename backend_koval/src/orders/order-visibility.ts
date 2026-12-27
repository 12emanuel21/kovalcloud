import { canSeeAmounts } from '../permissions/can-see-amounts';

/**
 * Blindaje financiero para quien no puede ver importes (ver canSeeAmounts): la cocina ve qué preparar, nunca cuánto vale.
 * Los importes se envían como null (no 0) para que el frontend los oculte en vez de mostrar "$0".
 */

type WithMoney = Record<string, any>;

function redactItem(item: WithMoney): WithMoney {
  return {
    ...item,
    unitPrice: null,
    subtotal: null,
    ...(item.menuItem ? { menuItem: { ...item.menuItem, price: null } } : {}),
  };
}

/** Copia del pedido sin ningún campo monetario (pedido, líneas y producto) */
export function redactOrderFinancials<T extends WithMoney>(order: T): T {
  if (!order || typeof order !== 'object') return order;
  return {
    ...order,
    total: null,
    ...('subtotal' in order ? { subtotal: null } : {}),
    ...('deliveryFee' in order ? { deliveryFee: null } : {}),
    // El comprobante de pago también es información financiera
    ...('paymentProofUrl' in order ? { paymentProofUrl: null } : {}),
    ...(Array.isArray(order.items) ? { items: order.items.map(redactItem) } : {}),
  };
}

/** Aplica el blindaje salvo que el usuario pueda ver importes (acepta un pedido o una lista) */
export function orderViewFor<T>(user: { role?: string; permissions?: readonly string[] | null } | undefined, data: T): T {
  if (canSeeAmounts(user)) return data;
  return (Array.isArray(data) ? data.map(redactOrderFinancials) : redactOrderFinancials(data as WithMoney)) as T;
}
