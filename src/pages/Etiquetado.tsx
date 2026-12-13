import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Printer, Search, Tag } from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { AyudaContextual } from '@/components/AyudaContextual';
import { construirEtiquetaAlimentaria, htmlEtiquetaAlimentaria } from '@/lib/services/etiquetadoService';
import type { EtiquetaAlimentaria } from '@/lib/services/etiquetadoService';
import { recetaService } from '@/lib/services/recetaService';
import type { Receta } from '@/lib/services/recetaService';
import { stockService } from '@/services/stockService';
import type { ProductoTerminado } from '@/db/schema';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const num = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });

type TamanoEtiqueta = 'grande' | 'mediano' | 'pequeno';
const TAMANOS: Record<TamanoEtiqueta, { etiqueta: string; descripcion: string }> = {
  grande: { etiqueta: 'Grande', descripcion: '100 × 150 mm' },
  mediano: { etiqueta: 'Mediana', descripcion: '80 × 110 mm' },
  pequeno: { etiqueta: 'Pequeña', descripcion: '60 × 80 mm' },
};

export default function Etiquetado() {
  const [productos, setProductos] = useState<ProductoTerminado[]>([]);
  const [recetas, setRecetas] = useState<Receta[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [productoId, setProductoId] = useState('');
  const [recetaId, setRecetaId] = useState('');
  const [cantidadNeta, setCantidadNeta] = useState('');
  const [origen, setOrigen] = useState('');
  const [ean, setEan] = useState('');
  const [tamano, setTamano] = useState<TamanoEtiqueta>('grande');
  const [etiqueta, setEtiqueta] = useState<EtiquetaAlimentaria | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | undefined>(undefined);
  const [cargando, setCargando] = useState(true);
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [p, r] = await Promise.all([stockService.listarProductosTerminados(), recetaService.listarRecetas()]);
      setProductos(p); setRecetas(r);
      if (p.length && !productoId) setProductoId(p[0].id);
      if (r.length && !recetaId) setRecetaId(r[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar productos y recetas.');
    } finally { setCargando(false); }
  }, [productoId, recetaId]);

  useEffect(() => { void cargar(); }, [cargar]);

  const generar = useCallback(async () => {
    setGenerando(true); setError('');
    try {
      const e = await construirEtiquetaAlimentaria({
        productoTerminadoId: productoId || undefined,
        recetaId: recetaId || undefined,
        cantidadNeta: cantidadNeta.trim() || undefined,
        origen: origen.trim() || undefined,
        ean: ean.trim() || undefined,
      });
      setEtiqueta(e);
      if (e.codigoInterno) {
        try { setQrDataUrl(await QRCode.toDataURL(e.codigoInterno, { width: 320, margin: 1 })); }
        catch { setQrDataUrl(undefined); }
      } else setQrDataUrl(undefined);
    } catch (err) {
      setEtiqueta(null);
      setError(err instanceof Error ? err.message : 'No se pudo generar la etiqueta alimentaria.');
    } finally { setGenerando(false); }
  }, [productoId, recetaId, cantidadNeta, origen, ean]);

  useEffect(() => { void generar(); }, [generar]);

  const productosVisibles = useMemo(() => {
    const filtro = normalizar(busqueda.trim());
    return productos.filter(p => normalizar([p.nombre, p.numeroLote, p.codigoInterno ?? ''].join(' ')).includes(filtro));
  }, [productos, busqueda]);

  function imprimir() {
    if (!etiqueta) return;
    const ventana = window.open('', '_blank', 'width=900,height=700');
    if (!ventana) return;
    ventana.document.write(htmlEtiquetaAlimentaria(etiqueta, qrDataUrl, tamano));
    ventana.document.close();
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Tag className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Etiquetado alimentario</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Generador de etiquetas alimentarias desde la información disponible, con declaración nutricional según el Reglamento (UE) 1169/2011 y vista previa antes de imprimir.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <AyudaContextual titulo="Etiquetado alimentario" ruta="/ayuda" ancla="etiquetado">
            <p>La etiqueta se construye desde la receta maestra y la foto histórica de la elaboración: ingredientes ordenados por peso, alérgenos destacados, cantidad neta, fechas, lote, conservación, operador y tabla nutricional.</p>
            <p className="mt-2">Una etiqueta generada nunca se presenta como legalmente validada sin revisión técnica.</p>
          </AyudaContextual>
          <Button className="rounded-xl" onClick={imprimir} disabled={!etiqueta || generando}>
            <Printer className="mr-2 size-4" />Imprimir etiqueta
          </Button>
        </div>
      </header>

      <p role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span><strong>Revisión técnica obligatoria:</strong> la etiqueta generada no está legalmente validada. Revisa los datos a revisar, las excepciones aplicables y la información obligatoria antes de imprimirla.</span>
      </p>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Datos de la etiqueta</CardTitle>
            <CardDescription>Elige el producto terminado (prioritario) o la receta maestra y completa los datos del envase.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input className="rounded-xl pl-9" aria-label="Buscar productos terminados" placeholder="Buscar producto o lote…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </div>
            <label className="block space-y-1 text-sm font-medium">Producto terminado
              <select className={SELECT} value={productoId} onChange={e => setProductoId(e.target.value)}>
                <option value="">Sin lote (usar receta)</option>
                {productosVisibles.map(p => <option key={p.id} value={p.id}>{p.nombre} · Lote {p.numeroLote}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm font-medium">Receta maestra
              <select className={SELECT} value={recetaId} onChange={e => setRecetaId(e.target.value)}>
                <option value="">Selecciona…</option>
                {recetas.map(r => <option key={r.id} value={r.id}>{r.codigo} · {r.nombre} (v{r.version})</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm font-medium">Cantidad neta
              <Input className="rounded-xl" value={cantidadNeta} onChange={e => setCantidadNeta(e.target.value)} placeholder="Ej.: 500 g" />
            </label>
            <label className="block space-y-1 text-sm font-medium">Origen o procedencia (cuando sea obligatorio)
              <Input className="rounded-xl" value={origen} onChange={e => setOrigen(e.target.value)} placeholder="Ej.: España" />
            </label>
            <label className="block space-y-1 text-sm font-medium">Código de barras (EAN)
              <Input className="rounded-xl" value={ean} onChange={e => setEan(e.target.value)} placeholder="EAN del envase comercial" />
            </label>
            <label className="block space-y-1 text-sm font-medium">Tamaño de etiqueta
              <select className={SELECT} value={tamano} onChange={e => setTamano(e.target.value as TamanoEtiqueta)}>
                {Object.entries(TAMANOS).map(([id, t]) => <option key={id} value={id}>{t.etiqueta} — {t.descripcion}</option>)}
              </select>
            </label>
            <Button variant="outline" className="w-full rounded-xl" onClick={() => void generar()} disabled={generando}>
              {generando ? 'Generando…' : 'Regenerar vista previa'}
            </Button>
            {cargando && <p role="status" className="text-sm text-muted-foreground">Cargando productos y recetas…</p>}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Vista previa de la etiqueta</CardTitle>
            <CardDescription>
              {etiqueta ? `Fuente: ${etiqueta.fuente}` : 'Sin etiqueta generada todavía.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {generando ? <p role="status" className="text-sm text-muted-foreground">Generando etiqueta…</p>
              : !etiqueta ? <p className="text-sm text-muted-foreground">Selecciona un producto terminado o una receta maestra.</p>
              : (
                <div className="space-y-4">
                  <div className="rounded-xl border-2 border-dashed border-primary/40 bg-white p-4 text-sm leading-relaxed shadow-sm">
                    <p className="mb-2 rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">{etiqueta.avisoLegal}</p>
                    <h2 className="text-lg font-bold">{etiqueta.denominacionLegal ?? etiqueta.denominacion}</h2>
                    <p className="mt-2"><strong>Ingredientes:</strong> {etiqueta.listaIngredientesTexto.split('**').map((parte, i) => i % 2 === 1 ? <strong key={i}>{parte}</strong> : <span key={i}>{parte}</span>)}</p>
                    {etiqueta.alergenosTrazas.length > 0 && <p><strong>Puede contener trazas de:</strong> {etiqueta.alergenosTrazas.join(', ')}.</p>}
                    {etiqueta.alergenosContaminacion.length > 0 && <p><strong>Riesgo de contaminación cruzada:</strong> {etiqueta.alergenosContaminacion.join(', ')}.</p>}
                    {etiqueta.cantidadNeta && <p><strong>Cantidad neta:</strong> {etiqueta.cantidadNeta}</p>}
                    <p><strong>{etiqueta.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Caducidad'}:</strong> {etiqueta.fechaEtiqueta ? etiqueta.fechaEtiqueta.split('-').reverse().join('/') : 'sin asignar (requiere criterio documentado)'}</p>
                    {etiqueta.lote && <p><strong>Lote:</strong> {etiqueta.lote}</p>}
                    {etiqueta.condicionesConservacion && <p><strong>Conservación:</strong> {etiqueta.condicionesConservacion}</p>}
                    {etiqueta.instruccionesUtilizacion && <p><strong>Instrucciones de utilización:</strong> {etiqueta.instruccionesUtilizacion}</p>}
                    <p><strong>Operador alimentario:</strong> {etiqueta.operador}</p>
                    {etiqueta.origen && <p><strong>Origen:</strong> {etiqueta.origen}</p>}
                    <div className="mt-3 overflow-hidden rounded-lg border">
                      <table className="w-full text-sm">
                        <thead><tr className="bg-muted"><th className="px-2 py-1 text-left">Declaración nutricional</th><th className="px-2 py-1 text-right">por 100 g/ml</th></tr></thead>
                        <tbody>
                          {etiqueta.nutricional.map((n, i) => (
                            <tr key={i} className={n.obligatorio ? '' : 'text-muted-foreground italic'}>
                              <td className="border-t px-2 py-1">{n.nombre}{n.obligatorio ? '' : ' (voluntario)'}</td>
                              <td className="border-t px-2 py-1 text-right tabular-nums">{n.valor !== undefined ? `${num.format(n.valor)} ${n.unidad}` : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-3 flex items-start gap-3">
                      {qrDataUrl && <img src={qrDataUrl} alt="Código QR de la etiqueta" className="size-20 rounded-lg border bg-white p-1" />}
                      <div className="text-xs text-muted-foreground">
                        {etiqueta.codigoInterno && <p>Cód. interno: {etiqueta.codigoInterno}</p>}
                        {etiqueta.ean && <p>EAN: {etiqueta.ean}</p>}
                        <p>Fuente: {etiqueta.fuente}</p>
                      </div>
                    </div>
                  </div>

                  {etiqueta.faltantes.length > 0 && (
                    <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                      <p className="font-semibold">Datos a revisar antes de imprimir</p>
                      <ul className="mt-1 list-disc pl-5">
                        {etiqueta.faltantes.map((f, i) => <li key={i}>{f}</li>)}
                      </ul>
                    </div>
                  )}
                  {etiqueta.excepciones.length > 0 && (
                    <div className="rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900">
                      <p className="font-semibold">Excepciones aplicables identificadas</p>
                      <ul className="mt-1 list-disc pl-5">
                        {etiqueta.excepciones.map((f, i) => <li key={i}>{f}</li>)}
                      </ul>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline" className="rounded-lg">Obligatorio: denominación, ingredientes, alérgenos, cantidad neta, fecha, lote, operador y nutrición</Badge>
                    <Badge variant="outline" className="rounded-lg">Voluntario: nutrientes adicionales en cursiva</Badge>
                  </div>
                </div>
              )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
