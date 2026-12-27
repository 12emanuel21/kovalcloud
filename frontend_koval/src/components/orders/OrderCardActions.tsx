'use client';

import React from 'react';
import PrepareActions from '@/components/orders/PrepareActions';
import DeliveryFeeActions, { type DeliveryFeeBranch } from '@/components/orders/DeliveryFeeActions';
import { useCan } from '@/hooks/usePermission';

/** Campos del pedido que usa la botonera (el tablero tiene el tipo completo) */
interface ActionsOrder {
  id: string;
  status: string;
  orderType?: string;
  branchId?: string | null;
  driverName?: string | null;
}

interface OrderCardActionsProps {
  order: ActionsOrder;
  busy: boolean;
  feePending: boolean;
  showFeeActions: boolean;
  feeOptions: { presets: number[]; branches: DeliveryFeeBranch[] };
  feeError: { orderId: string; text: string } | null;
  onEditFee: () => void;
  onCancelEditFee: () => void;
  onSetFee: (fee: number, branchId?: string) => void;
  onPrepare: (minutes?: number) => void;
  onReject: () => void;
  onDeliver: () => void;
  onOpenDispatch: () => void;
  onArchive: () => void;
}

const NO_MANAGE = 'Tu perfil no puede gestionar pedidos';

/** Botones de acción de la tarjeta del Kanban, según los permisos del perfil (orders.manage / orders.cancel) */
export default function OrderCardActions({
  order,
  busy: isUpdating,
  feePending,
  showFeeActions,
  feeOptions,
  feeError,
  onEditFee,
  onCancelEditFee,
  onSetFee,
  onPrepare,
  onReject,
  onDeliver,
  onOpenDispatch,
  onArchive,
}: OrderCardActionsProps) {
  const can = useCan();
  const canManage = can('orders.manage');
  const canCancel = can('orders.cancel');
  const isDeliveryOrder = order.orderType === 'DELIVERY';

  return (
    <div className="pt-2 border-t border-slate-700/70">
      {/* Domicilio: el local lo define aquí (botones rápidos) antes de mandar a cocina */}
      {showFeeActions && canManage && (
        <div className="mb-3 space-y-2 rounded-lg border border-amber-400/40 bg-amber-400/5 p-2.5">
          <p className="text-xs font-bold text-amber-300">🛵 ¿Cuánto vale el domicilio?</p>
          <DeliveryFeeActions
            presets={feeOptions.presets}
            branches={feeOptions.branches}
            currentBranchId={order.branchId}
            busy={isUpdating}
            onSubmit={onSetFee}
            onCancel={feePending ? undefined : onCancelEditFee}
          />
          {feeError?.orderId === order.id && (
            <p role="alert" className="text-xs text-rose-300">
              {feeError.text}
            </p>
          )}
        </div>
      )}
      {isDeliveryOrder && order.status === 'PENDING' && !showFeeActions && canManage && (
        <button
          type="button"
          onClick={onEditFee}
          className="mb-2 min-h-11 w-full rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 transition hover:border-slate-500 hover:text-white"
        >
          Cambiar valor del domicilio
        </button>
      )}
      {order.status === 'PENDING' && (
        <PrepareActions
          busy={isUpdating}
          canPrepare={canManage}
          canReject={canCancel}
          onPrepare={onPrepare}
          onReject={onReject}
        />
      )}

      {order.status === 'PREPARING' && (
        <button
          type="button"
          disabled={isUpdating || !canManage}
          title={canManage ? undefined : NO_MANAGE}
          onClick={isDeliveryOrder ? onOpenDispatch : onDeliver}
          className="w-full min-h-11 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-4 rounded-lg text-sm transition shadow-md shadow-emerald-900/40 flex items-center justify-center gap-2 cursor-pointer active:scale-98"
        >
          {isUpdating ? (
            <>
              <svg className="animate-spin h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
              </svg>
              <span>Despachando...</span>
            </>
          ) : (
            <>
              <span>🛵 Despachar Pedido</span>
            </>
          )}
        </button>
      )}

      {(order.status === 'DELIVERED' || (order.status as string) === 'READY') && (
        <div className="space-y-2">
          <div className="w-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold py-2 px-3 rounded-lg text-xs text-center flex items-center justify-center gap-1.5">
            <span>{order.driverName ? `✓ En camino con ${order.driverName}` : '✓ Pedido Despachado'}</span>
          </div>
          <button
            type="button"
            disabled={isUpdating || !canManage}
            onClick={onArchive}
            title={
              canManage
                ? 'Saca el pedido del tablero. Sigue en el historial y en el reporte de Excel.'
                : NO_MANAGE
            }
            className="w-full min-h-11 border border-slate-600 hover:border-slate-400 hover:bg-slate-800 disabled:opacity-50 text-slate-200 font-bold px-3 rounded-lg text-sm transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {isUpdating ? 'Archivando...' : '📦 Entregado / Archivar'}
          </button>
        </div>
      )}
    </div>
  );
}
