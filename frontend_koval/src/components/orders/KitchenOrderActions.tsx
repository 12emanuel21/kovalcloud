'use client';

import React from 'react';
import { CircleCheck, Motorbike } from 'lucide-react';
import PrepareActions from '@/components/orders/PrepareActions';
import { useCan } from '@/hooks/usePermission';

const NO_MANAGE = 'Tu perfil no puede gestionar pedidos';

interface KitchenOrderActionsProps {
  isPending: boolean;
  isDelivery: boolean;
  busy: boolean;
  onPrepare: (minutes?: number) => void;
  onReject: () => void;
  onDispatch: () => void;
  onDeliver: () => void;
}

/** Acciones de una tarjeta del KDS según el permiso del perfil (orders.manage / orders.cancel) */
export default function KitchenOrderActions({
  isPending,
  isDelivery,
  busy,
  onPrepare,
  onReject,
  onDispatch,
  onDeliver,
}: KitchenOrderActionsProps) {
  const can = useCan();
  const canManage = can('orders.manage');

  if (isPending) {
    return (
      <PrepareActions
        size="lg"
        busy={busy}
        canPrepare={canManage}
        canReject={can('orders.cancel')}
        onPrepare={onPrepare}
        onReject={onReject}
      />
    );
  }

  const Icon = isDelivery ? Motorbike : CircleCheck;
  return (
    <button
      disabled={busy || !canManage}
      title={canManage ? undefined : NO_MANAGE}
      onClick={isDelivery ? onDispatch : onDeliver}
      className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg py-2.5 font-medium transition-colors"
    >
      <Icon className="h-4 w-4" />
      {isDelivery ? 'Avanzar a En Camino' : 'Entregar'}
    </button>
  );
}
