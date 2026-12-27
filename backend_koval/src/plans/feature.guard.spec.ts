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
    const req = { params: { id: 'r1' }, query: {}, user: { role: 'ADMIN', restaurantId: 'r1' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
  });

  it('pedido inexistente deja pasar para el 404', async () => {
    const { guard } = build({ required: { feature: 'pdfTickets', source: 'order' }, order: null });
    const req = { params: { id: 'o1' }, query: {}, user: { role: 'ADMIN', restaurantId: 'r1' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
  });

  describe('anti-oráculo entre tenants', () => {
    const noPlan = { planTier: 'PLUS', enabledFeatures: [] };

    it('?restaurantId de otro local: 403 sin consultar su plan (GET /orders/metrics)', async () => {
      const { guard, prisma } = build({ required: analytics, restaurant: noPlan });
      const req = { params: {}, query: { restaurantId: 'r2' }, user: { role: 'OWNER', restaurantId: 'r1' } };
      await expect(guard.canActivate(ctx(req))).rejects.toThrow('No tienes acceso a los datos de este restaurante');
      expect(prisma.restaurant.findUnique).not.toHaveBeenCalled();
    });

    it(':id de otro local: 403 sin consultar su plan', async () => {
      const { guard, prisma } = build({ required: analytics, restaurant: noPlan });
      const req = { params: { id: 'r2' }, query: {}, user: { role: 'KITCHEN', restaurantId: 'r1' } };
      await expect(guard.canActivate(ctx(req))).rejects.toThrow('No tienes acceso');
      expect(prisma.restaurant.findUnique).not.toHaveBeenCalled();
    });

    it('pedido de otro local (source order): 403 antes de evaluar el plan ajeno', async () => {
      const { guard, prisma } = build({ required: { feature: 'pdfTickets', source: 'order' }, order: { restaurantId: 'r2' }, restaurant: noPlan });
      const req = { params: { id: 'o1' }, query: {}, user: { role: 'OWNER', restaurantId: 'r1' } };
      await expect(guard.canActivate(ctx(req))).rejects.toThrow('No tienes acceso');
      expect(prisma.restaurant.findUnique).not.toHaveBeenCalled();
    });

    it('un usuario sin restaurante no pasa por ?restaurantId; el SUPERADMIN sí puede consultar cualquiera', async () => {
      const orphan = build({ required: analytics, restaurant: noPlan });
      await expect(orphan.guard.canActivate(ctx({ params: {}, query: { restaurantId: 'r2' }, user: { role: 'OWNER' } }))).rejects.toBeInstanceOf(ForbiddenException);
      const sa = build({ required: analytics, restaurant: noPlan });
      await expect(sa.guard.canActivate(ctx({ params: {}, query: { restaurantId: 'r2' }, user: { role: 'SUPERADMIN' } }))).rejects.toThrow(/analytics|módulo|plan/i);
      expect(sa.prisma.restaurant.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'r2' } }));
    });

    it('rutas públicas por slug (sin usuario) no cambian', async () => {
      const { guard } = build({ required: { feature: 'reservations', source: 'restaurant' }, restaurant: { planTier: 'PRO', enabledFeatures: ['reservations'] } });
      await expect(guard.canActivate(ctx({ params: { slug: 'x' }, query: {} }))).resolves.toBe(true);
    });
  });
});
