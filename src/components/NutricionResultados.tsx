import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { NUTRIENTES, formatearNutriente, redondearNutriente } from '@/lib/nutricion';
import type { Nutriente } from '@/lib/nutricion';
import type { ResultadoNutricional } from '@/lib/services/nutricionService';
import { cn } from '@/lib/utils';

const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });

function TablaValores({ titulo, valores, desconocidos }: {
  titulo: string;
  valores?: Partial<Record<Nutriente, number>>;
  desconocidos?: Nutriente[];
}) {
  if (!valores) return null;
  const filas = NUTRIENTES.filter(([clave]) => valores[clave] !== undefined || desconocidos?.includes(clave));
  if (!filas.length) return null;
  return (
    <div className="overflow-hidden rounded-xl border">
      <p className="border-b bg-muted/40 px-3 py-2 text-sm font-semibold">{titulo}</p>
      <div className="table-responsive">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-3 py-2 font-medium">Nutriente</th>
              <th className="px-3 py-2 text-right font-medium">Cantidad</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(([clave, etiqueta, unidad]) => {
              const valor = valores[clave];
              return (
                <tr key={clave} className="border-b last:border-0">
                  <td className="px-3 py-1.5">{etiqueta}</td>
                  <td className={cn('px-3 py-1.5 text-right tabular-nums', valor === undefined && 'text-amber-700')}>
                    {valor === undefined ? 'No disponible' : `${formatearNutriente(clave, valor)} ${unidad}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Muestra el resultado del motor de cálculo con todas las expresiones pedidas. */
export function NutricionResultados({ resultado }: { resultado: ResultadoNutricional }) {
  const { totales, por100g, por100ml, porRacion, porUnidad, porEnvase, desconocidos } = resultado;
  return (
    <div className="space-y-4">
      {resultado.bloqueantes.length > 0 && (
        <div role="alert" className="space-y-1 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4 shrink-0" aria-hidden="true" /> Información nutricional incompleta</p>
          {resultado.bloqueantes.map((b, i) => <p key={i}>{b}</p>)}
        </div>
      )}
      {resultado.advertencias.length > 0 && (
        <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4 shrink-0" aria-hidden="true" /> Advertencias</p>
          {resultado.advertencias.map((a, i) => <p key={i}>{a}</p>)}
        </div>
      )}
      {resultado.completa && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          Cálculo completo: todos los ingredientes tienen composición y no se han detectado bloqueantes.
        </p>
      )}

      <div className="grid gap-2 text-sm sm:grid-cols-3">
        <div className="rounded-xl border bg-muted/25 p-3">
          <p className="text-xs text-muted-foreground">Peso neto comestible</p>
          <p className="mt-0.5 font-semibold tabular-nums">{numero.format(resultado.pesoNetoGramos)} g</p>
        </div>
        <div className="rounded-xl border bg-muted/25 p-3">
          <p className="text-xs text-muted-foreground">Peso final real</p>
          <p className="mt-0.5 font-semibold tabular-nums">{numero.format(resultado.pesoFinal)} {resultado.unidadFinal}</p>
        </div>
        <div className="rounded-xl border bg-muted/25 p-3">
          <p className="text-xs text-muted-foreground">Rendimiento</p>
          <p className="mt-0.5 font-semibold tabular-nums">{resultado.rendimiento !== undefined ? `${numero.format(resultado.rendimiento * 100)} %` : '—'}</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TablaValores titulo="Por 100 g" valores={por100g} desconocidos={desconocidos} />
        {por100ml
          ? <TablaValores titulo="Por 100 ml" valores={por100ml} desconocidos={desconocidos} />
          : <p className="flex items-start gap-2 rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>Por 100 ml no disponible: no consta una densidad válida del producto final. No se convierte entre gramos y mililitros sin densidad.</span>
            </p>}
        <TablaValores titulo="Por ración" valores={porRacion} desconocidos={desconocidos} />
        <TablaValores titulo="Por unidad" valores={porUnidad} desconocidos={desconocidos} />
        <TablaValores titulo="Por envase (elaboración completa)" valores={porEnvase ?? totales} desconocidos={desconocidos} />
        <TablaValores titulo="Elaboración completa (totales)" valores={totales} desconocidos={desconocidos} />
      </div>

      {(resultado.vitaminas.length > 0 || resultado.minerales.length > 0 || resultado.otrosComponentes.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-3">
          {[
            ['Vitaminas', resultado.vitaminas],
            ['Minerales', resultado.minerales],
            ['Otros componentes', resultado.otrosComponentes],
          ].map(([titulo, lista]) => (
            <div key={titulo as string} className="overflow-hidden rounded-xl border">
              <p className="border-b bg-muted/40 px-3 py-2 text-sm font-semibold">{titulo as string}</p>
              <ul className="divide-y text-sm">
                {(lista as { nombre: string; cantidad: number; unidad: string }[]).map(c => (
                  <li key={`${c.nombre}-${c.unidad}`} className="flex items-center justify-between px-3 py-1.5">
                    <span>{c.nombre}</span>
                    <span className="tabular-nums">{numero.format(c.cantidad)} {c.unidad}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {resultado.ingredientes.length > 0 && (
        <div className="overflow-hidden rounded-xl border">
          <p className="border-b bg-muted/40 px-3 py-2 text-sm font-semibold">Aporte por ingrediente</p>
          <div className="table-responsive">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Ingrediente</th>
                  <th className="px-3 py-2 font-medium">Cantidad</th>
                  <th className="px-3 py-2 font-medium">Energía (kcal)</th>
                  <th className="px-3 py-2 font-medium">Proteínas (g)</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {resultado.ingredientes.map((ing, i) => (
                  <tr key={`${ing.materiaPrimaId}-${i}`} className="border-b last:border-0">
                    <td className="px-3 py-1.5 font-medium">{ing.nombre}</td>
                    <td className="px-3 py-1.5 tabular-nums">{numero.format(ing.cantidadBruta)} {ing.unidad}</td>
                    <td className="px-3 py-1.5 tabular-nums">{ing.aporte.energiaKcal !== undefined ? formatearNutriente('energiaKcal', ing.aporte.energiaKcal) : '—'}</td>
                    <td className="px-3 py-1.5 tabular-nums">{ing.aporte.proteinas !== undefined ? formatearNutriente('proteinas', ing.aporte.proteinas) : '—'}</td>
                    <td className="px-3 py-1.5">
                      {ing.sinComposicion
                        ? <span className="text-red-700">Sin composición</span>
                        : ing.desconocidos.length
                          ? <span className="text-amber-700">Incompleto ({ing.desconocidos.length} sin declarar)</span>
                          : <span className="text-emerald-700">Completo</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Cálculos internos con precisión completa; el redondeo se aplica solo al presentar. La energía se calcula con los factores del Anexo XIV del Reglamento (UE) 1169/2011 cuando faltan los valores declarados. La sal se obtiene del sodio (× 2,5) solo cuando no se ha sumado directamente.
      </p>
    </div>
  );
}

/** Exporta el resultado a filas planas para CSV/Excel (valores redondeados de presentación). */
export function filasExportacionNutricional(resultado: ResultadoNutricional): Record<string, string | number>[] {
  const expresiones: Array<[string, Partial<Record<Nutriente, number>> | undefined]> = [
    ['Por 100 g', resultado.por100g],
    ['Por 100 ml', resultado.por100ml],
    ['Por ración', resultado.porRacion],
    ['Por unidad', resultado.porUnidad],
    ['Por envase', resultado.porEnvase],
    ['Elaboración completa', resultado.totales],
  ];
  const filas: Record<string, string | number>[] = [];
  for (const [expresion, valores] of expresiones) {
    if (!valores) continue;
    for (const [clave, etiqueta, unidad] of NUTRIENTES) {
      const valor = valores[clave];
      filas.push({
        Expresión: expresion,
        Nutriente: etiqueta,
        Unidad: unidad,
        Cantidad: valor === undefined ? 'No disponible' : redondearNutriente(clave, valor),
      });
    }
  }
  for (const c of [...resultado.vitaminas, ...resultado.minerales, ...resultado.otrosComponentes]) {
    filas.push({ Expresión: 'Elaboración completa', Nutriente: c.nombre, Unidad: c.unidad, Cantidad: Math.round(c.cantidad * 100) / 100 });
  }
  return filas;
}
