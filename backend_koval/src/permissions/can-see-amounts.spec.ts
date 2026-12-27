import { Role } from '@prisma/client';
import { canSeeAmounts } from './can-see-amounts';

describe('canSeeAmounts', () => {
  it('SUPERADMIN siempre', () => expect(canSeeAmounts({ role: Role.SUPERADMIN })).toBe(true));
  it.each(['pos.use', 'dashboard.view', 'reports.view', 'orders.cancel'])('%s habilita importes', (key) => {
    expect(canSeeAmounts({ role: Role.KITCHEN, permissions: [key] })).toBe(true);
  });
  it('Caja ve importes y Cocina no', () => {
    expect(canSeeAmounts({ role: Role.KITCHEN, permissions: ['pos.use', 'orders.view', 'orders.manage', 'menu.view'] })).toBe(true);
    expect(canSeeAmounts({ role: Role.KITCHEN, permissions: ['kds.view', 'orders.view', 'orders.manage', 'menu.view', 'inventory.manage'] })).toBe(false);
  });
  it('sin permisos o sin usuario: no', () => {
    expect(canSeeAmounts({ role: Role.OWNER })).toBe(false);
    expect(canSeeAmounts(null)).toBe(false);
  });
});
