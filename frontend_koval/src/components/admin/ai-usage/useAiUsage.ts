'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { API_URL, apiErrorMessage, authHeaders } from '@/lib/admin/api';

export interface UsageTotals {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  costCop: number;
}

export interface AiUsageRow {
  restaurantId: string;
  name: string;
  slug: string;
  estimatedDailyOrders: number | null;
  declaredTableCount: number | null;
  activeTables: number;
  month: UsageTotals;
  last30Days: UsageTotals;
  orders30Days: number;
  avgCostPerOrderUsd: number | null;
  avgCostPerOrderCop: number | null;
  projectedMonthlyUsd: number;
  projectedMonthlyCop: number;
  projectionBasis: 'ESTIMATED_DAILY_ORDERS' | 'LAST_30_DAYS';
}

/** GET /admin/ai-usage */
export interface AiUsageReport {
  usdCopRate: number;
  monthStart: string;
  rows: AiUsageRow[];
  totals: { month: UsageTotals; last30Days: UsageTotals; orders30Days: number };
  platformAvgCostPerOrderUsd: number | null;
  unattributed: UsageTotals;
  /** USD por mensaje de marketing con la API oficial de Meta (Baileys = $0) */
  metaMarketingMessageUsd?: number;
}

const LOAD_ERROR = 'No se pudo cargar el consumo de IA';

/** GET /admin/ai-usage: carga al abrir y recarga manual */
export function useAiUsage() {
  const { token } = useAuth();
  const [report, setReport] = useState<AiUsageReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/ai-usage`, { cache: 'no-store', headers: authHeaders(token) });
      if (!res.ok) throw new Error(await apiErrorMessage(res, LOAD_ERROR));
      setReport(await res.json());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : LOAD_ERROR);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetch(`${API_URL}/admin/ai-usage`, { cache: 'no-store', headers: authHeaders(token) })
      .then(async (res) => {
        if (!res.ok) throw new Error(await apiErrorMessage(res, LOAD_ERROR));
        return res.json() as Promise<AiUsageReport>;
      })
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : LOAD_ERROR);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return { report, error, loading, load };
}
