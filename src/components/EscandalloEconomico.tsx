import { AlertTriangle, Calculator, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Escandallo } from '@/lib/escandallo';
import { etiquetaMetodo } from '@/lib/escandallo';

const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const moneda = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const porcentaje = (v?: number) => (v === undefined ? '—' : `${numero.format(v * 100)} %`);
const importe = (v?: number) => (v === undefined ? '—' : moneda.format(v));

function FilaConcepto({ etiqueta, valor, detalle, destacado }: {
  etiqueta: string; valor?: number; detalle?: string; destacado?: boolean;
}) {
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-2 rounded-lg px-3 py-2 ${destacado ? 'bg-primary/10' : 'bg-muted/30'}`}>
      <p className="text-sm">
        <span className={destacado ? 'font-semibold' : 'font-medium'}>{etiqueta}</span>
        {detalle && <span className="ml-2 text-xs text-muted-foreground">{detalle}</span>}
      </p>
      <p className={`tabular-nums ${destacado ? 'font-bold' : 'font-semibold'}`}>{importe(valor)}</p>
    </div>
  );
}

/**
 * Desglose del escandallo económico (módulo 23): precio unitario y método de
 * cada materia prima, coste por ingrediente y de subrecetas, mermas, mano de
 * obra, energía, envases, otros costes, coste total, coste por kg/unidad/
 * ración, precio de venta con IVA, beneficio, margen sobre ventas, recargo
 * sobre costes y rentabilidad.
 */
export function EscandalloEconomico({ escandallo, historico }: { escandallo: Escandallo; historico?: boolean }) {
  const e = escandallo;
  return (
    <div className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Calculator className="size-4 text-primary" aria-hidden="true" />
          Escandallo económico {historico ? '(histórico de la elaboración)' : '(vigente)'}
        </p>
        {e.completo
          ? <Badge className="rounded-full bg-emerald-100 text-emerald-900 hover:bg-emerald-100"><CheckCircle2 className="mr-1 size-3.5" />Completo</Badge>
          : <Badge variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-amber-900"><AlertTriangle className="mr-1 size-3.5" />Incompleto</Badge>}
        <span className="text-xs text-muted-foreground">
          Método global: {etiquetaMetodo(e.metodoGlobal)} · Calculado el {new Date(e.calculadoEn).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>

      <div className="table-responsive rounded-xl border">
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead>Materia prima final</TableHead>
              <TableHead>Cantidad</TableHead>
              <TableHead>Precio unitario</TableHead>
              <TableHead>Método / fuente</TableHead>
              <TableHead>Coste</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {e.lineas.map((l, i) => (
              <TableRow key={i}>
                <TableCell className="min-w-40">
                  <p className="font-medium">{l.nombre}</p>
                  {l.ruta.length > 1 && <p className="text-xs text-muted-foreground">vía {l.ruta.join(' → ')}</p>}
                </TableCell>
                <TableCell className="tabular-nums">
                  {numero.format(l.cantidad)} {l.unidad}
                  {l.cantidadPrecio !== undefined && l.unidadPrecio && l.unidadPrecio !== l.unidad && (
                    <p className="text-xs text-muted-foreground">= {numero.format(l.cantidadPrecio)} {l.unidadPrecio}</p>
                  )}
                </TableCell>
                <TableCell className="tabular-nums">
                  {l.precioUnitario !== undefined ? `${moneda.format(l.precioUnitario)}${l.unidadPrecio ? ` / ${l.unidadPrecio}` : ''}` : '—'}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {l.metodo ? <span className="font-medium text-foreground">{etiquetaMetodo(l.metodo)}</span> : '—'}
                  {l.fuentePrecio && <p>{l.fuentePrecio}</p>}
                </TableCell>
                <TableCell className="tabular-nums font-medium">{importe(l.coste)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {e.costeSubrecetas.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">Coste de las subrecetas (incluido en materias primas, sin duplicar)</p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {e.costeSubrecetas.map(s => (
              <li key={s.recetaId}>
                {s.codigo && <span className="mr-1 font-mono text-xs text-primary">{s.codigo}</span>}
                <span className="font-medium text-foreground">{s.nombre}</span>: {numero.format(s.cantidad)} {s.unidad} → {importe(s.costeMateriasPrimas)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-1.5">
        <FilaConcepto etiqueta="Coste de materias primas" valor={e.costeMateriasPrimas} detalle="incluye las mermas" destacado />
        <FilaConcepto etiqueta="Coste imputable a mermas" valor={e.costeMermas} detalle="parte del coste de materias primas; no se suma de nuevo" />
        <FilaConcepto etiqueta="Coste de mano de obra" valor={e.costeManoObra} />
        <FilaConcepto etiqueta="Coste energético" valor={e.costeEnergetico} />
        <FilaConcepto etiqueta="Coste de envases" valor={e.costeEnvases} />
        <FilaConcepto etiqueta="Otros costes directos" valor={e.otrosDirectos} />
        <FilaConcepto etiqueta="Otros costes indirectos" valor={e.otrosIndirectos} />
        <FilaConcepto etiqueta="Coste total de elaboración" valor={e.costeTotal} destacado />
      </div>

      <div className="grid gap-2 text-sm sm:grid-cols-3">
        <div className="rounded-lg bg-muted/40 p-2.5">
          <p className="text-xs text-muted-foreground">Coste por kilogramo</p>
          <p className="font-semibold tabular-nums">{importe(e.costePorKg)}</p>
        </div>
        <div className="rounded-lg bg-muted/40 p-2.5">
          <p className="text-xs text-muted-foreground">Coste por unidad vendible{e.unidadesVendibles !== undefined ? ` (${numero.format(e.unidadesVendibles)} uds.)` : ''}</p>
          <p className="font-semibold tabular-nums">{importe(e.costePorUnidad)}</p>
        </div>
        <div className="rounded-lg bg-muted/40 p-2.5">
          <p className="text-xs text-muted-foreground">Coste por ración{e.raciones !== undefined ? ` (${numero.format(e.raciones)} rac.)` : ''}</p>
          <p className="font-semibold tabular-nums">{importe(e.costePorRacion)}</p>
        </div>
      </div>

      {e.precioVentaSinIva !== undefined ? (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">Precio de venta, beneficio y rentabilidad</p>
          <div className="grid gap-1.5">
            <FilaConcepto etiqueta="Precio de venta sin IVA (por unidad)" valor={e.precioVentaSinIva} />
            <FilaConcepto
              etiqueta={`IVA (${e.ivaPorcentaje !== undefined ? `${numero.format(e.ivaPorcentaje)} %` : 'sin tipo registrado'})`}
              valor={e.importeIva}
              detalle={e.precioVentaConIva !== undefined ? `Precio con IVA: ${moneda.format(e.precioVentaConIva)} / unidad` : undefined}
            />
            <FilaConcepto etiqueta="Ingreso total sin IVA" valor={e.ingresoTotalSinIva} />
            <FilaConcepto etiqueta="Beneficio estimado" valor={e.beneficioEstimado} destacado />
          </div>
          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <div className="rounded-lg bg-muted/40 p-2.5">
              <p className="text-xs text-muted-foreground">Margen sobre ventas (beneficio ÷ ingreso sin IVA)</p>
              <p className="font-semibold tabular-nums">{porcentaje(e.margenSobreVentas)}</p>
            </div>
            <div className="rounded-lg bg-muted/40 p-2.5">
              <p className="text-xs text-muted-foreground">Recargo sobre costes (beneficio ÷ coste total)</p>
              <p className="font-semibold tabular-nums">{porcentaje(e.recargoSobreCostes)}</p>
            </div>
            <div className="rounded-lg bg-muted/40 p-2.5">
              <p className="text-xs text-muted-foreground">Rentabilidad sobre el coste total</p>
              <p className="font-semibold tabular-nums">{porcentaje(e.rentabilidad)}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            El margen sobre ventas y el recargo sobre costes no son el mismo porcentaje: el primero se calcula sobre el ingreso sin IVA y el segundo sobre el coste total. El IVA no forma parte del beneficio.
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Sin precio de venta registrado en la receta: no se calculan beneficio ni rentabilidad. Edita la receta para indicar el precio de venta sin IVA y el tipo de IVA.</p>
      )}

      {e.advertencias.length > 0 && (
        <div className="space-y-1 rounded-xl bg-amber-50 px-3 py-2">
          {e.advertencias.map((a, i) => (
            <p key={i} className="flex items-start gap-1.5 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{a}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
