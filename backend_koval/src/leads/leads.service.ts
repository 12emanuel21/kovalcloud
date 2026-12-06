import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateLeadDto, ListLeadsQueryDto, UpdateLeadDto } from './dto/lead.dto';
import { LEAD_STATUSES, normalizeLeadPhone, normalizeLeadSource, type LeadStatus } from './lead-rules';

/** Máximo de interesados por consulta de la bandeja (los más recientes primero) */
const LIST_LIMIT = 500;

@Injectable()
export class LeadsService {
  private readonly logger = new Logger(LeadsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Formulario público de la landing. Un bot que llena el honeypot ("website") recibe la misma
   * respuesta de éxito pero no se guarda nada (no aprende que fue detectado).
   */
  async create(dto: CreateLeadDto): Promise<{ ok: true }> {
    if (typeof dto.website === 'string' && dto.website.trim() !== '') {
      this.logger.warn('Interesado descartado por honeypot');
      return { ok: true };
    }
    await this.prisma.commercialLead.create({
      data: {
        name: dto.name,
        restaurantName: dto.restaurantName,
        city: dto.city,
        phone: normalizeLeadPhone(dto.phone),
        dailyOrdersRange: dto.dailyOrdersRange ?? null,
        planInterest: dto.planInterest ?? null,
        message: dto.message ? dto.message : null,
        source: normalizeLeadSource(dto.source),
      },
    });
    return { ok: true };
  }

  /** Bandeja del SuperAdmin: filtro por estado, búsqueda y conteo por estado (siempre de todos) */
  async list(query: ListLeadsQueryDto) {
    const where: Prisma.CommercialLeadWhereInput = {};
    if (query.status) where.status = query.status;
    const q = query.q?.trim();
    if (q) {
      const contains = { contains: q, mode: Prisma.QueryMode.insensitive };
      const digits = q.replace(/\D/g, '');
      where.OR = [
        { name: contains },
        { restaurantName: contains },
        { city: contains },
        ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
      ];
    }
    const [leads, groups] = await Promise.all([
      this.prisma.commercialLead.findMany({ where, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT }),
      this.prisma.commercialLead.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<LeadStatus, number>;
    for (const group of groups) {
      if ((LEAD_STATUSES as readonly string[]).includes(group.status)) counts[group.status as LeadStatus] = group._count._all;
    }
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
    return { leads, counts, total };
  }

  /** Cambia el estado y/o las notas internas de un interesado */
  async update(id: string, dto: UpdateLeadDto) {
    const data: Prisma.CommercialLeadUpdateInput = {};
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.notes !== undefined) data.notes = dto.notes ? dto.notes : null;
    try {
      return await this.prisma.commercialLead.update({ where: { id }, data });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        throw new NotFoundException('Interesado no encontrado');
      }
      throw err;
    }
  }

  /** Interesados sin atender (Centro de Mando) */
  countNew() {
    return this.prisma.commercialLead.count({ where: { status: 'NEW' } });
  }
}
