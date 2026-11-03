// Visor de los 6 bloques numerados de migraciones SQL y el README para Supabase
import React, { useState } from 'react';
import { Check, Copy, Database, FileText, X } from 'lucide-react';
import { BLOQUES_MIGRACIONES_SQL, CONTENIDO_README } from '../data/sqlMigrations';

interface SqlMigrationsModalProps {
  abierto: boolean;
  onCerrar: () => void;
}

export const SqlMigrationsModal: React.FC<SqlMigrationsModalProps> = ({
  abierto,
  onCerrar,
}) => {
  const [tabSeleccionado, setTabSeleccionado] = useState<string>('01');
  const [copiado, setCopiado] = useState(false);

  if (!abierto) return null;

  const bloqueActual = BLOQUES_MIGRACIONES_SQL.find((b) => b.numero === tabSeleccionado);

  const copiarTexto = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Ignorar si clipboard no está disponible
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-modal-sql"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
    >
      <div className="bg-white w-full max-w-5xl rounded-2xl border border-stone-200 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="px-5 py-4 bg-stone-900 text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <h2 id="titulo-modal-sql" className="text-base sm:text-lg font-bold">
                Migraciones SQL Numeradas (Supabase) y Guía README
              </h2>
              <p className="text-xs text-stone-400">
                Pega estos 6 bloques en orden dentro del SQL Editor de Supabase (`supabase/migrations/`)
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar visor SQL"
            onClick={onCerrar}
            className="min-h-[44px] min-w-[44px] rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pestañas de bloques SQL + README */}
        <div className="px-4 py-2.5 bg-stone-100 border-b border-stone-200 flex flex-wrap items-center gap-1.5">
          {BLOQUES_MIGRACIONES_SQL.map((b) => (
            <button
              key={b.numero}
              type="button"
              onClick={() => setTabSeleccionado(b.numero)}
              className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer ${
                tabSeleccionado === b.numero
                  ? 'bg-stone-900 text-white'
                  : 'bg-white text-stone-700 hover:bg-stone-200 border border-stone-200'
              }`}
            >
              Bloque {b.numero}: {b.archivo}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setTabSeleccionado('README')}
            className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              tabSeleccionado === 'README'
                ? 'bg-amber-700 text-white'
                : 'bg-white text-stone-800 hover:bg-stone-200 border border-stone-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>README.md (Conexión y Roles)</span>
          </button>
        </div>

        {/* Contenido del bloque seleccionado */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3 bg-stone-50">
          {tabSeleccionado === 'README' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    Guía de Conexión a Supabase y Prueba de Roles (`/README.md`)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => copiarTexto(CONTENIDO_README)}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-stone-900 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiado ? 'Copiado' : 'Copiar README'}</span>
                </button>
              </div>
              <pre className="p-4 rounded-xl bg-stone-950 text-stone-100 font-mono text-xs overflow-x-auto leading-relaxed whitespace-pre-wrap">
                {CONTENIDO_README}
              </pre>
            </div>
          ) : bloqueActual ? (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white p-3.5 rounded-xl border border-stone-200">
                <div>
                  <div className="text-xs font-mono text-amber-800 font-semibold">
                    MIGRACIÓN #{bloqueActual.numero} · /supabase/migrations/{bloqueActual.archivo}
                  </div>
                  <h3 className="text-sm font-bold text-stone-900">{bloqueActual.titulo}</h3>
                  <p className="text-xs text-stone-600 mt-0.5">{bloqueActual.resumen}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copiarTexto(bloqueActual.sql)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiado ? 'SQL Copiado' : `Copiar Bloque ${bloqueActual.numero}`}</span>
                </button>
              </div>

              <pre className="p-4 rounded-xl bg-stone-950 text-stone-100 font-mono text-xs overflow-x-auto leading-relaxed">
                {bloqueActual.sql}
              </pre>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
