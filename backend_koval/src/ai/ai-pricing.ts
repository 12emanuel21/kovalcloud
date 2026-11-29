/**
 * Tarifas de Gemini (USD por 1 millón de tokens, texto, nivel pagado estándar). Tabla única para
 * estimar el costo de cada llamada; actualízala si Google cambia precios. Un modelo desconocido se
 * cobra como gemini-2.5-flash (el principal), para no subestimar.
 */
export const AI_MODEL_PRICING: Record<string, { inputPerMillion: number; outputPerMillion: number }> = {
  'gemini-2.5-pro': { inputPerMillion: 1.25, outputPerMillion: 10 },
  'gemini-2.5-flash': { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  'gemini-2.5-flash-lite': { inputPerMillion: 0.1, outputPerMillion: 0.4 },
  'gemini-2.0-flash': { inputPerMillion: 0.1, outputPerMillion: 0.4 },
  'gemini-2.0-flash-lite': { inputPerMillion: 0.075, outputPerMillion: 0.3 },
};
export const DEFAULT_PRICING_MODEL = 'gemini-2.5-flash';

/** Tasa USD -> COP (TRM) para el panel: AI_USD_COP_RATE o 4.000 */
export const DEFAULT_USD_COP_RATE = 4000;
export function usdCopRate(env: NodeJS.ProcessEnv = process.env): number {
  const rate = Number(env.AI_USD_COP_RATE);
  return Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_USD_COP_RATE;
}

/** "models/gemini-2.5-flash-001" -> la tarifa de "gemini-2.5-flash" (el prefijo más largo que coincide) */
export function pricingFor(model: string) {
  const id = model.replace(/^models\//, '');
  const key = Object.keys(AI_MODEL_PRICING)
    .filter((name) => id === name || id.startsWith(`${name}-`))
    .sort((a, b) => b.length - a.length)[0];
  return AI_MODEL_PRICING[key ?? DEFAULT_PRICING_MODEL];
}

/** Costo estimado en USD de una llamada */
export function estimateCostUsd(model: string, promptTokens: number, completionTokens: number): number {
  const price = pricingFor(model);
  return (Math.max(0, promptTokens) * price.inputPerMillion + Math.max(0, completionTokens) * price.outputPerMillion) / 1_000_000;
}

/**
 * Mensaje de marketing (campañas) por la API oficial de Meta (WhatsApp Cloud API) a Colombia, en USD.
 * Referencia para la calculadora del SuperAdmin; verifícala en la tabla vigente de Meta y ajústala
 * con META_MARKETING_MESSAGE_USD. Con Baileys (WhatsApp Web) los mensajes no tienen costo por envío.
 */
export const DEFAULT_META_MARKETING_MESSAGE_USD = 0.0125;
export function metaMarketingMessageUsd(env: NodeJS.ProcessEnv = process.env): number {
  const price = Number(env.META_MARKETING_MESSAGE_USD);
  return Number.isFinite(price) && price >= 0 && env.META_MARKETING_MESSAGE_USD?.trim() ? price : DEFAULT_META_MARKETING_MESSAGE_USD;
}
