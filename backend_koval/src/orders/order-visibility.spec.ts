import { Role } from '@prisma/client';
import { orderViewFor, redactOrderFinancials } from './order-visibility';

const order = {
  id: 'o1',
  customerName: 'Ana',
  total: 52000,
  notes: 'sin cebolla',
  items: [
    { id: 'i1', quantity: 2, unitPrice: 26000, subtotal: 52000, menuItem: { id: 'm1', name: 'Pizza', price: 26000 } },
  ],
};

describe('order-visibility (blindaje financiero KITCHEN)', () => {
  it('quita total, precios y subtotales sin tocar lo operativo', () => {
    const redacted = redactOrderFinancials(order);
    expect(redacted.total).toBeNull();
    expect(redacted.items[0]).toMatchObject({ quantity: 2, unitPrice: null, subtotal: null });
    expect(redacted.items[0].menuItem).toEqual({ id: 'm1', name: 'Pizza', price: null });
    expect(redacted).toMatchObject({ customerName: 'Ana', notes: 'sin cebolla' });
    // No muta el original (se emite también, completo, a la sala del dueño)
    expect(order.total).toBe(52000);
  });

  it('se aplica a quien no puede ver importes, para un pedido o una lista', () => {
    const cocina = { role: Role.KITCHEN, permissions: ['kds.view', 'orders.view', 'orders.manage'] };
    const caja = { role: Role.KITCHEN, permissions: ['pos.use', 'orders.view'] };
    expect(orderViewFor(cocina, [order])[0].total).toBeNull();
    expect(orderViewFor(undefined, order).total).toBeNull();
    expect(orderViewFor(caja, order)).toBe(order);
    expect(orderViewFor({ role: Role.OWNER, permissions: ['dashboard.view'] }, order)).toBe(order);
    expect(orderViewFor({ role: Role.SUPERADMIN }, [order])[0].total).toBe(52000);
  });
});
