import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { dailyNumberOf } from '../orders/daily-number';
import type { SubmitFeedbackDto } from './dto/feedback.dto';

/** Estados en los que el cliente ya tiene su enlace */
const VISIBLE_STATUSES = ['SENT_TO_CUSTOMER', 'COMPLETED'];
const SUMMARY_DAYS_DEFAULT = 30;

/**
 * Encuesta pública (/feedback/<token>) y métricas de satisfacción del local. El enlace solo existe para
 * el cliente cuando el domiciliario respondió SÍ; se responde una sola vez.
 */
@Injectable()
export class FeedbackService {
  constructor(private readonly prisma: PrismaService) {}

  private async findByToken(token: string) {
    const feedback = await this.prisma.orderFeedback.findUnique({
      where: { token },
      include: {
        restaurant: { select: { name: true, slug: true, logoUrl: true } },
        order: { select: { id: true, restaurantId: true, createdAt: true, customerName: true } },
      },
    });
    if (!feedback || !VISIBLE_STATUSES.includes(feedback.status)) throw new NotFoundException('Esta encuesta no existe o ya no está disponible');
    return feedback;
  }

  /** GET /public/feedback/:token */
  async get(token: string) {
    const feedback = await this.findByToken(token);
    return {
      restaurant: feedback.restaurant,
      dailyNumber: await dailyNumberOf(this.prisma, feedback.order),
      customerFirstName: feedback.order.customerName?.trim().split(/\s+/)[0] || null,
      completed: feedback.status === 'COMPLETED',
      rating: feedback.status === 'COMPLETED' ? feedback.rating : null,
    };
  }

  /** POST /public/feedback/:token: una sola respuesta (atómico: dos envíos a la vez no se guardan dos veces) */
  async submit(token: string, dto: SubmitFeedbackDto) {
    const feedback = await this.findByToken(token);
    if (feedback.status === 'COMPLETED') throw new ConflictException('Esta encuesta ya fue respondida. ¡Gracias!');
    const { count } = await this.prisma.orderFeedback.updateMany({
      where: { id: feedback.id, status: 'SENT_TO_CUSTOMER' },
      data: { status: 'COMPLETED', rating: dto.rating, comment: dto.comment?.trim() || null, completedAt: new Date() },
    });
    if (count === 0) throw new ConflictException('Esta encuesta ya fue respondida. ¡Gracias!');
    return { completed: true, rating: dto.rating };
  }

  /** Promedio de estrellas, distribución y últimos comentarios (Dashboard del restaurante) */
  async summary(restaurantId: string, daysParam?: string, now = new Date()) {
    const days = Math.min(365, Math.max(1, Math.floor(Number(daysParam) || SUMMARY_DAYS_DEFAULT)));
    const since = new Date(now.getTime() - days * 86_400_000);
    const where = { restaurantId, status: 'COMPLETED', completedAt: { gte: since } };
    const [stats, byRating, recent, sent] = await Promise.all([
      this.prisma.orderFeedback.aggregate({ where, _avg: { rating: true }, _count: { _all: true } }),
      this.prisma.orderFeedback.groupBy({ by: ['rating'], where, _count: { _all: true } }),
      this.prisma.orderFeedback.findMany({
        where,
        orderBy: { completedAt: 'desc' },
        take: 8,
        select: { id: true, rating: true, comment: true, completedAt: true, order: { select: { customerName: true } } },
      }),
      this.prisma.orderFeedback.count({ where: { restaurantId, status: { in: VISIBLE_STATUSES }, createdAt: { gte: since } } }),
    ]);
    const count = stats._count._all;
    const distribution = [1, 2, 3, 4, 5].map((rating) => ({
      rating,
      count: byRating.find((row) => row.rating === rating)?._count._all ?? 0,
    }));
    return {
      days,
      average: count > 0 && stats._avg.rating !== null ? Math.round(stats._avg.rating * 10) / 10 : null,
      count,
      sent,
      responseRate: sent > 0 ? Math.round((count / sent) * 100) : null,
      distribution,
      recent: recent.map((row) => ({
        id: row.id,
        rating: row.rating,
        comment: row.comment,
        completedAt: row.completedAt,
        customerFirstName: row.order?.customerName?.trim().split(/\s+/)[0] || null,
      })),
    };
  }
}
