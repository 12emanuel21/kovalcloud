import { AsyncLocalStorage } from 'async_hooks';

/**
 * Restaurante al que se le carga el consumo de IA de la operación en curso. Quien llama a Gemini lo
 * fija con withAiUsageContext y el registro de tokens lo lee sin cambiar las firmas del servicio.
 */
const storage = new AsyncLocalStorage<{ restaurantId?: string | null }>();

export function withAiUsageContext<T>(context: { restaurantId?: string | null }, run: () => Promise<T>): Promise<T> {
  return storage.run(context, run);
}

export const currentAiUsageContext = () => storage.getStore() ?? {};
