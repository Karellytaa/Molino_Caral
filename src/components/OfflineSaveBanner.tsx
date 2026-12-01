import React from 'react';
import { AlertCircle, RefreshCw, Trash2 } from 'lucide-react';

interface OfflineSaveBannerProps {
  visible: boolean;
  reintentando?: boolean;
  mensaje?: string;
  onRetry: () => void;
  onDiscard: () => void;
}

export const OfflineSaveBanner: React.FC<OfflineSaveBannerProps> = ({
  visible,
  reintentando = false,
  mensaje = 'Se conservó el formulario localmente.',
  onRetry,
  onDiscard,
}) => {
  if (!visible) return null;
  return (
    <div role="alert" className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <div className="flex gap-2">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Guardado pendiente</p>
          <p>{mensaje} Cuando vuelva la conexión podrás enviarlo.</p>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" disabled={reintentando} onClick={onRetry} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-amber-400 px-3 font-semibold hover:bg-amber-100 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${reintentando ? 'animate-spin' : ''}`} />
          Reintentar guardado
        </button>
        <button type="button" disabled={reintentando} onClick={onDiscard} className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 font-semibold hover:bg-amber-100 disabled:opacity-50">
          <Trash2 className="h-4 w-4" /> Descartar
        </button>
      </div>
    </div>
  );
};
