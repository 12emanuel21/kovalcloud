/**
 * Sugerencias de productos del asistente de WhatsApp (Ajustes > Asistente):
 * - AUTO (por defecto): sugiere un producto marcado como recomendado; si no hay, un acompañamiento
 *   o combo compatible del menú, o la pregunta abierta de bebida.
 * - MANUAL: solo sugiere productos marcados como recomendados.
 * - OFF: no sugiere productos específicos (la pregunta abierta de bebida se mantiene).
 */
export const RECOMMENDATION_MODES = ['AUTO', 'MANUAL', 'OFF'] as const;
export type RecommendationMode = (typeof RECOMMENDATION_MODES)[number];

/** Valor guardado -> modo válido (un valor desconocido se trata como AUTO, el default de la columna) */
export const resolveRecommendationMode = (value: string | null | undefined): RecommendationMode =>
  (RECOMMENDATION_MODES as readonly string[]).includes(value ?? '') ? (value as RecommendationMode) : 'AUTO';
