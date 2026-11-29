import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { estimateCostUsd } from './ai-pricing';
import { currentAiUsageContext } from './ai-usage-context';

/** Tokens de una respuesta del AI SDK (usage) o, si no viene, del usageMetadata crudo de Gemini */
export function extractUsage(result: unknown): { promptTokens: number; completionTokens: number; totalTokens: number } | null {
  const r = result as {
    usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
    providerMetadata?: { google?: { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } } };
  } | null;
  const meta = r?.providerMetadata?.google?.usageMetadata;
  const promptTokens = Number(r?.usage?.inputTokens ?? meta?.promptTokenCount ?? NaN);
  const completionTokens = Number(r?.usage?.outputTokens ?? meta?.candidatesTokenCount ?? NaN);
  if (!Number.isFinite(promptTokens) && !Number.isFinite(completionTokens)) return null;
  const prompt = Number.isFinite(promptTokens) ? promptTokens : 0;
  const completion = Number.isFinite(completionTokens) ? completionTokens : 0;
  const total = Number(r?.usage?.totalTokens ?? meta?.totalTokenCount ?? prompt + completion);
  return { promptTokens: prompt, completionTokens: completion, totalTokens: Number.isFinite(total) ? total : prompt + completion };
}

/**
 * Registro del consumo de Gemini (AiUsageLog): una fila por llamada exitosa con tokens y costo
 * estimado. Nunca bloquea ni tumba la respuesta del chat: se guarda en segundo plano y un error
 * solo queda en el log.
 */
@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);

  constructor(private readonly prisma: PrismaService) {}

  record(model: string, operation: string, result: unknown): void {
    const usage = extractUsage(result);
    if (!usage) return;
    const { restaurantId } = currentAiUsageContext();
    void this.prisma.aiUsageLog
      .create({
        data: {
          restaurantId: restaurantId ?? null,
          model,
          operation,
          ...usage,
          estimatedCostUsd: estimateCostUsd(model, usage.promptTokens, usage.completionTokens),
        },
      })
      .catch((error: any) => this.logger.warn(`No se pudo registrar el consumo de IA (${operation}): ${error?.message || error}`));
  }
}
