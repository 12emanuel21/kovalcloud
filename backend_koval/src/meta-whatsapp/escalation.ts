/**
 * Protocolo anti-tóxico: ante insultos, amenazas o insistencia extrema fuera de política, la IA
 * responde con un cierre institucional neutro y agrega este marcador interno. El backend lo quita
 * (el cliente nunca lo ve), pausa la IA en ese chat y alerta al Inbox para que lo revise una persona.
 */
export const PAUSE_AND_ALERT_TAG = '[PAUSE_AND_ALERT]';

/** Lo único que recibe el cliente cuando se activa el protocolo (sin importar qué más escribió la IA) */
export const TOXIC_CLOSE_REPLY =
  'En este momento nuestro equipo está enfocado en despachar los pedidos confirmados, por lo que pausamos la atención por esta línea. ¡Que tengas buen día!';

/** Motivos que ve la cajera en el Inbox */
export const TOXIC_ESCALATION_REASON = 'Cliente insistente o conflicto en chat';
export const COMPLAINT_ESCALATION_REASON = 'Reclamo del cliente';

/** Tolera espacios o minúsculas que la IA pueda meter dentro de los corchetes */
const TAG_PATTERN = /\[\s*pause_and_alert\s*\]/gi;

/** ¿La IA activó el protocolo? Devuelve además el texto sin el marcador */
export function extractPauseAndAlert(text: string | null | undefined): { triggered: boolean; text: string } {
  const value = text ?? '';
  const triggered = new RegExp(TAG_PATTERN.source, 'i').test(value);
  return {
    triggered,
    text: value.replace(TAG_PATTERN, '').replace(/[ \t]+\n/g, '\n').trim(),
  };
}
