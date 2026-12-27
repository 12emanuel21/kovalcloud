import { BadRequestException, ExecutionContext, ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Prisma, Role } from '@prisma/client';
import { RolesGuard } from '../auth/guards/roles.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SuperadminService } from '../superadmin/superadmin.service';
import { allowedOrigins, isAllowedOrigin } from '../common/cors-origins';
import { CreateLeadDto, ListLeadsQueryDto, UpdateLeadDto } from './dto/lead.dto';
import { LEADS_RATE_LIMIT, PublicLeadsController, SuperadminLeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { normalizeLeadSource } from './lead-rules';

jest.mock('../health/infra-ping', () => ({
  pingDatabase: jest.fn().mockResolvedValue({ ok: true, latencyMs: 1 }),
  pingRedis: jest.fn().mockResolvedValue({ configured: false, ok: true, latencyMs: null }),
  fetchBaileysSessions: jest.fn().mockResolvedValue({ ok: true, latencyMs: 1, sessions: new Map() }),
}));

const pipe = new ValidationPipe({ whitelist: true, transform: true });
const validBody = {
  name: '  Laura   Gómez ',
  restaurantName: 'Arepas La 70',
  city: 'Barranquilla',
  phone: '300 123-4567',
  dailyOrdersRange: '20-50',
};

async function parse<T>(metatype: new () => T, value: unknown, type: 'body' | 'query' = 'body'): Promise<T> {
  return pipe.transform(value, { type, metatype }) as Promise<T>;
}

async function errorsOf(metatype: new () => unknown, value: unknown): Promise<string[]> {
  try {
    await parse(metatype, value);
    return [];
  } catch (err) {
    expect(err).toBeInstanceOf(BadRequestException);
    return ((err as BadRequestException).getResponse() as { message: string[] }).message;
  }
}

const prismaMock = () => ({
  commercialLead: {
    create: jest.fn().mockResolvedValue({ id: 'l1' }),
    findMany: jest.fn().mockResolvedValue([{ id: 'l1' }]),
    groupBy: jest.fn().mockResolvedValue([
      { status: 'NEW', _count: { _all: 3 } },
      { status: 'WON', _count: { _all: 1 } },
    ]),
    update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    count: jest.fn().mockResolvedValue(3),
  },
});

describe('Interesados (leads) de la landing', () => {
  describe('POST /public/leads — validación', () => {
    it('acepta el formulario completo y limpia los textos', async () => {
      const dto = await parse(CreateLeadDto, { ...validBody, message: ' Quiero\r\n\r\n\r\nmejorar domicilios ', utm: 'x' });
      expect(dto).toBeInstanceOf(CreateLeadDto);
      expect(dto.name).toBe('Laura Gómez');
      expect(dto.message).toBe('Quiero\n\nmejorar domicilios');
      expect((dto as unknown as Record<string, unknown>).utm).toBeUndefined(); // whitelist
    });

    it('nombre, restaurante, ciudad y WhatsApp son obligatorios', async () => {
      const messages = await errorsOf(CreateLeadDto, {});
      expect(messages).toEqual(
        expect.arrayContaining([
          'Escribe tu nombre',
          'Escribe el nombre de tu restaurante',
          'Escribe tu ciudad',
          'Escribe tu número de WhatsApp',
        ]),
      );
      expect(await errorsOf(CreateLeadDto, { ...validBody, name: '   ' })).toContain('Escribe tu nombre');
    });

    it('WhatsApp: 7 a 15 dígitos, sin letras', async () => {
      for (const phone of ['12345', 'llámame', '300 123 4567 89012345', '<script>']) {
        expect(await errorsOf(CreateLeadDto, { ...validBody, phone })).toContain('Escribe un número de WhatsApp válido');
      }
      for (const phone of ['+57 300 123 4567', '(605) 385-1234', '3001234567']) {
        expect(await errorsOf(CreateLeadDto, { ...validBody, phone })).toEqual([]);
      }
    });

    it('pedidos al día y plan solo con los valores del formulario', async () => {
      expect((await errorsOf(CreateLeadDto, { ...validBody, dailyOrdersRange: '1000' }))[0]).toMatch(/Pedidos al día/);
      expect((await errorsOf(CreateLeadDto, { ...validBody, planInterest: 'GOLD' }))[0]).toMatch(/plan/);
      expect(await errorsOf(CreateLeadDto, { ...validBody, dailyOrdersRange: '100+', planInterest: 'PRO' })).toEqual([]);
    });

    it('anti-spam: ThrottlerGuard con límite por IP en el endpoint público', () => {
      const handler = PublicLeadsController.prototype.create;
      expect(Reflect.getMetadata('__guards__', handler)).toContain(ThrottlerGuard);
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(LEADS_RATE_LIMIT.limit);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(10 * 60_000);
      // Sin JWT ni roles: es público
      expect(Reflect.getMetadata('__guards__', PublicLeadsController)).toBeUndefined();
    });
  });

  describe('POST /public/leads — guardado', () => {
    it('guarda con el WhatsApp normalizado y el origen de la publicidad', async () => {
      const prisma = prismaMock();
      const service = new LeadsService(prisma as never);
      const dto = await parse(CreateLeadDto, { ...validBody, source: 'TikTok', planInterest: 'PRO' });
      await expect(service.create(dto)).resolves.toEqual({ ok: true });
      expect(prisma.commercialLead.create).toHaveBeenCalledWith({
        data: {
          name: 'Laura Gómez',
          restaurantName: 'Arepas La 70',
          city: 'Barranquilla',
          phone: '573001234567',
          dailyOrdersRange: '20-50',
          planInterest: 'PRO',
          message: null,
          source: 'tiktok',
        },
      });
    });

    it('sin origen (o con basura) queda "landing"', async () => {
      expect(normalizeLeadSource(undefined)).toBe('landing');
      expect(normalizeLeadSource('  ')).toBe('landing');
      expect(normalizeLeadSource('<script>')).toBe('script');
      expect(normalizeLeadSource('Facebook_Ads')).toBe('facebook_ads');
      expect(normalizeLeadSource('x'.repeat(90))).toHaveLength(40);
      const prisma = prismaMock();
      await new LeadsService(prisma as never).create(await parse(CreateLeadDto, validBody));
      expect(prisma.commercialLead.create.mock.calls[0][0].data.source).toBe('landing');
    });

    it('honeypot: un bot que llena "website" recibe éxito pero no se guarda nada', async () => {
      const prisma = prismaMock();
      const dto = await parse(CreateLeadDto, { ...validBody, website: 'http://spam.example' });
      await expect(new LeadsService(prisma as never).create(dto)).resolves.toEqual({ ok: true });
      expect(prisma.commercialLead.create).not.toHaveBeenCalled();
      // Vacío (humano real): sí se guarda
      await new LeadsService(prisma as never).create(await parse(CreateLeadDto, { ...validBody, website: '' }));
      expect(prisma.commercialLead.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('GET /superadmin/leads y PATCH /superadmin/leads/:id', () => {
    it('solo el SUPERADMIN (todo el controlador, con JWT)', () => {
      const reflector = new Reflector();
      const guard = new RolesGuard(reflector);
      for (const handler of [SuperadminLeadsController.prototype.list, SuperadminLeadsController.prototype.update]) {
        const ctx = (role: Role) =>
          ({
            getHandler: () => handler,
            getClass: () => SuperadminLeadsController,
            switchToHttp: () => ({ getRequest: () => ({ user: { role, restaurantId: 'r1' } }) }),
          }) as unknown as ExecutionContext;
        expect(guard.canActivate(ctx(Role.SUPERADMIN))).toBe(true);
        for (const role of [Role.OWNER, Role.KITCHEN]) expect(() => guard.canActivate(ctx(role))).toThrow(ForbiddenException);
      }
      expect(Reflect.getMetadata('__guards__', SuperadminLeadsController)).toEqual([JwtAuthGuard, RolesGuard]);
      expect(reflector.get('roles', SuperadminLeadsController)).toEqual([Role.SUPERADMIN]);
    });

    it('lista con filtro por estado, búsqueda y conteo por estado', async () => {
      const prisma = prismaMock();
      const service = new LeadsService(prisma as never);
      const query = await parse(ListLeadsQueryDto, { status: 'NEW', q: ' barran ' }, 'query');
      const result = await service.list(query);
      const args = prisma.commercialLead.findMany.mock.calls[0][0];
      expect(args.where.status).toBe('NEW');
      expect(args.where.OR).toEqual([
        { name: { contains: 'barran', mode: 'insensitive' } },
        { restaurantName: { contains: 'barran', mode: 'insensitive' } },
        { city: { contains: 'barran', mode: 'insensitive' } },
      ]);
      expect(args.orderBy).toEqual({ createdAt: 'desc' });
      expect(result.counts).toEqual({ NEW: 3, CONTACTED: 0, DEMO_SCHEDULED: 0, WON: 1, DISCARDED: 0 });
      expect(result.total).toBe(4);
      // Búsqueda por número
      await service.list({ q: '300 123' });
      expect(prisma.commercialLead.findMany.mock.calls[1][0].where.OR).toContainEqual({ phone: { contains: '300123' } });
      expect((await errorsOf(ListLeadsQueryDto, { status: 'PAID' }))[0]).toMatch(/status/);
    });

    it('actualiza estado y notas; notas vacías se borran; inexistente: 404', async () => {
      const prisma = prismaMock();
      const service = new LeadsService(prisma as never);
      await service.update('l1', await parse(UpdateLeadDto, { status: 'DEMO_SCHEDULED', notes: ' Demo el martes 3 pm ' }));
      expect(prisma.commercialLead.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { status: 'DEMO_SCHEDULED', notes: 'Demo el martes 3 pm' } });
      await service.update('l1', await parse(UpdateLeadDto, { notes: '' }));
      expect(prisma.commercialLead.update.mock.calls[1][0].data).toEqual({ notes: null });
      expect((await errorsOf(UpdateLeadDto, { status: 'PAGADO' }))[0]).toMatch(/status/);

      prisma.commercialLead.update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('no', { code: 'P2025', clientVersion: 'x' }));
      await expect(service.update('nope', { status: 'WON' })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('Centro de Mando: newLeadsCount con los interesados nuevos (0 si la tabla aún no existe)', async () => {
      const base = {
        restaurant: { findMany: jest.fn().mockResolvedValue([]) },
        order: { groupBy: jest.fn().mockResolvedValue([]) },
        aiUsageLog: { groupBy: jest.fn().mockResolvedValue([]) },
        systemHealthEvent: { findMany: jest.fn().mockResolvedValue([]) },
        supportTicket: { count: jest.fn().mockResolvedValue(0) },
      };
      const prisma = { ...base, ...prismaMock() };
      const cc = await new SuperadminService(prisma as never, { refreshRestaurantRooms: jest.fn() } as never).commandCenter(new Date('2026-12-05T15:00:00Z'));
      expect(cc.newLeadsCount).toBe(3);
      expect(prisma.commercialLead.count).toHaveBeenCalledWith({ where: { status: 'NEW' } });
      const without = await new SuperadminService(base as never, { refreshRestaurantRooms: jest.fn() } as never).commandCenter(new Date('2026-12-05T15:00:00Z'));
      expect(without.newLeadsCount).toBe(0);
    });
  });

  describe('CORS (API y Socket.IO) para kobepos.com', () => {
    const prod = { NODE_ENV: 'production', FRONTEND_URL: 'https://kovalcloude.autobotsdev.dev/' };

    it('permite FRONTEND_URL, kobepos.com, www y subdominios de restaurantes; nada de "*"', () => {
      expect(allowedOrigins(prod)).toEqual(['https://kovalcloude.autobotsdev.dev', 'https://kobepos.com', 'https://www.kobepos.com']);
      for (const origin of ['https://kobepos.com', 'https://www.kobepos.com', 'https://KobePOS.com', 'https://pizza-napoles.kobepos.com', 'https://kovalcloude.autobotsdev.dev']) {
        expect(isAllowedOrigin(origin, prod)).toBe(true);
      }
      for (const origin of ['https://evil.com', 'https://kobepos.com.evil.com', 'http://kobepos.com', 'https://a.b.kobepos.com', 'https://evilkobepos.com', 'null']) {
        expect(isAllowedOrigin(origin, prod)).toBe(false);
      }
    });

    it('sin Origin (servidor, webhooks) pasa; fuera de producción todo; CORS_ORIGINS agrega dominios', () => {
      expect(isAllowedOrigin(undefined, prod)).toBe(true);
      expect(isAllowedOrigin('http://192.168.1.20:3030', { NODE_ENV: 'development' })).toBe(true);
      expect(isAllowedOrigin('https://staging.ejemplo.co', { ...prod, CORS_ORIGINS: 'https://staging.ejemplo.co, basura' })).toBe(true);
      expect(isAllowedOrigin('https://kobepos.com', { NODE_ENV: 'production', FRONTEND_URL: 'https://kobepos.com' })).toBe(true);
    });
  });
});
