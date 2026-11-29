import { ConflictException } from '@nestjs/common';
import {
  buildReservationDecisionMessage,
  decideReservation,
  findAvailableTable,
  localDateTime,
  parseReservationTime,
  pickTable,
  resolveReservationDate,
  tablesForBranch,
} from './reservation-engine';
import { RESERVATIONS_DISABLED_REPLY, handleBotReservation } from './bot-reservations';
import { ReservationsService } from './reservations.service';
import { buildReservationRule, buildWaiterSystemPrompt } from '../meta-whatsapp/prompts/waiter.prompt';
import { buildQuickReply } from '../meta-whatsapp/quick-replies';

const TABLES = [
  { id: 't8', number: '8', seats: 8, label: 'Familiar', isActive: true, branchId: null },
  { id: 't2', number: '2', seats: 2, label: 'Pareja', isActive: true, branchId: null },
  { id: 't4', number: '4', seats: 4, label: null, isActive: true, branchId: null },
  { id: 't6', number: '6', seats: 6, label: 'Familiar', isActive: true, branchId: 'b-norte' },
  { id: 't2b', number: '3', seats: 2, label: 'Terraza', isActive: false, branchId: null },
];
// Todos los días de 12:00 a 22:00 (hora del local)
const HOURS = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [day, [{ open: '12:00', close: '22:00' }]]),
);
// Sábado 28/11/2026 10:00 a. m. en Colombia
const NOW = new Date('2026-11-28T15:00:00Z');

