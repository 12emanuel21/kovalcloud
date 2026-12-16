import { ForbiddenException } from '@nestjs/common';
import { FeatureGuard } from './feature.guard';

function build(opts: { required?: any; restaurant?: any; order?: any }) {
  const reflector: any = { getAllAndOverride: jest.fn().mockReturnValue(opts.required) };
  const prisma: any = {
    restaurant: { findUnique: jest.fn().mockResolvedValue(opts.restaurant ?? null) },
    order: { findUnique: jest.fn().mockResolvedValue(opts.order ?? null) },
  };
  return { guard: new FeatureGuard(reflector, prisma), prisma };
}

function ctx(request: any): any {
  return { getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => request }) };
}

const analytics = { feature: 'analytics', source: 'restaurant' };

describe('FeatureGuard', () => {
  it('sin metadata deja pasar', async () => {
    const { guard } = build({});
    await expect(guard.canActivate(ctx({}))).resolves.toBe(true);
  });

  it('sin restaurantId en la ruta usa el del JWT y bloquea si el plan no tiene el módulo', async () => {
    const { guard, prisma } = build({ required: analytics, restaurant: { planTier: 'PLUS', enabledFeatures: [] } });
    const req = { params: {}, query: {}, user: { role: 'ADMIN', restaurantId: 'r1' } };
    await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.restaurant.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'r1' } }));
  });

  it('sin restaurante y usuario no SUPERADMIN: 403', async () => {
    const { guard } = build({ required: analytics });
    const req = { params: {}, query: {}, user: { role: 'ADMIN' } };
    await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('SUPERADMIN sin restaurante pasa', async () => {
    const { guard } = build({ required: analytics });
    const req = { params: {}, query: {}, user: { role: 'SUPERADMIN' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
  });

  it('restaurante inexistente deja pasar para que el handler responda 404', async () => {
    const { guard } = build({ required: analytics, restaurant: null });
    const req = { params: { id: 'x' }, query: {}, user: { role: 'ADMIN', restaurantId: 'r1' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
  });

  it('pedido inexistente deja pasar para el 404', async () => {
    const { guard } = build({ required: { feature: 'pdfTickets', source: 'order' }, order: null });
    const req = { params: { id: 'o1' }, query: {}, user: { role: 'ADMIN', restaurantId: 'r1' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
  });
});
