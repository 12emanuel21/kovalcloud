import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  baileysIssue,
  classifyGeminiError,
  classifyMetaError,
  geminiModelPrefix,
  type BaileysState,
  type HealthIssue,
  type HealthService,
} from './system-health';

/**
 * Registro de fallas para el Radar de Catástrofes. Nada de esto bloquea ni rompe el flujo que falló:
 * todo es en segundo plano y los errores de la BD solo se registran en el log.
 *
 * Un problema abierto (servicio + código + restaurante) se actualiza (lastSeenAt, occurrences) en vez
 * de crear otra fila. Al volver a funcionar se resuelve; para no escribir en la BD en cada llamada
 * exitosa, se recuerda en memoria qué ya está "limpio" (una consulta por modelo / línea y proceso).
 */
@Injectable()
export class SystemHealthService {
  private readonly logger = new Logger('Radar');
  /** Modelos de Gemini / phone_number_id de Meta sin fallas abiertas (ya verificados) */
  private readonly cleanGeminiModels = new Set<string>();
  private readonly cleanMetaLines = new Set<string>();

  constructor(private readonly prisma: PrismaService) {}

  /** Registra (o actualiza) un problema abierto */
  async record(issue: HealthIssue, now = new Date()): Promise<void> {
    const where = { service: issue.service, code: issue.code, restaurantId: issue.restaurantId ?? null, resolvedAt: null };
    const open = await this.prisma.systemHealthEvent.findFirst({ where, select: { id: true } });
    if (open) {
      await this.prisma.systemHealthEvent.update({
        where: { id: open.id },
        data: { message: issue.message, severity: issue.severity, lastSeenAt: now, occurrences: { increment: 1 } },
      });
      return;
    }
    await this.prisma.systemHealthEvent.create({
      data: {
        restaurantId: issue.restaurantId ?? null,
        service: issue.service,
        severity: issue.severity,
        code: issue.code,
        message: issue.message,
        lastSeenAt: now,
      },
    });
    this.logger.warn(`🚨 ${issue.service} ${issue.code}${issue.restaurantId ? ` [${issue.restaurantId}]` : ''}: ${issue.message}`);
  }

  /** Marca resueltos los problemas abiertos de un servicio (opcionalmente de un restaurante / con un prefijo) */
  async resolve(filter: { service: HealthService; restaurantId?: string | null; messagePrefix?: string; restaurant?: { whatsappPhoneId: string } }, now = new Date()) {
    const { count } = await this.prisma.systemHealthEvent.updateMany({
      where: {
        service: filter.service,
        resolvedAt: null,
        ...(filter.restaurantId !== undefined ? { restaurantId: filter.restaurantId } : {}),
        ...(filter.messagePrefix ? { message: { startsWith: filter.messagePrefix } } : {}),
        ...(filter.restaurant ? { restaurant: filter.restaurant } : {}),
      },
      data: { resolvedAt: now },
    });
    if (count > 0) this.logger.log(`✅ ${filter.service}: ${count} alerta(s) resuelta(s)${filter.restaurantId ? ` [${filter.restaurantId}]` : ''}`);
    return count;
  }

  /** Nunca lanza ni se espera: para usar desde los clientes de Gemini y WhatsApp */
  private background(task: () => Promise<unknown>, what: string) {
    try {
      void task().catch((error: any) => this.logger.warn(`No se pudo registrar ${what}: ${error?.message || error}`));
    } catch (error: any) {
      this.logger.warn(`No se pudo registrar ${what}: ${error?.message || error}`);
    }
  }

  // ── Gemini ──

  /** Falla de una llamada a Gemini: solo cuota, saldo o clave se registran (CRITICAL) */
  geminiFailure(modelId: string, error: unknown, restaurantId?: string | null): HealthIssue | null {
    const issue = classifyGeminiError(error, modelId);
    if (!issue) return null;
    this.cleanGeminiModels.delete(modelId);
    // La clave y la cuota son de la plataforma: el evento no se asigna a un restaurante
    this.background(() => this.record({ ...issue, restaurantId: null }), `la falla de Gemini${restaurantId ? ` (${restaurantId})` : ''}`);
    return issue;
  }

  /** Respuesta exitosa: resuelve las alertas abiertas de ese modelo (una sola consulta mientras siga sano) */
  geminiSuccess(modelId: string) {
    if (this.cleanGeminiModels.has(modelId)) return;
    this.cleanGeminiModels.add(modelId);
    this.background(() => this.resolve({ service: 'GEMINI', messagePrefix: geminiModelPrefix(modelId) }), 'la recuperación de Gemini');
  }

  // ── Meta (WhatsApp Cloud API) ──

  metaFailure(phoneNumberId: string, error: Parameters<typeof classifyMetaError>[0]) {
    const issue = classifyMetaError(error);
    if (!issue || !phoneNumberId) return null;
    this.cleanMetaLines.delete(phoneNumberId);
    this.background(async () => {
      const restaurant = await this.prisma.restaurant.findFirst({ where: { whatsappPhoneId: phoneNumberId }, select: { id: true } });
      await this.record({ ...issue, restaurantId: restaurant?.id ?? null });
    }, 'la falla de Meta');
    return issue;
  }

  metaSuccess(phoneNumberId: string) {
    if (!phoneNumberId || this.cleanMetaLines.has(phoneNumberId)) return;
    this.cleanMetaLines.add(phoneNumberId);
    this.background(() => this.resolve({ service: 'META_WHATSAPP', restaurant: { whatsappPhoneId: phoneNumberId } }), 'la recuperación de Meta');
  }

  // ── Baileys (whatsapp_service) ──

  /** Estado reportado por whatsapp_service. Conectada: resuelve todo lo abierto de ese restaurante */
  async baileysStatus(restaurantId: string, report: { state: BaileysState; code?: string | null; reason?: string | null; statusCode?: number | null }) {
    const issue = baileysIssue(report);
    if (!issue) return { resolved: await this.resolve({ service: 'BAILEYS', restaurantId }) };
    // Un problema nuevo reemplaza al anterior (ej. de "reintentando" a "desconectada"): solo uno abierto a la vez
    await this.prisma.systemHealthEvent.updateMany({
      where: { service: 'BAILEYS', restaurantId, resolvedAt: null, code: { not: issue.code } },
      data: { resolvedAt: new Date() },
    });
    await this.record({ ...issue, restaurantId });
    return { recorded: issue.code };
  }
}