describe('Mesas y reservas', () => {
  describe('fecha y hora', () => {
    it('entiende las horas como las escribe un cliente', () => {
      expect(parseReservationTime('8:00 pm')).toEqual({ hour: 20, minute: 0 });
      expect(parseReservationTime('8:30 p. m.')).toEqual({ hour: 20, minute: 30 });
      expect(parseReservationTime('20:00')).toEqual({ hour: 20, minute: 0 });
      expect(parseReservationTime('8pm')).toEqual({ hour: 20, minute: 0 });
      expect(parseReservationTime('12 am')).toEqual({ hour: 0, minute: 0 });
      expect(parseReservationTime('a las 3')).toEqual({ hour: 15, minute: 0 });
      expect(parseReservationTime('las 7 de la noche')).toEqual({ hour: 19, minute: 0 });
      expect(parseReservationTime('cuando puedan')).toBeNull();
    });

    it('fecha: la de la IA, hoy/mañana o hoy si no vino; en la zona del local', () => {
      expect(resolveReservationDate('2026-12-05', NOW)).toBe('2026-12-05');
      expect(resolveReservationDate(undefined, NOW)).toBe('2026-11-28');
      expect(resolveReservationDate('mañana', NOW)).toBe('2026-11-29');
      expect(resolveReservationDate('2026-02-30', NOW)).toBeNull();
      // 8:00 p. m. en Bogotá = 01:00 UTC del día siguiente
      expect(localDateTime('2026-11-28', 20, 0).toISOString()).toBe('2026-11-29T01:00:00.000Z');
    });
  });

  describe('mesa por sillas', () => {
    it('la más pequeña que alcanza (pareja -> 2, grupo de 6 -> 6); inactivas y ocupadas no cuentan', () => {
      expect(pickTable(TABLES, 2)?.id).toBe('t2');
      expect(pickTable(TABLES, 3)?.id).toBe('t4');
      expect(pickTable(TABLES, 5)?.id).toBe('t6');
      expect(pickTable(TABLES, 6)?.id).toBe('t6');
      expect(pickTable(TABLES, 7)?.id).toBe('t8');
      expect(pickTable(TABLES, 9)).toBeNull();
      expect(pickTable(TABLES, 2, new Set(['t2']))?.id).toBe('t4');
    });

    it('multisede: las mesas de la sede y las que no tienen sede', () => {
      expect(tablesForBranch(TABLES, 'b-sur').map((t) => t.id)).not.toContain('t6');
      expect(tablesForBranch(TABLES, 'b-norte').map((t) => t.id)).toContain('t6');
      expect(tablesForBranch(TABLES, null)).toHaveLength(5);
    });

    it('disponibilidad: las reservas que se cruzan en la franja ocupan su mesa', async () => {
      const db: any = {
        restaurantTable: { findMany: jest.fn().mockResolvedValue(TABLES) },
        reservation: { findMany: jest.fn().mockResolvedValue([{ tableId: 't2' }]) },
      };
      const at = localDateTime('2026-11-28', 20, 0);
      const { table, hasTables } = await findAvailableTable(db, { restaurantId: 'r1', partySize: 2, reservedAt: at });
      expect(hasTables).toBe(true);
      expect(table?.id).toBe('t4');
      expect(db.reservation.findMany.mock.calls[0][0].where).toMatchObject({
        restaurantId: 'r1',
        status: { in: ['PENDING', 'CONFIRMED'] },
        reservedAt: { gt: new Date(at.getTime() - 90 * 60_000), lt: new Date(at.getTime() + 90 * 60_000) },
      });
    });
  });

  describe('decisión MANUAL vs AUTO', () => {
    const at = (h: number) => localDateTime('2026-11-28', h, 0);
    const table = TABLES[1];

    it('MANUAL: siempre por confirmar (con la mesa sugerida), aunque haya mesa', () => {
      expect(decideReservation({ mode: 'MANUAL', reservedAt: at(20), now: NOW, businessHours: HOURS, table })).toEqual({
        kind: 'PENDING',
        reason: 'MANUAL',
        table,
      });
    });

    it('AUTO dentro del horario y con mesa: confirmada', () => {
      expect(decideReservation({ mode: 'AUTO', reservedAt: at(20), now: NOW, businessHours: HOURS, table })).toEqual({ kind: 'CONFIRMED', table });
    });

    it('AUTO fuera del horario: se sugiere otra hora (no se crea)', () => {
      expect(decideReservation({ mode: 'AUTO', reservedAt: at(23), now: NOW, businessHours: HOURS, table }).kind).toBe('OUTSIDE_HOURS');
    });

    it('AUTO sin mesa libre: por confirmar; hora pasada: se pide otra (los dos modos)', () => {
      expect(decideReservation({ mode: 'AUTO', reservedAt: at(20), now: NOW, businessHours: HOURS, table: null })).toMatchObject({
        kind: 'PENDING',
        reason: 'NO_TABLE',
      });
      expect(decideReservation({ mode: 'MANUAL', reservedAt: at(8), now: NOW, businessHours: HOURS, table }).kind).toBe('PAST');
    });
  });

  describe('reserva por el bot', () => {
    const db = (overlapping: Array<{ tableId: string }> = [], existing: any[] = []) => ({
      restaurantTable: { findMany: jest.fn().mockResolvedValue(TABLES) },
      reservation: {
        findMany: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(where.customerPhone ? existing : overlapping)),
        create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'res-1', ...data })),
      },
    });
    const input = (mode: string, extra: Record<string, unknown> = {}) => ({
      restaurant: { id: 'r1', reservationMode: mode, businessHours: HOURS },
      customerName: 'Ana',
      customerPhone: '573001112233',
      partySize: 2,
      date: '2026-11-28',
      time: '8:00 pm',
      confirmed: true,
      now: NOW,
      ...extra,
    });

    it('antes de aceptar: resumen con fecha, hora y la mesa sugerida por sillas', async () => {
      const fake: any = db();
      const reply = await handleBotReservation(fake, input('AUTO', { confirmed: false, partySize: 6, preOrder: [{ quantity: 2, name: 'Perro' }] }));
      expect(reply).toMatch(/^📅 \*Reserva de mesa\* para 6 personas el sábado,? 28 de noviembre a las 8:00 p\.\sm\.\n/);
      expect(reply).toContain('Mesa sugerida: 6 (6 sillas)');
      expect(reply).toContain('• 2x Perro');
      expect(reply.trim().endsWith('¿Confirmas?')).toBe(true);
      expect(fake.reservation.create).not.toHaveBeenCalled();
    });

    it('AUTO: la confirma de una vez en la mejor mesa libre y avisa al panel', async () => {
      const fake: any = db([{ tableId: 't2' }]);
      const created = jest.fn();
      const reply = await handleBotReservation(fake, input('AUTO'), created);
      expect(fake.reservation.create.mock.calls[0][0].data).toMatchObject({ status: 'CONFIRMED', tableId: 't4', partySize: 2, customerPhone: '573001112233' });
      expect(reply).toMatch(/^✅ ¡Listo! Tu reserva quedó \*confirmada\* para el .*, 2 personas\. Te asignamos la mesa 4 \(para 4\)\. ¡Te esperamos!$/);
      expect(created).toHaveBeenCalledWith(expect.objectContaining({ id: 'res-1', status: 'CONFIRMED' }));
    });

    it('MANUAL: queda por confirmar y el cliente sabe que le confirman por WhatsApp', async () => {
      const fake: any = db();
      const reply = await handleBotReservation(fake, input('MANUAL'));
      expect(fake.reservation.create.mock.calls[0][0].data).toMatchObject({ status: 'PENDING', tableId: 't2' });
      expect(reply).toContain('Queda *por confirmar*: el restaurante te confirma por este mismo WhatsApp en instantes.');
    });

    it('AUTO fuera del horario: no crea nada y muestra el horario', async () => {
      const fake: any = db();
      const reply = await handleBotReservation(fake, input('AUTO', { time: '11:00 pm' }));
      expect(fake.reservation.create).not.toHaveBeenCalled();
      expect(reply).toContain('A esa hora no estamos atendiendo.');
      expect(reply).toContain('¿Te sirve otra hora dentro del horario?');
    });

    it('sin hora: la pide; "sí" repetido no duplica la reserva', async () => {
      expect(await handleBotReservation(db() as any, input('AUTO', { time: null }))).toBe('¿Para qué día y a qué hora quieres la reserva?');
      const fake: any = db([], [{ id: 'res-0', status: 'CONFIRMED' }]);
      expect(await handleBotReservation(fake, input('AUTO'))).toContain('ya está confirmada');
      expect(fake.reservation.create).not.toHaveBeenCalled();
    });
  });

  describe('prompt y saludo', () => {
    const settings = { enabled: true, mode: 'MANUAL' as const, tables: TABLES.slice(0, 3), todayLabel: 'sábado, 28 de noviembre de 2026' };

    it('con reservas: fecha, hora, personas y las mesas con sus sillas para recomendar la mejor', () => {
      const rule = buildReservationRule(settings);
      expect(rule).toContain('Hoy es sábado, 28 de noviembre de 2026.');
      expect(rule).toContain('reservation.date en formato AAAA-MM-DD');
      expect(rule).toContain('  • Mesa 8: 8 sillas · Familiar\n  • Mesa 2: 2 sillas · Pareja\n  • Mesa 4: 4 sillas');
      expect(rule).toContain('la más pequeña que alcance (pareja -> mesa de 2; grupo de 6 -> mesa de 6)');
      expect(rule).toContain('Nunca le digas que ya está confirmada.');
      expect(buildReservationRule({ ...settings, mode: 'AUTO' })).toContain('el sistema la confirma al instante');
      expect(buildWaiterSystemPrompt({ restaurantName: 'B', dayPart: 'tarde', menu: '-', reservations: settings })).toContain('## Regla 3.2 — Reservas de mesa');
    });

    it('sin reservas: el bot no las toma; sin configuración, nada cambia', () => {
      expect(buildReservationRule({ ...settings, enabled: false })).toContain('Este local no toma reservas por WhatsApp');
      expect(buildReservationRule(undefined)).toBe('');
      expect(buildWaiterSystemPrompt({ restaurantName: 'B', dayPart: 'tarde', menu: '-' })).not.toContain('Regla 3.2');
      expect(RESERVATIONS_DISABLED_REPLY).toContain('no tomamos reservas por WhatsApp');
    });

    it('el saludo instantáneo ofrece reservar solo con reservas activas', () => {
      const line = 'También puedes escribirme para reservar una mesa.';
      expect(buildQuickReply('greeting', 'Betania', 'https://x/menu/b', 'tarde', { reservationsEnabled: true })).toContain(line);
      expect(buildQuickReply('menu', 'Betania', 'https://x/menu/b', 'tarde', { reservationsEnabled: true })).toContain(line);
      expect(buildQuickReply('greeting', 'Betania', 'https://x/menu/b', 'tarde', { reservationsEnabled: false })).not.toContain(line);
      expect(buildQuickReply('greeting', 'Betania', 'https://x/menu/b', 'tarde')).not.toContain(line);
    });
  });

  describe('panel: confirmar y rechazar', () => {
    const reservation = {
      id: 'res-1',
      restaurantId: 'r1',
      branchId: null,
      tableId: null,
      customerPhone: '573001112233',
      partySize: 4,
      reservedAt: localDateTime('2026-11-28', 20, 0),
      durationMinutes: 90,
      status: 'PENDING',
      table: null,
    };
    const build = (current: any = reservation, count = 1) => {
      const state = { ...current };
      const prisma: any = {
        reservation: {
          findFirst: jest.fn(async () => ({ ...state, table: state.tableId ? { id: state.tableId, number: '4' } : null })),
          findMany: jest.fn().mockResolvedValue([]),
          updateMany: jest.fn(async ({ data }: any) => {
            if (count) Object.assign(state, data);
            return { count };
          }),
        },
        restaurantTable: {
          findMany: jest.fn().mockResolvedValue(TABLES),
          findFirst: jest.fn().mockResolvedValue({ ...TABLES[2] }),
        },
        restaurant: { findUnique: jest.fn().mockResolvedValue({ whatsappPhoneId: null, whatsappToken: null }) },
      };
      const orders = { notifyCustomer: jest.fn().mockResolvedValue(undefined) };
      const gateway = { emitReservationUpdated: jest.fn() };
      const whatsapp = { recordBotMessage: jest.fn().mockResolvedValue(undefined) };
      return { prisma, orders, gateway, whatsapp, service: new ReservationsService(prisma, orders as any, gateway as any, whatsapp as any) };
    };

    it('confirmar: asigna la mejor mesa libre, avisa por WhatsApp (y queda en el chat) y al panel', async () => {
      const { service, prisma, orders, whatsapp, gateway } = build();
      const result = await service.confirm('r1', 'res-1', {});
      expect(prisma.reservation.updateMany.mock.calls[0][0]).toMatchObject({
        where: { id: 'res-1', restaurantId: 'r1', status: 'PENDING' },
        data: { status: 'CONFIRMED', tableId: 't4' },
      });
      const text = orders.notifyCustomer.mock.calls[0][1];
      expect(text).toMatch(/^✅ ¡Tu reserva está confirmada! Te esperamos el .* en la mesa 4, 4 personas\.$/);
      expect(whatsapp.recordBotMessage).toHaveBeenCalledWith('r1', '573001112233', text);
      expect(gateway.emitReservationUpdated).toHaveBeenCalled();
      expect(result.status).toBe('CONFIRMED');
    });

    it('rechazar: con motivo, y el cliente recibe el aviso', async () => {
      const { service, orders } = build();
      await service.reject('r1', 'res-1', { reason: 'cupo lleno' });
      expect(orders.notifyCustomer.mock.calls[0][1]).toMatch(/^Lo sentimos, no pudimos confirmar tu reserva para el .* \(cupo lleno\)\. Si quieres, escríbenos y buscamos otro horario\.$/);
    });

    it('dos clics a la vez: solo uno confirma (409 al otro, sin segundo WhatsApp)', async () => {
      const { service, orders } = build(reservation, 0);
      await expect(service.confirm('r1', 'res-1', {})).rejects.toBeInstanceOf(ConflictException);
      expect(orders.notifyCustomer).not.toHaveBeenCalled();
      const { service: done } = build({ ...reservation, status: 'CONFIRMED' });
      await expect(done.confirm('r1', 'res-1', {})).rejects.toBeInstanceOf(ConflictException);
    });

    it('mensaje de decisión sin mesa ni motivo', () => {
      const reservedAt = localDateTime('2026-11-28', 20, 0);
      expect(buildReservationDecisionMessage('CONFIRMED', { partySize: 1, reservedAt })).toMatch(/1 persona\.$/);
      expect(buildReservationDecisionMessage('REJECTED', { partySize: 2, reservedAt })).not.toContain('(');
    });
  });
});
