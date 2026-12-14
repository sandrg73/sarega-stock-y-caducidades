import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, BookOpenCheck, Camera, CheckCircle2, ChefHat, Clock3, Download, Layers,
  Pencil, Plus, Scale, Search, Snowflake, Thermometer, Trash2, UtensilsCrossed, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';
import { AyudaContextual } from '@/components/AyudaContextual';
import { NutricionResultados, filasExportacionNutricional } from '@/components/NutricionResultados';
import { EscandalloEconomico } from '@/components/EscandalloEconomico';
import { AlergenoIcono } from '@/components/AlergenoIcono';
import { exportToCSV } from '@/lib/services/csvExport';
import { GRUPOS_ALERGENOS } from '@/lib/alergenos';
import type { ArchivoMateriaPrima, MateriaPrima } from '@/db/schema';
import {
  CATEGORIAS_RECETA, calcularRecetaMaestra, escalarReceta, recetaService,
} from '@/lib/services/recetaService';
import type {
  DatosRecetaMaestra, IngredienteReceta, Receta, SubrecetaRef,
} from '@/lib/services/recetaService';
import { stockService } from '@/services/stockService';
import type { SnapshotAlergenos } from '@/lib/services/alergenoService';
import { escandalloService } from '@/lib/services/escandalloService';
import { calcularEscandallo, METODOS_PRECIO } from '@/lib/escandallo';
import type { DatosPrecios, Escandallo, MetodoPrecio } from '@/lib/escandallo';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const moneda = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const fechaCorta = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });

interface IngredienteForm {
  materiaPrimaId: string;
  cantidad: string;
  fraccionComestible: string;
  factorRetencion: string;
  fuenteRetencion: string;
}

interface SubrecetaForm {
  recetaId: string;
  cantidad: string;
  unidad: string;
  fraccionComestible: string;
  factorRetencion: string;
  fuenteRetencion: string;
}

const ingredienteVacio = (): IngredienteForm => ({ materiaPrimaId: '', cantidad: '', fraccionComestible: '', factorRetencion: '', fuenteRetencion: '' });
const subrecetaVacia = (): SubrecetaForm => ({ recetaId: '', cantidad: '', unidad: 'g', fraccionComestible: '', factorRetencion: '', fuenteRetencion: '' });

function leerArchivo(archivo: File): Promise<ArchivoMateriaPrima> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve({ nombre: archivo.name, datos: String(lector.result).split(',')[1] });
    lector.onerror = () => reject(new Error('No se pudo leer la fotografía.'));
    lector.readAsDataURL(archivo);
  });
}

function urlFoto(foto?: ArchivoMateriaPrima): string | undefined {
  if (!foto?.datos) return undefined;
  const tipo = foto.datos.startsWith('/9j/') ? 'jpeg' : foto.datos.startsWith('iVBORw0KGgo') ? 'png' : foto.datos.startsWith('UklGR') ? 'webp' : undefined;
  return tipo ? `data:image/${tipo};base64,${foto.datos}` : undefined;
}

export default function Recetas() {
  const [materias, setMaterias] = useState<MateriaPrima[]>([]);
  const [recetas, setRecetas] = useState<Receta[]>([]);
  const [datosPrecios, setDatosPrecios] = useState<DatosPrecios | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtroCategoria, setFiltroCategoria] = useState('');
  const [seleccionadaId, setSeleccionadaId] = useState('');
  const [editando, setEditando] = useState<Receta | 'nueva' | null>(null);
  const [elaborando, setElaborando] = useState(false);
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [accionConfirmacion, setAccionConfirmacion] = useState<((texto: string) => Promise<void>) | null>(null);
  const { toast } = useToast();
  const [searchParams] = useSearchParams();

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [m, r, dp] = await Promise.all([recetaService.materias(), recetaService.listarRecetas(), escandalloService.datosPrecios()]);
      setMaterias(m); setRecetas(r); setDatosPrecios(dp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las recetas maestras.');
    } finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  // Selección inicial desde el buscador global (?receta=<id>).
  useEffect(() => {
    const id = searchParams.get('receta');
    if (id && recetas.some(r => r.id === id)) setSeleccionadaId(id);
  }, [searchParams, recetas]);

  // Destino directo al escandallo económico (?seccion=escandallo): desplaza la
  // vista hasta el bloque del escandallo cuando ya hay una receta seleccionada.
  useEffect(() => {
    if (searchParams.get('seccion') !== 'escandallo' || !seleccionadaId) return;
    const destino = document.getElementById('escandallo-economico');
    destino?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [searchParams, seleccionadaId]);

  const materiasPorId = useMemo(() => new Map(materias.map(m => [m.id, m])), [materias]);
  const recetasPorId = useMemo(() => new Map(recetas.map(r => [r.id, r])), [recetas]);
  const categorias = useMemo(
    () => [...new Set(recetas.map(r => r.categoria).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'es')),
    [recetas],
  );

  const visibles = useMemo(() => {
    const termino = normalizar(busqueda.trim());
    return recetas.filter(r => {
      if (filtroCategoria && r.categoria !== filtroCategoria) return false;
      if (!termino) return true;
      return normalizar(`${r.codigo} ${r.nombre} ${r.categoria ?? ''}`).includes(termino);
    });
  }, [recetas, busqueda, filtroCategoria]);

  const seleccionada = recetas.find(r => r.id === seleccionadaId);
  const resultado = useMemo(
    () => seleccionada ? calcularRecetaMaestra(seleccionada, recetasPorId, materiasPorId) : null,
    [seleccionada, recetasPorId, materiasPorId],
  );

  // Escandallo económico vigente (módulo 23): se deriva de los precios actuales.
  const escandallo = useMemo<Escandallo | null>(() => {
    if (!seleccionada || !resultado || !datosPrecios) return null;
    return calcularEscandallo(seleccionada, resultado.resolucion, materiasPorId, datosPrecios);
  }, [seleccionada, resultado, materiasPorId, datosPrecios]);

  function pedirConfirmacion(solicitud: SolicitudConfirmacion, accion: (texto: string) => Promise<void>) {
    setConfirmacion(solicitud);
    setAccionConfirmacion(() => accion);
  }

  async function ejecutarConfirmacion(texto: string) {
    const accion = accionConfirmacion;
    setConfirmacion(null);
    setAccionConfirmacion(null);
    if (!accion) return;
    try { await accion(texto); }
    catch (e) { toast({ title: 'No se pudo completar la acción', description: e instanceof Error ? e.message : undefined, variant: 'destructive' }); }
  }

  function exportarReceta() {
    if (!resultado || !seleccionada) return;
    const filas = filasExportacionNutricional(resultado.nutricional);
    exportToCSV(filas, `receta-${seleccionada.codigo || seleccionada.nombre.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`);
  }

  const fotoUrl = urlFoto(seleccionada?.fotografia);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><ChefHat className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              Recetas maestras y subrecetas
              <AyudaContextual texto="Fórmula oficial de cada producto elaborado. Una receta puede usar otras recetas como subrecetas: la nutrición, el coste y los alérgenos se calculan desde las materias primas finales, sin duplicarlos. Las referencias circulares están bloqueadas." />
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Composición recursiva con código automático, cantidades, porcentajes, rendimiento, mermas, raciones, procedimiento, equipos, conservación y versión. Todo local, sin servicios externos.
            </p>
          </div>
        </div>
        <Button className="rounded-xl" onClick={() => setEditando('nueva')} disabled={cargando || !!error}><Plus className="mr-2 size-4" />Nueva receta maestra</Button>
      </header>

      {error && (
        <div role="alert" className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" className="rounded-xl" onClick={() => void cargar()}>Reintentar</Button>
        </div>
      )}

      <Card className="overflow-hidden rounded-2xl">
        <CardHeader>
          <CardTitle>Recetas maestras</CardTitle>
          <CardDescription>
            Cada receta conserva su historial de versiones con la composición exacta. Al elaborar desde una receta se guarda una copia inmutable de la fórmula aplicada.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid gap-3 border-b p-4 sm:grid-cols-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input className="rounded-xl pl-9" aria-label="Buscar recetas" placeholder="Buscar por código, denominación o categoría…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </div>
            <select className={SELECT} aria-label="Filtrar por categoría" value={filtroCategoria} onChange={e => setFiltroCategoria(e.target.value)}>
              <option value="">Todas las categorías</option>
              {categorias.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {cargando ? <p role="status" className="p-6 text-sm text-muted-foreground">Cargando recetas maestras…</p>
            : !visibles.length ? <p className="p-6 text-sm text-muted-foreground">{recetas.length ? 'No hay recetas con estos filtros.' : 'Todavía no hay recetas maestras. Crea la primera con «Nueva receta maestra».'}</p>
            : (
              <div className="table-responsive">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>Código</TableHead>
                      <TableHead>Denominación</TableHead>
                      <TableHead>Categoría</TableHead>
                      <TableHead>Composición</TableHead>
                      <TableHead>Versión</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibles.map(r => (
                      <TableRow key={r.id} className={seleccionadaId === r.id ? 'bg-primary/5' : undefined}>
                        <TableCell className="whitespace-nowrap font-mono text-sm font-semibold">{r.codigo || '—'}</TableCell>
                        <TableCell className="min-w-44">
                          <p className="font-semibold">{r.nombre}</p>
                          <p className="text-xs text-muted-foreground">{r.ingredientes.length} ingrediente(s){r.subrecetas?.length ? ` · ${r.subrecetas.length} subreceta(s)` : ''}</p>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{r.categoria ?? '—'}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm tabular-nums">
                          {r.pesoFinal !== undefined ? `${numero.format(r.pesoFinal)} ${r.unidadFinal ?? 'g'}` : '—'}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          v{r.version}
                          <p className="text-xs text-muted-foreground">Rev. {fechaCorta(r.fechaRevision)}</p>
                        </TableCell>
                        <TableCell>
                          {r.validada
                            ? <Badge className="rounded-full bg-emerald-100 text-emerald-900 hover:bg-emerald-100">Validada</Badge>
                            : <Badge variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-amber-900">Sin validar</Badge>}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            <Button variant="outline" size="sm" className="rounded-lg" onClick={() => setSeleccionadaId(r.id)}><BookOpenCheck className="mr-1.5 size-3.5" />Ver ficha</Button>
                            <Button variant="outline" size="sm" className="rounded-lg" onClick={() => setEditando(r)}><Pencil className="mr-1.5 size-3.5" />Editar</Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          {!cargando && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{visibles.length} de {recetas.length} recetas maestras</p>}
        </CardContent>
      </Card>

      {seleccionada && resultado && (
        <Card className="rounded-2xl">
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {seleccionada.codigo && <span className="font-mono text-base text-primary">{seleccionada.codigo}</span>}
                  {seleccionada.nombre}
                  {seleccionada.validada
                    ? <Badge className="rounded-full bg-emerald-100 text-emerald-900 hover:bg-emerald-100">Validada{seleccionada.validadaPor ? ` por ${seleccionada.validadaPor}` : ''}</Badge>
                    : <Badge variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-amber-900">Sin validar definitivamente</Badge>}
                </CardTitle>
                <CardDescription>
                  {seleccionada.categoria ? `${seleccionada.categoria} · ` : ''}Versión {seleccionada.version} · Revisión {fechaCorta(seleccionada.fechaRevision)}
                  {seleccionada.descripcion ? ` · ${seleccionada.descripcion}` : ''}
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="rounded-xl" onClick={() => setEditando(seleccionada)}><Pencil className="mr-2 size-4" />Editar</Button>
                <Button variant="outline" className="rounded-xl hover:text-destructive" onClick={() => pedirConfirmacion(
                  {
                    titulo: 'Archivar receta maestra',
                    descripcion: `¿Archivar la receta «${seleccionada.nombre}» (${seleccionada.codigo})? No se borrará físicamente y las elaboraciones ya registradas conservarán su copia de la fórmula. Si otras recetas la usan como subreceta, el archivo quedará bloqueado.`,
                    textoConfirmar: 'Archivar', destructivo: true,
                  },
                  async () => {
                    await recetaService.eliminarReceta(seleccionada.id);
                    toast({ title: 'Receta archivada' });
                    setSeleccionadaId('');
                    await cargar();
                  },
                )}><Trash2 className="mr-2 size-4" />Archivar</Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {fotoUrl && (
              <div className="overflow-hidden rounded-2xl border">
                <img src={fotoUrl} alt={`Fotografía de ${seleccionada.nombre}`} className="max-h-72 w-full object-cover" />
              </div>
            )}

            <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border bg-muted/25 p-3">
                <p className="text-xs text-muted-foreground">Peso inicial (bruto)</p>
                <p className="mt-0.5 font-semibold tabular-nums">{numero.format(resultado.pesoInicial)} {resultado.unidadSalida}</p>
              </div>
              <div className="rounded-xl border bg-muted/25 p-3">
                <p className="text-xs text-muted-foreground">Peso final</p>
                <p className="mt-0.5 font-semibold tabular-nums">{numero.format(resultado.nutricional.pesoFinal)} {resultado.nutricional.unidadFinal}</p>
              </div>
              <div className="rounded-xl border bg-muted/25 p-3">
                <p className="text-xs text-muted-foreground">Rendimiento</p>
                <p className="mt-0.5 font-semibold tabular-nums">{resultado.rendimiento !== undefined ? `${numero.format(resultado.rendimiento * 100)} %` : '—'}</p>
              </div>
              <div className="rounded-xl border bg-muted/25 p-3">
                <p className="text-xs text-muted-foreground">Mermas</p>
                <p className="mt-0.5 font-semibold tabular-nums">
                  {resultado.mermasTotales > 0
                    ? `${numero.format(resultado.mermasTotales)} ${resultado.unidadSalida}${resultado.porcentajeMerma !== undefined ? ` (${numero.format(resultado.porcentajeMerma)} %)` : ''}`
                    : 'Sin mermas declaradas'}
                </p>
              </div>
              <div className="rounded-xl border bg-muted/25 p-3">
                <p className="text-xs text-muted-foreground">Raciones</p>
                <p className="mt-0.5 font-semibold tabular-nums">{seleccionada.raciones !== undefined ? numero.format(seleccionada.raciones) : '—'}</p>
              </div>
              <div className="rounded-xl border bg-muted/25 p-3">
                <p className="text-xs text-muted-foreground">Gramaje de la ración</p>
                <p className="mt-0.5 font-semibold tabular-nums">{seleccionada.pesoRacion !== undefined ? `${numero.format(seleccionada.pesoRacion)} ${seleccionada.unidadFinal ?? 'g'}` : '—'}</p>
              </div>
              <div className="rounded-xl border bg-muted/25 p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="size-3.5" aria-hidden="true" />Tiempo de elaboración</p>
                <p className="mt-0.5 font-semibold tabular-nums">{seleccionada.tiempoMinutos !== undefined ? `${numero.format(seleccionada.tiempoMinutos)} min` : '—'}</p>
              </div>
              <div className="rounded-xl border bg-muted/25 p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Thermometer className="size-3.5" aria-hidden="true" />Temperatura</p>
                <p className="mt-0.5 font-semibold tabular-nums">{seleccionada.temperaturaCelsius !== undefined ? `${numero.format(seleccionada.temperaturaCelsius)} °C` : '—'}</p>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2 rounded-xl border p-4">
                <p className="flex items-center gap-2 text-sm font-semibold"><Snowflake className="size-4 text-primary" aria-hidden="true" />Conservación y vida útil</p>
                <p className="text-sm">{seleccionada.condicionesConservacion || 'Sin condiciones de conservación registradas.'}</p>
                <p className="text-sm text-muted-foreground">
                  Vida útil: {seleccionada.vidaUtilDias !== undefined ? `${numero.format(seleccionada.vidaUtilDias)} días desde la elaboración` : 'no indicada'}
                </p>
              </div>
              <div className="space-y-2 rounded-xl border p-4">
                <p className="text-sm font-semibold">Formato de envasado</p>
                <p className="text-sm">{seleccionada.formatoEnvasado || 'Sin formato de envasado registrado.'}</p>
                {seleccionada.pesoEnvaseGramos !== undefined && (
                  <p className="text-sm text-muted-foreground">Peso del envase (informativo): {numero.format(seleccionada.pesoEnvaseGramos)} g</p>
                )}
              </div>
            </div>

            {seleccionada.procedimiento && (
              <div className="space-y-2 rounded-xl border p-4">
                <p className="text-sm font-semibold">Procedimiento de elaboración</p>
                <p className="whitespace-pre-wrap text-sm">{seleccionada.procedimiento}</p>
              </div>
            )}
            {seleccionada.equipos && (
              <div className="space-y-2 rounded-xl border p-4">
                <p className="text-sm font-semibold">Equipos utilizados</p>
                <p className="whitespace-pre-wrap text-sm">{seleccionada.equipos}</p>
              </div>
            )}
            {seleccionada.instruccionesUtilizacion && (
              <div className="space-y-2 rounded-xl border p-4">
                <p className="flex items-center gap-2 text-sm font-semibold"><UtensilsCrossed className="size-4 text-primary" aria-hidden="true" />Instrucciones de utilización</p>
                <p className="whitespace-pre-wrap text-sm">{seleccionada.instruccionesUtilizacion}</p>
              </div>
            )}
            {seleccionada.observaciones && (
              <div className="space-y-2 rounded-xl border p-4">
                <p className="text-sm font-semibold">Observaciones</p>
                <p className="whitespace-pre-wrap text-sm">{seleccionada.observaciones}</p>
              </div>
            )}

            <div className="space-y-2">
              <p className="flex items-center gap-2 text-sm font-semibold"><Layers className="size-4 text-primary" aria-hidden="true" />Composición (recursiva)</p>
              <div className="table-responsive rounded-xl border">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>Ingrediente / subreceta</TableHead>
                      <TableHead>Cantidad</TableHead>
                      <TableHead>Unidad</TableHead>
                      <TableHead>% sobre peso inicial</TableHead>
                      <TableHead>Ruta</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {seleccionada.ingredientes.map((ing, i) => {
                      const materia = materiasPorId.get(ing.materiaPrimaId);
                      const pct = resultado.resolucion.porcentajes.find(p => p.materiaPrimaId === ing.materiaPrimaId);
                      return (
                        <TableRow key={`ing-${i}`}>
                          <TableCell className="min-w-40 font-medium">{materia?.nombre ?? 'Ingrediente no disponible'}</TableCell>
                          <TableCell className="tabular-nums">{numero.format(ing.cantidad)}</TableCell>
                          <TableCell>{ing.unidad}</TableCell>
                          <TableCell className="tabular-nums">{pct ? `${numero.format(pct.porcentaje)} %` : '—'}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{seleccionada.nombre}</TableCell>
                        </TableRow>
                      );
                    })}
                    {(seleccionada.subrecetas ?? []).map((sub, i) => {
                      const subreceta = recetasPorId.get(sub.recetaId);
                      const usada = resultado.resolucion.subrecetasUsadas.find(u => u.recetaId === sub.recetaId);
                      return (
                        <TableRow key={`sub-${i}`}>
                          <TableCell className="min-w-40 font-medium">
                            {subreceta?.codigo ? <span className="mr-1 font-mono text-xs text-primary">{subreceta.codigo}</span> : null}
                            {subreceta?.nombre ?? 'Subreceta no disponible'}
                            <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Subreceta</span>
                          </TableCell>
                          <TableCell className="tabular-nums">{numero.format(usada?.cantidad ?? sub.cantidad)}</TableCell>
                          <TableCell>{usada?.unidad ?? sub.unidad}</TableCell>
                          <TableCell className="tabular-nums">—</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{seleccionada.nombre} → {subreceta?.nombre ?? '—'}</TableCell>
                        </TableRow>
                      );
                    })}
                    {resultado.resolucion.detalle
                      .filter(d => d.ruta.length > 1)
                      .map((d, i) => {
                        const pct = resultado.resolucion.porcentajes.find(p => p.materiaPrimaId === d.materiaPrimaId && p.ruta.join('>') === d.ruta.join('>'));
                        return (
                          <TableRow key={`det-${i}`} className="bg-muted/20">
                            <TableCell className="min-w-40 pl-8 text-sm">{d.nombre}</TableCell>
                            <TableCell className="tabular-nums">{numero.format(d.cantidad)}</TableCell>
                            <TableCell>{d.unidad}</TableCell>
                            <TableCell className="tabular-nums">{pct ? `${numero.format(pct.porcentaje)} %` : '—'}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">{d.ruta.join(' → ')}</TableCell>
                          </TableRow>
                        );
                      })}
                  </TableBody>
                </Table>
              </div>
              <p className="text-xs text-muted-foreground">
                Las subrecetas se referencian por código: su nutrición, coste y alérgenos se derivan de las materias primas finales y no se duplican en esta receta.
              </p>
            </div>

            {escandallo && (
              <div id="escandallo-economico" className="scroll-mt-24">
                <EscandalloEconomico escandallo={escandallo} />
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2 rounded-xl border p-4">
                <p className="text-sm font-semibold">Coste estimado (desde materias primas)</p>
                {resultado.coste ? (
                  <>
                    <p className="text-sm">
                      Total: <span className="font-semibold tabular-nums">{moneda.format(resultado.coste.total)}</span>
                      {resultado.coste.porRacion !== undefined && <> · Por ración: <span className="tabular-nums">{moneda.format(resultado.coste.porRacion)}</span></>}
                      {resultado.coste.por100g !== undefined && <> · Por 100 g: <span className="tabular-nums">{moneda.format(resultado.coste.por100g)}</span></>}
                    </p>
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {resultado.coste.detalle.map((d, i) => (
                        <li key={i}>{d.nombre}: {numero.format(d.cantidad)} {d.unidad} × {d.precioUnitario !== undefined ? moneda.format(d.precioUnitario) : '—'} = {d.coste !== undefined ? moneda.format(d.coste) : '—'}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-sm text-amber-800">Coste incompleto: falta el precio unitario de alguna materia prima final. No se inventan precios.</p>
                )}
              </div>
              <div className="space-y-2 rounded-xl border p-4">
                <p className="text-sm font-semibold">Alérgenos (herencia automática desde ingredientes y subrecetas)</p>
                <div className="flex flex-wrap gap-1.5">
                  {GRUPOS_ALERGENOS.map(g => {
                    const estado = resultado.alergenos[g.codigo];
                    if (estado === 'sin_declarar') return null;
                    const etiqueta = estado === 'ingrediente' ? 'Ingrediente' : estado === 'trazas' ? 'Trazas' : estado === 'contaminacion_cruzada' ? 'Contaminación cruzada' : 'Ausencia doc.';
                    const clase = estado === 'ingrediente'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : estado === 'trazas'
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : estado === 'contaminacion_cruzada'
                          ? 'border-orange-200 bg-orange-50 text-orange-900'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-900';
                    return (
                      <span key={g.codigo} className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-medium ${clase}`} title={`${g.nombre}: ${etiqueta}`}>
                        <AlergenoIcono grupo={g.codigo} className="h-4 w-4" />
                        {g.nombre} · {etiqueta}
                      </span>
                    );
                  })}
                  {GRUPOS_ALERGENOS.every(g => resultado.alergenos[g.codigo] === 'sin_declarar') && (
                    <p className="text-sm text-muted-foreground">Sin declaración de alérgenos en las materias primas finales: no se afirma su ausencia.</p>
                  )}
                </div>
                {GRUPOS_ALERGENOS.some(g => resultado.alergenos[g.codigo] === 'sin_declarar') && (
                  <p className="text-xs text-amber-700">Hay grupos sin declarar en alguna materia prima: el mapa es parcial y no equivale a ausencia.</p>
                )}
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {resultado.alergenosDetalle.filter(d => d.estado !== 'sin_declarar').map(d => (
                    <li key={d.grupo} className="flex flex-wrap items-center gap-1.5">
                      <AlergenoIcono grupo={d.grupo} className="h-4 w-4" />
                      <span className="font-medium text-foreground">{d.nombre}:</span>
                      {d.estado === 'ingrediente' && <span>como ingrediente en {d.comoIngrediente.map(c => `${c.nombre} (${c.ruta.join(' → ')})`).join('; ')}</span>}
                      {d.estado === 'trazas' && <span>posibles trazas en {d.conTrazas.map(c => `${c.nombre} (${c.ruta.join(' → ')})`).join('; ')}</span>}
                      {d.estado === 'contaminacion_cruzada' && <span>riesgo de contaminación cruzada en {d.conContaminacionCruzada.map(c => `${c.nombre} (${c.ruta.join(' → ')})`).join('; ')}</span>}
                      {d.estado === 'ausencia_documentada' && <span>ausencia documentada en todas las materias primas finales{d.fuentes.length ? ` · Fuentes: ${d.fuentes.join('; ')}` : ''}</span>}
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-muted-foreground">La ausencia solo se afirma si todas las materias primas finales la declaran documentalmente. Si cambia la ficha técnica de una materia prima, esta receta se actualiza automáticamente; las elaboraciones ya registradas conservan su foto histórica.</p>
              </div>
            </div>

            <EscaladoReceta receta={seleccionada} recetasPorId={recetasPorId} materiasPorId={materiasPorId} />

            <div className="space-y-2">
              <p className="text-sm font-semibold">Valoración nutricional (recursiva)</p>
              <NutricionResultados resultado={resultado.nutricional} />
            </div>

            <HistorialVersiones receta={seleccionada} />

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="rounded-xl" onClick={exportarReceta}><Download className="mr-2 size-4" />Exportar CSV</Button>
              <Button className="rounded-xl" onClick={() => setElaborando(true)}><ChefHat className="mr-2 size-4" />Elaborar desde esta receta</Button>
              {!seleccionada.validada && (
                <Button
                  className="rounded-xl"
                  disabled={!resultado.completa}
                  onClick={() => pedirConfirmacion(
                    {
                      titulo: 'Validar receta maestra definitivamente',
                      descripcion: '¿Validar definitivamente esta receta maestra? Solo es posible cuando todas las materias primas finales tienen composición completa y no hay referencias circulares.',
                      etiquetaCampo: 'Responsable de la validación',
                      obligatorio: true,
                      textoConfirmar: 'Validar receta',
                    },
                    async responsable => {
                      await recetaService.validarReceta(seleccionada.id, responsable);
                      toast({ title: 'Receta maestra validada definitivamente' });
                      await cargar();
                    },
                  )}
                ><CheckCircle2 className="mr-2 size-4" />Validar definitivamente</Button>
              )}
              {!resultado.completa && (
                <span className="self-center text-xs text-red-700">La validación está bloqueada: faltan datos esenciales en alguna materia prima final.</span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={!!editando} onOpenChange={open => { if (!open) setEditando(null); }}>
        {editando && (
          <FormularioRecetaMaestra
            receta={editando === 'nueva' ? null : editando}
            materias={materias}
            recetas={recetas}
            onCerrar={() => setEditando(null)}
            onGuardado={async (mensaje, guardada) => {
              toast({ title: mensaje });
              setEditando(null);
              await cargar();
              if (guardada) setSeleccionadaId(guardada.id);
            }}
          />
        )}
      </Dialog>

      <Dialog open={elaborando} onOpenChange={setElaborando}>
        {elaborando && seleccionada && (
          <FormularioElaboracionDesdeReceta
            receta={seleccionada}
            recetasPorId={recetasPorId}
            materiasPorId={materiasPorId}
            datosPrecios={datosPrecios}
            onCerrar={() => setElaborando(false)}
            onGuardado={async mensaje => {
              toast({ title: mensaje });
              setElaborando(false);
            }}
          />
        )}
      </Dialog>

      <ConfirmacionDialog
        solicitud={confirmacion}
        onCancelar={() => { setConfirmacion(null); setAccionConfirmacion(null); }}
        onConfirmar={texto => void ejecutarConfirmacion(texto)}
      />
    </div>
  );
}

/* ------------------------------ Escalado ------------------------------ */

function EscaladoReceta({ receta, recetasPorId, materiasPorId }: {
  receta: Receta;
  recetasPorId: Map<string, Receta>;
  materiasPorId: Map<string, MateriaPrima>;
}) {
  const [modo, setModo] = useState<'peso' | 'raciones'>('peso');
  const [pesoObjetivo, setPesoObjetivo] = useState('');
  const [racionesObjetivo, setRacionesObjetivo] = useState('');

  const { escalada, error } = useMemo(() => {
    try {
      if (modo === 'peso') {
        const peso = Number(pesoObjetivo.replace(',', '.'));
        if (!pesoObjetivo.trim() || !Number.isFinite(peso) || peso <= 0) return { escalada: null, error: '' };
        return { escalada: escalarReceta(receta, recetasPorId, materiasPorId, { pesoFinal: peso, unidadFinal: receta.unidadFinal ?? 'g' }), error: '' };
      }
      const raciones = Number(racionesObjetivo.replace(',', '.'));
      if (!racionesObjetivo.trim() || !Number.isFinite(raciones) || raciones <= 0) return { escalada: null, error: '' };
      return { escalada: escalarReceta(receta, recetasPorId, materiasPorId, { raciones }), error: '' };
    } catch (e) {
      return { escalada: null, error: e instanceof Error ? e.message : 'No se pudo escalar la receta.' };
    }
  }, [modo, pesoObjetivo, racionesObjetivo, receta, recetasPorId, materiasPorId]);

  return (
    <div className="space-y-3 rounded-xl border p-4">
      <p className="flex items-center gap-2 text-sm font-semibold"><Scale className="size-4 text-primary" aria-hidden="true" />Recalcular cantidades (escalado automático)</p>
      <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto]">
        <select className={SELECT} aria-label="Modo de escalado" value={modo} onChange={e => setModo(e.target.value === 'raciones' ? 'raciones' : 'peso')}>
          <option value="peso">Por peso final objetivo</option>
          <option value="raciones">Por número de raciones</option>
        </select>
        {modo === 'peso' ? (
          <Input type="number" min="0" step="any" className="rounded-xl" aria-label="Peso final objetivo" placeholder={`Peso final objetivo (${receta.unidadFinal ?? 'g'})`} value={pesoObjetivo} onChange={e => setPesoObjetivo(e.target.value)} />
        ) : (
          <Input type="number" min="0" step="any" className="rounded-xl" aria-label="Número de raciones objetivo" placeholder="Número de raciones objetivo" value={racionesObjetivo} onChange={e => setRacionesObjetivo(e.target.value)} />
        )}
        <span className="self-center text-xs text-muted-foreground">
          {modo === 'raciones' && receta.pesoRacion
            ? `Gramaje de ración de la receta: ${numero.format(receta.pesoRacion)} ${receta.unidadFinal ?? 'g'}`
            : modo === 'raciones' ? 'La receta no tiene gramaje de ración.' : `Referencia: ${receta.pesoFinal !== undefined ? `${numero.format(receta.pesoFinal)} ${receta.unidadFinal ?? 'g'}` : 'peso neto ± agua'}`}
        </span>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {escalada && (
        <div className="space-y-2">
          <div className="grid gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-lg bg-muted/40 p-2.5"><p className="text-xs text-muted-foreground">Factor</p><p className="font-semibold tabular-nums">×{numero.format(escalada.factor)}</p></div>
            <div className="rounded-lg bg-muted/40 p-2.5"><p className="text-xs text-muted-foreground">Peso inicial</p><p className="font-semibold tabular-nums">{numero.format(escalada.pesoInicial)} {escalada.unidadFinal}</p></div>
            <div className="rounded-lg bg-muted/40 p-2.5"><p className="text-xs text-muted-foreground">Peso final</p><p className="font-semibold tabular-nums">{numero.format(escalada.pesoFinal)} {escalada.unidadFinal}</p></div>
            <div className="rounded-lg bg-muted/40 p-2.5"><p className="text-xs text-muted-foreground">Rendimiento</p><p className="font-semibold tabular-nums">{escalada.rendimiento !== undefined ? `${numero.format(escalada.rendimiento * 100)} %` : '—'}</p></div>
          </div>
          <div className="table-responsive rounded-xl border">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow><TableHead>Ingrediente / subreceta</TableHead><TableHead>Cantidad escalada</TableHead><TableHead>Unidad</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {escalada.ingredientes.map((ing, i) => (
                  <TableRow key={`ei-${i}`}>
                    <TableCell className="font-medium">{materiasPorId.get(ing.materiaPrimaId)?.nombre ?? 'Ingrediente no disponible'}</TableCell>
                    <TableCell className="tabular-nums">{numero.format(ing.cantidad)}</TableCell>
                    <TableCell>{ing.unidad}</TableCell>
                  </TableRow>
                ))}
                {escalada.subrecetas.map((sub, i) => (
                  <TableRow key={`es-${i}`}>
                    <TableCell className="font-medium">{recetasPorId.get(sub.recetaId)?.nombre ?? 'Subreceta no disponible'} <span className="ml-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Subreceta</span></TableCell>
                    <TableCell className="tabular-nums">{numero.format(sub.cantidad)}</TableCell>
                    <TableCell>{sub.unidad}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            Mermas escaladas: {numero.format(escalada.mermasTotales)} {escalada.unidadFinal}. El escalado no modifica la receta guardada.
          </p>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Historial de versiones ------------------------------ */

function HistorialVersiones({ receta }: { receta: Receta }) {
  const [abierta, setAbierta] = useState<number | null>(null);
  const historial = [...receta.historial].sort((a, b) => b.version - a.version);
  if (!historial.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">Historial de versiones ({historial.length})</p>
      <div className="space-y-2">
        {historial.map(v => (
          <div key={v.version} className="rounded-xl border">
            <button
              type="button"
              className="flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left text-sm"
              onClick={() => setAbierta(abierta === v.version ? null : v.version)}
              aria-expanded={abierta === v.version}
            >
              <span className="font-semibold">Versión {v.version}</span>
              <span className="text-muted-foreground">Revisión {fechaCorta(v.fechaRevision)} · Guardada {new Date(v.guardadaEn).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
              {v.responsable && <span className="text-muted-foreground">· {v.responsable}</span>}
              {v.motivo && <span className="text-muted-foreground">· {v.motivo}</span>}
              <span className="ml-auto text-xs font-medium text-primary">{abierta === v.version ? 'Ocultar composición' : 'Ver composición exacta'}</span>
            </button>
            {abierta === v.version && (
              <div className="border-t px-3 py-3 text-sm">
                <p className="mb-2 text-xs text-muted-foreground">
                  {v.snapshot.codigo} · {v.snapshot.nombre}{v.snapshot.categoria ? ` · ${v.snapshot.categoria}` : ''}
                  {v.snapshot.pesoFinal !== undefined ? ` · Peso final ${numero.format(v.snapshot.pesoFinal)} ${v.snapshot.unidadFinal ?? 'g'}` : ''}
                  {v.snapshot.raciones !== undefined ? ` · ${numero.format(v.snapshot.raciones)} raciones` : ''}
                  {v.snapshot.pesoRacion !== undefined ? ` · Ración ${numero.format(v.snapshot.pesoRacion)} ${v.snapshot.unidadFinal ?? 'g'}` : ''}
                </p>
                <ul className="space-y-1">
                  {v.snapshot.ingredientes.map((ing, i) => (
                    <li key={i}>• {ing.cantidad} {ing.unidad} de materia prima {ing.materiaPrimaId}{ing.fraccionComestible !== undefined ? ` (parte comestible ${ing.fraccionComestible})` : ''}</li>
                  ))}
                  {(v.snapshot.subrecetas ?? []).map((sub, i) => (
                    <li key={`s-${i}`}>• {sub.cantidad} {sub.unidad} de subreceta {sub.recetaId}</li>
                  ))}
                </ul>
                {v.snapshot.procedimiento && <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{v.snapshot.procedimiento}</p>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------ Formulario de receta maestra ------------------------------ */

function FormularioRecetaMaestra({ receta, materias, recetas, onCerrar, onGuardado }: {
  receta: Receta | null;
  materias: MateriaPrima[];
  recetas: Receta[];
  onCerrar: () => void;
  onGuardado: (mensaje: string, guardada?: Receta) => Promise<void>;
}) {
  const [nombre, setNombre] = useState(receta?.nombre ?? '');
  const [categoria, setCategoria] = useState(receta?.categoria ?? '');
  const [descripcion, setDescripcion] = useState(receta?.descripcion ?? '');
  const [pesoFinal, setPesoFinal] = useState(receta?.pesoFinal !== undefined ? String(receta.pesoFinal) : '');
  const [unidadFinal, setUnidadFinal] = useState<'g' | 'ml'>(receta?.unidadFinal ?? 'g');
  const [densidadFinal, setDensidadFinal] = useState(receta?.densidadFinalGml !== undefined ? String(receta.densidadFinalGml) : '');
  const [perdidaAgua, setPerdidaAgua] = useState(receta?.perdidaAguaGramos !== undefined ? String(receta.perdidaAguaGramos) : '');
  const [gananciaAgua, setGananciaAgua] = useState(receta?.gananciaAguaGramos !== undefined ? String(receta.gananciaAguaGramos) : '');
  const [raciones, setRaciones] = useState(receta?.raciones !== undefined ? String(receta.raciones) : '');
  const [pesoRacion, setPesoRacion] = useState(receta?.pesoRacion !== undefined ? String(receta.pesoRacion) : '');
  const [pesoUnidad, setPesoUnidad] = useState(receta?.pesoUnidad !== undefined ? String(receta.pesoUnidad) : '');
  const [pesoEnvase, setPesoEnvase] = useState(receta?.pesoEnvaseGramos !== undefined ? String(receta.pesoEnvaseGramos) : '');
  const [energiaDeclaradaKcal, setEnergiaDeclaradaKcal] = useState(receta?.energiaDeclaradaKcal !== undefined ? String(receta.energiaDeclaradaKcal) : '');
  const [mermaPreparacion, setMermaPreparacion] = useState(receta?.mermas?.preparacion !== undefined ? String(receta.mermas.preparacion) : '');
  const [mermaCoccion, setMermaCoccion] = useState(receta?.mermas?.coccion !== undefined ? String(receta.mermas.coccion) : '');
  const [mermaEnvasado, setMermaEnvasado] = useState(receta?.mermas?.envasado !== undefined ? String(receta.mermas.envasado) : '');
  const [mermaOtras, setMermaOtras] = useState(receta?.mermas?.otras !== undefined ? String(receta.mermas.otras) : '');
  const [mermaNotas, setMermaNotas] = useState(receta?.mermas?.notas ?? '');
  const [procedimiento, setProcedimiento] = useState(receta?.procedimiento ?? '');
  const [equipos, setEquipos] = useState(receta?.equipos ?? '');
  const [tiempoMinutos, setTiempoMinutos] = useState(receta?.tiempoMinutos !== undefined ? String(receta.tiempoMinutos) : '');
  const [temperatura, setTemperatura] = useState(receta?.temperaturaCelsius !== undefined ? String(receta.temperaturaCelsius) : '');
  const [conservacion, setConservacion] = useState(receta?.condicionesConservacion ?? '');
  const [vidaUtil, setVidaUtil] = useState(receta?.vidaUtilDias !== undefined ? String(receta.vidaUtilDias) : '');
  const [formatoEnvasado, setFormatoEnvasado] = useState(receta?.formatoEnvasado ?? '');
  const [instrucciones, setInstrucciones] = useState(receta?.instruccionesUtilizacion ?? '');
  const [observaciones, setObservaciones] = useState(receta?.observaciones ?? '');
  // Ficha técnica manual (módulo 26).
  const [ftDenominacionLegal, setFtDenominacionLegal] = useState(receta?.fichaTecnicaManual?.denominacionLegal ?? '');
  const [ftDescripcion, setFtDescripcion] = useState(receta?.fichaTecnicaManual?.descripcion ?? '');
  const [ftIngredientesCompuestos, setFtIngredientesCompuestos] = useState(receta?.fichaTecnicaManual?.ingredientesCompuestos ?? '');
  const [ftOrganolepticas, setFtOrganolepticas] = useState(receta?.fichaTecnicaManual?.caracteristicasOrganolepticas ?? '');
  const [ftFisicoquimicas, setFtFisicoquimicas] = useState(receta?.fichaTecnicaManual?.caracteristicasFisicoquimicas ?? '');
  const [ftMicrobiologicos, setFtMicrobiologicos] = useState(receta?.fichaTecnicaManual?.criteriosMicrobiologicos ?? '');
  const [ftFuenteMicrobiologica, setFtFuenteMicrobiologica] = useState(receta?.fichaTecnicaManual?.fuenteMicrobiologica ?? '');
  const [ftTransporte, setFtTransporte] = useState(receta?.fichaTecnicaManual?.condicionesTransporte ?? '');
  const [ftPoblacion, setFtPoblacion] = useState(receta?.fichaTecnicaManual?.poblacionDestinataria ?? '');
  const [ftResponsableTecnico, setFtResponsableTecnico] = useState(receta?.fichaTecnicaManual?.responsableTecnico ?? '');
  const [ftFirma, setFtFirma] = useState(receta?.fichaTecnicaManual?.firmaResponsableTecnico ?? '');
  const [ftFechaRevision, setFtFechaRevision] = useState(receta?.fichaTecnicaManual?.fechaRevisionFicha ?? '');
  const [fotografia, setFotografia] = useState<ArchivoMateriaPrima | undefined>(receta?.fotografia);
  const [responsable, setResponsable] = useState('');
  const [motivo, setMotivo] = useState('');
  // Escandallo económico (módulo 23).
  const [metodoPrecio, setMetodoPrecio] = useState<MetodoPrecio>(receta?.economia?.metodoPrecio ?? 'ficha');
  const [metodosPorMateria, setMetodosPorMateria] = useState<Record<string, string>>(receta?.economia?.metodosPorMateria ?? {});
  const [manoObra, setManoObra] = useState(receta?.economia?.manoObra !== undefined ? String(receta.economia.manoObra) : '');
  const [costeEnergetico, setCosteEnergetico] = useState(receta?.economia?.costeEnergetico !== undefined ? String(receta.economia.costeEnergetico) : '');
  const [costeEnvases, setCosteEnvases] = useState(receta?.economia?.costeEnvases !== undefined ? String(receta.economia.costeEnvases) : '');
  const [otrosDirectos, setOtrosDirectos] = useState(receta?.economia?.otrosDirectos !== undefined ? String(receta.economia.otrosDirectos) : '');
  const [otrosIndirectos, setOtrosIndirectos] = useState(receta?.economia?.otrosIndirectos !== undefined ? String(receta.economia.otrosIndirectos) : '');
  const [precioVenta, setPrecioVenta] = useState(receta?.economia?.precioVentaSinIva !== undefined ? String(receta.economia.precioVentaSinIva) : '');
  const [ivaPorcentaje, setIvaPorcentaje] = useState(receta?.economia?.ivaPorcentaje !== undefined ? String(receta.economia.ivaPorcentaje) : '');
  const [unidadesVendibles, setUnidadesVendibles] = useState(receta?.economia?.unidadesVendibles !== undefined ? String(receta.economia.unidadesVendibles) : '');
  const [notasEconomicas, setNotasEconomicas] = useState(receta?.economia?.notas ?? '');
  const [ingredientes, setIngredientes] = useState<IngredienteForm[]>(
    receta?.ingredientes.length
      ? receta.ingredientes.map(i => ({
          materiaPrimaId: i.materiaPrimaId, cantidad: String(i.cantidad),
          fraccionComestible: i.fraccionComestible !== undefined ? String(i.fraccionComestible) : '',
          factorRetencion: i.factorRetencion !== undefined ? String(i.factorRetencion) : '',
          fuenteRetencion: i.fuenteRetencion ?? '',
        }))
      : [ingredienteVacio()],
  );
  const [subrecetas, setSubrecetas] = useState<SubrecetaForm[]>(
    receta?.subrecetas?.length
      ? receta.subrecetas.map(s => ({
          recetaId: s.recetaId, cantidad: String(s.cantidad), unidad: s.unidad,
          fraccionComestible: s.fraccionComestible !== undefined ? String(s.fraccionComestible) : '',
          factorRetencion: s.factorRetencion !== undefined ? String(s.factorRetencion) : '',
          fuenteRetencion: s.fuenteRetencion ?? '',
        }))
      : [],
  );
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const num = (texto: string) => {
    const limpio = texto.trim().replace(',', '.');
    return limpio === '' ? undefined : Number(limpio);
  };

  const fotoUrl = urlFoto(fotografia);

  async function adjuntarFoto(archivo?: File) {
    if (!archivo) return;
    setError('');
    if (archivo.size > 5 * 1024 * 1024) { setError('La fotografía no puede superar 5 MB.'); return; }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(archivo.type)) { setError('Selecciona una imagen JPG, PNG o WebP.'); return; }
    try { setFotografia(await leerArchivo(archivo)); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo adjuntar la fotografía.'); }
  }

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      const ingredientesDatos: IngredienteReceta[] = ingredientes
        .filter(i => i.materiaPrimaId || i.cantidad.trim())
        .map(i => {
          const materia = materias.find(m => m.id === i.materiaPrimaId);
          return {
            materiaPrimaId: i.materiaPrimaId,
            cantidad: num(i.cantidad) ?? NaN,
            unidad: materia?.unidad ?? '',
            fraccionComestible: num(i.fraccionComestible),
            factorRetencion: num(i.factorRetencion),
            fuenteRetencion: i.fuenteRetencion.trim() || undefined,
          };
        });
      const subrecetasDatos: SubrecetaRef[] = subrecetas
        .filter(s => s.recetaId || s.cantidad.trim())
        .map(s => ({
          recetaId: s.recetaId,
          cantidad: num(s.cantidad) ?? NaN,
          unidad: s.unidad.trim(),
          fraccionComestible: num(s.fraccionComestible),
          factorRetencion: num(s.factorRetencion),
          fuenteRetencion: s.fuenteRetencion.trim() || undefined,
        }));
      const mermas = [mermaPreparacion, mermaCoccion, mermaEnvasado, mermaOtras].some(v => v.trim() !== '') || mermaNotas.trim()
        ? {
            preparacion: num(mermaPreparacion), coccion: num(mermaCoccion),
            envasado: num(mermaEnvasado), otras: num(mermaOtras),
            notas: mermaNotas.trim() || undefined,
          }
        : undefined;
      const metodosLimpios = Object.fromEntries(
        Object.entries(metodosPorMateria).filter(([, m]) => m && m !== metodoPrecio),
      ) as Record<string, MetodoPrecio>;
      const economia = [manoObra, costeEnergetico, costeEnvases, otrosDirectos, otrosIndirectos, precioVenta, ivaPorcentaje, unidadesVendibles]
        .some(v => v.trim() !== '') || notasEconomicas.trim() || Object.keys(metodosLimpios).length > 0 || metodoPrecio !== 'ficha'
        ? {
            metodoPrecio,
            metodosPorMateria: Object.keys(metodosLimpios).length ? metodosLimpios : undefined,
            manoObra: num(manoObra), costeEnergetico: num(costeEnergetico), costeEnvases: num(costeEnvases),
            otrosDirectos: num(otrosDirectos), otrosIndirectos: num(otrosIndirectos),
            precioVentaSinIva: num(precioVenta), ivaPorcentaje: num(ivaPorcentaje),
            unidadesVendibles: num(unidadesVendibles),
            notas: notasEconomicas.trim() || undefined,
          }
        : undefined;
      const datos: DatosRecetaMaestra = {
        nombre: nombre.trim(),
        categoria: categoria.trim() || undefined,
        descripcion: descripcion.trim() || undefined,
        ingredientes: ingredientesDatos,
        subrecetas: subrecetasDatos,
        pesoFinal: num(pesoFinal),
        unidadFinal: num(pesoFinal) !== undefined ? unidadFinal : undefined,
        densidadFinalGml: num(densidadFinal),
        perdidaAguaGramos: num(perdidaAgua),
        gananciaAguaGramos: num(gananciaAgua),
        raciones: num(raciones),
        pesoRacion: num(pesoRacion),
        pesoUnidad: num(pesoUnidad),
        pesoEnvaseGramos: num(pesoEnvase),
        energiaDeclaradaKcal: num(energiaDeclaradaKcal),
        mermas,
        procedimiento: procedimiento.trim() || undefined,
        equipos: equipos.trim() || undefined,
        tiempoMinutos: num(tiempoMinutos),
        temperaturaCelsius: num(temperatura),
        condicionesConservacion: conservacion.trim() || undefined,
        vidaUtilDias: num(vidaUtil),
        formatoEnvasado: formatoEnvasado.trim() || undefined,
        instruccionesUtilizacion: instrucciones.trim() || undefined,
        fotografia,
        economia,
        fichaTecnicaManual: [ftDenominacionLegal, ftDescripcion, ftIngredientesCompuestos, ftOrganolepticas, ftFisicoquimicas, ftMicrobiologicos, ftFuenteMicrobiologica, ftTransporte, ftPoblacion, ftResponsableTecnico, ftFirma, ftFechaRevision].some(v => v.trim())
          ? {
              denominacionLegal: ftDenominacionLegal.trim() || undefined,
              descripcion: ftDescripcion.trim() || undefined,
              ingredientesCompuestos: ftIngredientesCompuestos.trim() || undefined,
              caracteristicasOrganolepticas: ftOrganolepticas.trim() || undefined,
              caracteristicasFisicoquimicas: ftFisicoquimicas.trim() || undefined,
              criteriosMicrobiologicos: ftMicrobiologicos.trim() || undefined,
              fuenteMicrobiologica: ftFuenteMicrobiologica.trim() || undefined,
              condicionesTransporte: ftTransporte.trim() || undefined,
              poblacionDestinataria: ftPoblacion.trim() || undefined,
              responsableTecnico: ftResponsableTecnico.trim() || undefined,
              firmaResponsableTecnico: ftFirma.trim() || undefined,
              fechaRevisionFicha: ftFechaRevision || undefined,
            }
          : undefined,
        observaciones: observaciones.trim() || undefined,
        productoTerminadoId: receta?.productoTerminadoId,
        elaboracionId: receta?.elaboracionId,
        validada: receta?.validada,
        validadaPor: receta?.validadaPor,
        fechaValidacion: receta?.fechaValidacion,
      };
      const guardada = await recetaService.guardarReceta(datos, receta?.id, {
        responsable: responsable.trim() || undefined,
        motivo: motivo.trim() || undefined,
      });
      await onGuardado(receta ? `Receta actualizada (versión ${guardada.version})` : `Receta creada (${guardada.codigo}, versión ${guardada.version})`, guardada);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la receta maestra.');
    } finally { setGuardando(false); }
  }

  return (
    <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
      <form onSubmit={guardar} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{receta ? `Editar receta maestra ${receta.codigo}` : 'Nueva receta maestra'}</DialogTitle>
          <DialogDescription>
            {receta
              ? `Versión actual ${receta.version} · Revisión ${fechaCorta(receta.fechaRevision)}. Al guardar se conservará una nueva versión con la composición exacta.`
              : 'El código se asigna automáticamente (REC-…). Las subrecetas se referencian por código, sin duplicar nutrición, coste ni alérgenos.'}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">Denominación<Input required className="rounded-xl" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Salsa de tomate casera" /></label>
          <label className="space-y-1 text-sm font-medium">Categoría
            <Input className="rounded-xl" value={categoria} onChange={e => setCategoria(e.target.value)} placeholder="Ej.: Salsa" list="categorias-receta" />
            <datalist id="categorias-receta">{CATEGORIAS_RECETA.map(c => <option key={c} value={c} />)}</datalist>
          </label>
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Descripción (opcional)<Input className="rounded-xl" value={descripcion} onChange={e => setDescripcion(e.target.value)} placeholder="Ej.: Salsa para pasta, lote familiar" /></label>
          <label className="space-y-1 text-sm font-medium">Peso final real<Input type="number" min="0" step="any" className="rounded-xl" value={pesoFinal} onChange={e => setPesoFinal(e.target.value)} placeholder="Si se omite, se usa el neto ± agua" /></label>
          <label className="space-y-1 text-sm font-medium">Unidad del peso final<select className={SELECT} value={unidadFinal} onChange={e => setUnidadFinal(e.target.value === 'ml' ? 'ml' : 'g')}><option value="g">Gramos (g)</option><option value="ml">Mililitros (ml)</option></select></label>
          <label className="space-y-1 text-sm font-medium">Densidad final (g/ml)<Input type="number" min="0" step="any" className="rounded-xl" value={densidadFinal} onChange={e => setDensidadFinal(e.target.value)} placeholder="Para expresar por 100 ml" /></label>
          <label className="space-y-1 text-sm font-medium">Energía declarada del producto (kcal)<Input type="number" min="0" step="any" className="rounded-xl" value={energiaDeclaradaKcal} onChange={e => setEnergiaDeclaradaKcal(e.target.value)} placeholder="Para comparar con la calculada" /></label>
          <label className="space-y-1 text-sm font-medium">Pérdida de agua (g)<Input type="number" min="0" step="any" className="rounded-xl" value={perdidaAgua} onChange={e => setPerdidaAgua(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Ganancia de agua (g)<Input type="number" min="0" step="any" className="rounded-xl" value={gananciaAgua} onChange={e => setGananciaAgua(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Número de raciones<Input type="number" min="0" step="any" className="rounded-xl" value={raciones} onChange={e => setRaciones(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Gramaje de la ración<Input type="number" min="0" step="any" className="rounded-xl" value={pesoRacion} onChange={e => setPesoRacion(e.target.value)} placeholder="En la unidad final" /></label>
          <label className="space-y-1 text-sm font-medium">Peso por unidad/envase<Input type="number" min="0" step="any" className="rounded-xl" value={pesoUnidad} onChange={e => setPesoUnidad(e.target.value)} placeholder="En la unidad final" /></label>
          <label className="space-y-1 text-sm font-medium">Peso del envase (g, informativo)<Input type="number" min="0" step="any" className="rounded-xl" value={pesoEnvase} onChange={e => setPesoEnvase(e.target.value)} /></label>
        </div>

        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm font-semibold">Mermas (en la unidad de salida)</p>
          <div className="grid gap-2 sm:grid-cols-4">
            <label className="space-y-1 text-xs font-medium">Preparación<Input type="number" min="0" step="any" className="rounded-xl" value={mermaPreparacion} onChange={e => setMermaPreparacion(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Cocción<Input type="number" min="0" step="any" className="rounded-xl" value={mermaCoccion} onChange={e => setMermaCoccion(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Envasado<Input type="number" min="0" step="any" className="rounded-xl" value={mermaEnvasado} onChange={e => setMermaEnvasado(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Otras<Input type="number" min="0" step="any" className="rounded-xl" value={mermaOtras} onChange={e => setMermaOtras(e.target.value)} /></label>
          </div>
          <label className="block space-y-1 text-xs font-medium">Notas sobre las mermas<Input className="rounded-xl" value={mermaNotas} onChange={e => setMermaNotas(e.target.value)} placeholder="Ej.: merma de pelado estimada en la prueba de cocina" /></label>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-semibold">Ingredientes (materias primas)</p>
          {ingredientes.map((ing, idx) => {
            const materia = materias.find(m => m.id === ing.materiaPrimaId);
            return (
              <div key={idx} className="space-y-2 rounded-xl border p-3">
                <div className="grid gap-2 sm:grid-cols-[2fr_1fr_auto]">
                  <select className={SELECT} aria-label="Ingrediente" value={ing.materiaPrimaId} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, materiaPrimaId: e.target.value } : p))}>
                    <option value="">Selecciona materia prima…</option>
                    {materias.map(m => <option key={m.id} value={m.id}>{m.nombre} ({m.unidad})</option>)}
                  </select>
                  <Input type="number" min="0" step="any" className="rounded-xl" aria-label="Cantidad" placeholder={materia ? `Cantidad (${materia.unidad})` : 'Cantidad'} value={ing.cantidad} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, cantidad: e.target.value } : p))} />
                  <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={ingredientes.length === 1 && subrecetas.length === 0} onClick={() => setIngredientes(prev => prev.filter((_, i) => i !== idx))}><X className="mr-1 size-3.5" />Quitar</Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="space-y-1 text-xs font-medium">Parte comestible (0–1)<Input type="number" min="0" max="1" step="any" className="rounded-xl" value={ing.fraccionComestible} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, fraccionComestible: e.target.value } : p))} placeholder="1 = todo comestible" /></label>
                  <label className="space-y-1 text-xs font-medium">Factor de retención (0–1)<Input type="number" min="0" max="1" step="any" className="rounded-xl" value={ing.factorRetencion} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, factorRetencion: e.target.value } : p))} placeholder="Solo si está documentado" /></label>
                  <label className="space-y-1 text-xs font-medium">Fuente del factor<Input className="rounded-xl" value={ing.fuenteRetencion} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, fuenteRetencion: e.target.value } : p))} placeholder="Documento / tabla" /></label>
                </div>
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setIngredientes(prev => [...prev, ingredienteVacio()])}><Plus className="mr-1 size-3.5" />Añadir ingrediente</Button>
        </div>

        <div className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold"><Layers className="size-4 text-primary" aria-hidden="true" />Subrecetas</p>
          <p className="text-xs text-muted-foreground">Referencia a otra receta maestra por su código. La cantidad se indica en la unidad de salida de la subreceta. Las referencias circulares se bloquean al guardar.</p>
          {subrecetas.map((sub, idx) => {
            const elegida = recetas.find(r => r.id === sub.recetaId);
            return (
              <div key={idx} className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3">
                <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                  <select className={SELECT} aria-label="Subreceta" value={sub.recetaId} onChange={e => {
                    const nueva = recetas.find(r => r.id === e.target.value);
                    setSubrecetas(prev => prev.map((p, i) => i === idx ? { ...p, recetaId: e.target.value, unidad: nueva?.unidadFinal ?? p.unidad } : p));
                  }}>
                    <option value="">Selecciona subreceta…</option>
                    {recetas.filter(r => r.id !== receta?.id).map(r => <option key={r.id} value={r.id}>{r.codigo} · {r.nombre} (v{r.version})</option>)}
                  </select>
                  <Input type="number" min="0" step="any" className="rounded-xl" aria-label="Cantidad de subreceta" placeholder="Cantidad" value={sub.cantidad} onChange={e => setSubrecetas(prev => prev.map((p, i) => i === idx ? { ...p, cantidad: e.target.value } : p))} />
                  <Input className="rounded-xl" aria-label="Unidad de la subreceta" placeholder="Unidad (g, ml…)" value={sub.unidad} onChange={e => setSubrecetas(prev => prev.map((p, i) => i === idx ? { ...p, unidad: e.target.value } : p))} />
                  <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setSubrecetas(prev => prev.filter((_, i) => i !== idx))}><X className="mr-1 size-3.5" />Quitar</Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="space-y-1 text-xs font-medium">Parte comestible (0–1)<Input type="number" min="0" max="1" step="any" className="rounded-xl" value={sub.fraccionComestible} onChange={e => setSubrecetas(prev => prev.map((p, i) => i === idx ? { ...p, fraccionComestible: e.target.value } : p))} placeholder="1 = todo comestible" /></label>
                  <label className="space-y-1 text-xs font-medium">Factor de retención (0–1)<Input type="number" min="0" max="1" step="any" className="rounded-xl" value={sub.factorRetencion} onChange={e => setSubrecetas(prev => prev.map((p, i) => i === idx ? { ...p, factorRetencion: e.target.value } : p))} placeholder="Solo si está documentado" /></label>
                  <label className="space-y-1 text-xs font-medium">Fuente del factor<Input className="rounded-xl" value={sub.fuenteRetencion} onChange={e => setSubrecetas(prev => prev.map((p, i) => i === idx ? { ...p, fuenteRetencion: e.target.value } : p))} placeholder="Documento / tabla" /></label>
                </div>
                {elegida && <p className="text-xs text-muted-foreground">Salida de referencia: {elegida.pesoFinal !== undefined ? `${numero.format(elegida.pesoFinal)} ${elegida.unidadFinal ?? 'g'}` : 'peso neto ± agua'} · Versión {elegida.version}</p>}
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setSubrecetas(prev => [...prev, subrecetaVacia()])}><Plus className="mr-1 size-3.5" />Añadir subreceta</Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Procedimiento de elaboración<Textarea className="rounded-xl" value={procedimiento} onChange={e => setProcedimiento(e.target.value)} rows={4} placeholder="Pasos ordenados de la elaboración…" /></label>
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Equipos utilizados<Textarea className="rounded-xl" value={equipos} onChange={e => setEquipos(e.target.value)} rows={2} placeholder="Ej.: batidora de vaso, horno de convección, sartén…" /></label>
          <label className="space-y-1 text-sm font-medium">Tiempo de elaboración (minutos)<Input type="number" min="0" step="any" className="rounded-xl" value={tiempoMinutos} onChange={e => setTiempoMinutos(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Temperatura de elaboración (°C)<Input type="number" step="any" className="rounded-xl" value={temperatura} onChange={e => setTemperatura(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Condiciones de conservación<Input className="rounded-xl" value={conservacion} onChange={e => setConservacion(e.target.value)} placeholder="Ej.: refrigerado entre 0 y 4 °C" /></label>
          <label className="space-y-1 text-sm font-medium">Vida útil (días)<Input type="number" min="0" step="any" className="rounded-xl" value={vidaUtil} onChange={e => setVidaUtil(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Formato de envasado<Input className="rounded-xl" value={formatoEnvasado} onChange={e => setFormatoEnvasado(e.target.value)} placeholder="Ej.: tarro de vidrio de 500 ml" /></label>
          <label className="space-y-1 text-sm font-medium">Instrucciones de utilización<Input className="rounded-xl" value={instrucciones} onChange={e => setInstrucciones(e.target.value)} placeholder="Ej.: calentar 3 min y servir" /></label>
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Observaciones<Textarea className="rounded-xl" value={observaciones} onChange={e => setObservaciones(e.target.value)} rows={2} placeholder="Observaciones de la receta…" /></label>
        </div>

        <div className="space-y-3 rounded-xl border p-3">
          <p className="text-sm font-semibold">Escandallo económico (módulo 23)</p>
          <p className="text-xs text-muted-foreground">
            El escandallo vigente se recalcula automáticamente con los precios actuales. Elige el método de precio de las materias primas (por lote, último precio de compra, coste medio ponderado o precio de ficha); el método usado se identifica en cada línea. Los importes de mano de obra, energía, envases y otros costes se imputan a una elaboración completa de esta receta.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">Método de precio (global)
              <select className={SELECT} value={metodoPrecio} onChange={e => setMetodoPrecio(e.target.value as MetodoPrecio)}>
                {METODOS_PRECIO.map(m => <option key={m.id} value={m.id}>{m.etiqueta}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium">Unidades vendibles por elaboración<Input type="number" min="0" step="any" className="rounded-xl" value={unidadesVendibles} onChange={e => setUnidadesVendibles(e.target.value)} placeholder="Si se omite: peso final ÷ peso por unidad, o raciones" /></label>
            <label className="space-y-1 text-xs font-medium">Mano de obra (€ por elaboración)<Input type="number" min="0" step="any" className="rounded-xl" value={manoObra} onChange={e => setManoObra(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Coste energético (€ por elaboración)<Input type="number" min="0" step="any" className="rounded-xl" value={costeEnergetico} onChange={e => setCosteEnergetico(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Coste de envases (€ por elaboración)<Input type="number" min="0" step="any" className="rounded-xl" value={costeEnvases} onChange={e => setCosteEnvases(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Otros costes directos (€)<Input type="number" min="0" step="any" className="rounded-xl" value={otrosDirectos} onChange={e => setOtrosDirectos(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Otros costes indirectos (€)<Input type="number" min="0" step="any" className="rounded-xl" value={otrosIndirectos} onChange={e => setOtrosIndirectos(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Precio de venta sin IVA (€ por unidad)<Input type="number" min="0" step="any" className="rounded-xl" value={precioVenta} onChange={e => setPrecioVenta(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium">Tipo de IVA (%)<Input type="number" min="0" max="100" step="any" className="rounded-xl" value={ivaPorcentaje} onChange={e => setIvaPorcentaje(e.target.value)} placeholder="Ej.: 10" /></label>
          </div>
          <label className="block space-y-1 text-xs font-medium">Notas del escandallo<Input className="rounded-xl" value={notasEconomicas} onChange={e => setNotasEconomicas(e.target.value)} placeholder="Ej.: mano de obra estimada con cronómetro en la prueba de cocina" /></label>
          <div className="space-y-1.5">
            <p className="text-xs font-medium">Método de precio por materia prima (opcional; vacío = método global)</p>
            {materias.map(m => (
              <div key={m.id} className="grid items-center gap-2 sm:grid-cols-[1fr_auto]">
                <span className="text-xs text-muted-foreground">{m.nombre} ({m.unidad})</span>
                <select className={`${SELECT} sm:w-64`} aria-label={`Método de precio de ${m.nombre}`} value={metodosPorMateria[m.id] ?? ''} onChange={e => setMetodosPorMateria(prev => ({ ...prev, [m.id]: e.target.value }))}>
                  <option value="">Método global</option>
                  {METODOS_PRECIO.map(mm => <option key={mm.id} value={mm.id}>{mm.etiqueta}</option>)}
                </select>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border p-3">
          <p className="text-sm font-semibold">Ficha técnica manual (módulo 26)</p>
          <p className="text-xs text-muted-foreground">
            Datos que introduce el responsable técnico y que se distinguen de los calculados automáticamente en la ficha técnica. Los criterios microbiológicos exigen fuente documental: nunca se inventan límites ni resultados analíticos.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">Denominación legal<Input className="rounded-xl" value={ftDenominacionLegal} onChange={e => setFtDenominacionLegal(e.target.value)} placeholder={nombre || 'Denominación de la receta'} /></label>
            <label className="space-y-1 text-xs font-medium">Fecha de revisión de la ficha<Input type="date" className="rounded-xl" value={ftFechaRevision} onChange={e => setFtFechaRevision(e.target.value)} /></label>
            <label className="space-y-1 text-xs font-medium sm:col-span-2">Descripción<Textarea className="rounded-xl" value={ftDescripcion} onChange={e => setFtDescripcion(e.target.value)} rows={2} /></label>
            <label className="space-y-1 text-xs font-medium sm:col-span-2">Ingredientes compuestos<Textarea className="rounded-xl" value={ftIngredientesCompuestos} onChange={e => setFtIngredientesCompuestos(e.target.value)} rows={2} placeholder="Composición documentada, si los hay…" /></label>
            <label className="space-y-1 text-xs font-medium">Características organolépticas<Textarea className="rounded-xl" value={ftOrganolepticas} onChange={e => setFtOrganolepticas(e.target.value)} rows={3} placeholder="Aspecto, olor, sabor, textura…" /></label>
            <label className="space-y-1 text-xs font-medium">Características fisicoquímicas<Textarea className="rounded-xl" value={ftFisicoquimicas} onChange={e => setFtFisicoquimicas(e.target.value)} rows={3} placeholder="pH, aw, °Brix… con su fuente" /></label>
            <label className="space-y-1 text-xs font-medium">Criterios microbiológicos (solo documentados)<Textarea className="rounded-xl" value={ftMicrobiologicos} onChange={e => setFtMicrobiologicos(e.target.value)} rows={3} placeholder="Criterios aplicables con respaldo documental…" /></label>
            <label className="space-y-1 text-xs font-medium">Fuente de los criterios microbiológicos<Input className="rounded-xl" value={ftFuenteMicrobiologica} onChange={e => setFtFuenteMicrobiologica(e.target.value)} placeholder="Documento / norma que los respalda" /></label>
            <label className="space-y-1 text-xs font-medium">Condiciones de transporte<Input className="rounded-xl" value={ftTransporte} onChange={e => setFtTransporte(e.target.value)} placeholder="Ej.: refrigerado 0-4 °C" /></label>
            <label className="space-y-1 text-sm font-medium">Población destinataria<Input className="rounded-xl" value={ftPoblacion} onChange={e => setFtPoblacion(e.target.value)} placeholder="Cuando proceda…" /></label>
            <label className="space-y-1 text-xs font-medium">Responsable técnico (identificación)<Input className="rounded-xl" value={ftResponsableTecnico} onChange={e => setFtResponsableTecnico(e.target.value)} placeholder="Nombre y cargo" /></label>
            <label className="space-y-1 text-xs font-medium">Firma del responsable técnico<Input className="rounded-xl" value={ftFirma} onChange={e => setFtFirma(e.target.value)} placeholder="Texto de la firma" /></label>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border p-3">
          <p className="flex items-center gap-2 text-sm font-semibold"><Camera className="size-4 text-primary" aria-hidden="true" />Fotografía (hasta 5 MB)</p>
          <Input type="file" accept="image/jpeg,image/png,image/webp" className="rounded-xl" onChange={e => { void adjuntarFoto(e.target.files?.[0]); e.target.value = ''; }} />
          {fotoUrl && (
            <div className="flex items-start gap-3">
              <img src={fotoUrl} alt="Fotografía de la receta" className="h-24 w-36 rounded-xl border object-cover" />
              <div className="text-sm">
                <p className="font-medium">{fotografia?.nombre}</p>
                <Button type="button" variant="outline" size="sm" className="mt-1 rounded-lg" onClick={() => setFotografia(undefined)}><X className="mr-1 size-3.5" />Quitar fotografía</Button>
              </div>
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">Responsable de la revisión (opcional)<Input className="rounded-xl" value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre del responsable" /></label>
          <label className="space-y-1 text-sm font-medium">Motivo de la versión (opcional)<Input className="rounded-xl" value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej.: ajuste de sal tras prueba de cocina" /></label>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button type="submit" className="rounded-xl" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar receta maestra'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/* ------------------------------ Elaboración desde receta ------------------------------ */

function FormularioElaboracionDesdeReceta({ receta, recetasPorId, materiasPorId, datosPrecios, onCerrar, onGuardado }: {
  receta: Receta;
  recetasPorId: Map<string, Receta>;
  materiasPorId: Map<string, MateriaPrima>;
  datosPrecios: DatosPrecios | null;
  onCerrar: () => void;
  onGuardado: (mensaje: string) => Promise<void>;
}) {
  const [establecimientoId, setEstablecimientoId] = useState('');
  const [establecimientos, setEstablecimientos] = useState<{ id: string; nombre: string }[]>([]);
  const [numeroLoteProducto, setNumeroLoteProducto] = useState('');
  const [responsable, setResponsable] = useState('');
  const [fecha, setFecha] = useState(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [modo, setModo] = useState<'peso' | 'raciones' | 'unidades' | 'formula'>('formula');
  const [pesoObjetivo, setPesoObjetivo] = useState(receta.pesoFinal !== undefined ? String(receta.pesoFinal) : '');
  const [racionesObjetivo, setRacionesObjetivo] = useState(receta.raciones !== undefined ? String(receta.raciones) : '');
  const [unidadesObjetivo, setUnidadesObjetivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const { ambitoInventario } = await import('@/lib/services/empresaHelper');
        const ambito = await ambitoInventario();
        setEstablecimientos(ambito.establecimientos ?? []);
        if ((ambito.establecimientos ?? []).length === 1) setEstablecimientoId(ambito.establecimientos[0].id);
      } catch { /* se muestra el error al guardar */ }
    })();
  }, []);

  const escalada = useMemo(() => {
    try {
      if (modo === 'formula') return escalarReceta(receta, recetasPorId, materiasPorId, { pesoFinal: receta.pesoFinal ?? 0, unidadFinal: receta.unidadFinal ?? 'g' });
      if (modo === 'peso') {
        const peso = Number(pesoObjetivo.replace(',', '.'));
        if (!pesoObjetivo.trim() || !Number.isFinite(peso) || peso <= 0) return null;
        return escalarReceta(receta, recetasPorId, materiasPorId, { pesoFinal: peso, unidadFinal: receta.unidadFinal ?? 'g' });
      }
      if (modo === 'unidades') {
        const unidades = Number(unidadesObjetivo.replace(',', '.'));
        if (!unidadesObjetivo.trim() || !Number.isFinite(unidades) || unidades <= 0) return null;
        return escalarReceta(receta, recetasPorId, materiasPorId, { pesoFinal: unidades * (receta.pesoUnidad ?? 0), unidadFinal: receta.unidadFinal ?? 'g' });
      }
      const raciones = Number(racionesObjetivo.replace(',', '.'));
      if (!racionesObjetivo.trim() || !Number.isFinite(raciones) || raciones <= 0) return null;
      return escalarReceta(receta, recetasPorId, materiasPorId, { raciones });
    } catch { return null; }
  }, [modo, pesoObjetivo, racionesObjetivo, unidadesObjetivo, receta, recetasPorId, materiasPorId]);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      if (!establecimientoId) throw new Error('Selecciona el establecimiento.');
      if (!numeroLoteProducto.trim()) throw new Error('Indica el lote del producto terminado.');
      if (!responsable.trim()) throw new Error('Indica el responsable de la elaboración.');
      if (modo === 'unidades' && (!unidadesObjetivo.trim() || !Number.isFinite(Number(unidadesObjetivo.replace(',', '.'))) || Number(unidadesObjetivo.replace(',', '.')) <= 0)) {
        throw new Error('Indica un número de unidades válido (mayor que cero).');
      }
      if (!escalada) throw new Error('Indica un peso final, un número de raciones o un número de unidades válido para escalar la receta.');
      const ingredientesStock = escalada.resolucion.ingredientes.map(i => ({
        materiaPrimaId: i.materiaPrimaId,
        cantidad: i.cantidad,
        estrategia: 'FEFO' as const,
      }));
      // Escandallo histórico (módulo 23): copia inmutable de los costes del
      // momento de elaborar, escalada a la cantidad producida. Los costes
      // fijos de elaboración se prorratean por el factor de escalado.
      const escandalloHistorico = datosPrecios
        ? (() => {
            const factor = escalada.factor;
            const recetaEscalada: Receta = {
              ...receta,
              economia: receta.economia ? {
                ...receta.economia,
                manoObra: receta.economia.manoObra !== undefined ? receta.economia.manoObra * factor : undefined,
                costeEnergetico: receta.economia.costeEnergetico !== undefined ? receta.economia.costeEnergetico * factor : undefined,
                costeEnvases: receta.economia.costeEnvases !== undefined ? receta.economia.costeEnvases * factor : undefined,
                otrosDirectos: receta.economia.otrosDirectos !== undefined ? receta.economia.otrosDirectos * factor : undefined,
                otrosIndirectos: receta.economia.otrosIndirectos !== undefined ? receta.economia.otrosIndirectos * factor : undefined,
                unidadesVendibles: receta.economia.unidadesVendibles !== undefined ? receta.economia.unidadesVendibles * factor : undefined,
              } : undefined,
            };
            return calcularEscandallo(recetaEscalada, escalada.resolucion, materiasPorId, datosPrecios, { pesoFinal: escalada.pesoFinal });
          })()
        : undefined;
      // Foto histórica de alérgenos (módulo 24): copia inmutable del mapa y
      // del detalle por grupo en el momento de elaborar. Nunca se recalcula
      // cuando cambian las fichas técnicas de las materias primas.
      const calculoActual = calcularRecetaMaestra(receta, recetasPorId, materiasPorId);
      const materiasFinalesMap = new Map<string, { materiaPrimaId: string; nombre: string; ruta: string[] }>();
      for (const d of calculoActual.resolucion.detalle) {
        if (!materiasFinalesMap.has(d.materiaPrimaId)) {
          materiasFinalesMap.set(d.materiaPrimaId, { materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, ruta: d.ruta });
        }
      }
      const alergenosSnapshot: SnapshotAlergenos = {
        fecha: new Date().toISOString(),
        mapa: calculoActual.alergenos,
        detalle: calculoActual.alergenosDetalle,
        materiasFinales: [...materiasFinalesMap.values()],
      };
      await stockService.registrarElaboracionAmbito({
        establecimientoId,
        nombreProducto: receta.nombre,
        numeroLoteProducto: numeroLoteProducto.trim(),
        unidadProducto: escalada.unidadFinal,
        cantidadProducida: escalada.pesoFinal,
        ingredientes: ingredientesStock,
        responsable: responsable.trim(),
        fecha: fecha ? new Date(fecha).toISOString() : undefined,
        observaciones: `Elaborado desde la receta maestra ${receta.codigo} v${receta.version} (rev. ${receta.fechaRevision}).`,
        recetaId: receta.id,
        recetaCodigo: receta.codigo,
        recetaVersion: receta.version,
        recetaFechaRevision: receta.fechaRevision,
        recetaSnapshot: JSON.parse(JSON.stringify(receta)) as unknown,
        escandalloSnapshot: escandalloHistorico ? JSON.parse(JSON.stringify(escandalloHistorico)) as unknown : undefined,
        alergenosSnapshot: JSON.parse(JSON.stringify(alergenosSnapshot)) as unknown,
      });
      await onGuardado(`Elaboración registrada desde ${receta.codigo} v${receta.version}. Se han descontado las materias primas finales y creado el producto terminado.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la elaboración.');
    } finally { setGuardando(false); }
  }

  return (
    <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
      <form onSubmit={guardar} className="space-y-4">
        <DialogHeader>
          <DialogTitle>Elaborar desde {receta.codigo} · {receta.nombre}</DialogTitle>
          <DialogDescription>
            Versión {receta.version} (revisión {fechaCorta(receta.fechaRevision)}). Se descontarán las materias primas finales (resolviendo las subrecetas) y se guardará una copia inmutable de la fórmula aplicada.
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">Establecimiento<select required className={SELECT} value={establecimientoId} onChange={e => setEstablecimientoId(e.target.value)}><option value="">Selecciona…</option>{establecimientos.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
          <label className="space-y-1 text-sm font-medium">Responsable<Input required className="rounded-xl" value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre del responsable" /></label>
          <label className="space-y-1 text-sm font-medium">Lote del producto terminado<Input required className="rounded-xl" value={numeroLoteProducto} onChange={e => setNumeroLoteProducto(e.target.value)} placeholder="Ej.: PT-2026-001" /></label>
          <label className="space-y-1 text-sm font-medium">Fecha de elaboración<Input type="datetime-local" className="rounded-xl" value={fecha} onChange={e => setFecha(e.target.value)} /></label>
        </div>

        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm font-semibold">Cantidad a elaborar</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium">
              <input type="radio" name="modo-elaboracion" checked={modo === 'formula'} onChange={() => setModo('formula')} /> Fórmula de la receta
            </label>
            <label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium">
              <input type="radio" name="modo-elaboracion" checked={modo === 'peso'} onChange={() => setModo('peso')} /> Peso final objetivo
            </label>
            <label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium">
              <input type="radio" name="modo-elaboracion" checked={modo === 'raciones'} onChange={() => setModo('raciones')} /> Nº de raciones
            </label>
            {receta.pesoUnidad ? (
              <label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium">
                <input type="radio" name="modo-elaboracion" checked={modo === 'unidades'} onChange={() => setModo('unidades')} /> Por unidades
              </label>
            ) : null}
          </div>
          {modo === 'peso' && (
            <label className="block space-y-1 text-sm font-medium">Peso final objetivo ({receta.unidadFinal ?? 'g'})<Input type="number" min="0" step="any" className="rounded-xl" value={pesoObjetivo} onChange={e => setPesoObjetivo(e.target.value)} /></label>
          )}
          {modo === 'raciones' && (
            <label className="block space-y-1 text-sm font-medium">Número de raciones{receta.pesoRacion ? ` (gramaje ${numero.format(receta.pesoRacion)} ${receta.unidadFinal ?? 'g'})` : ''}<Input type="number" min="0" step="any" className="rounded-xl" value={racionesObjetivo} onChange={e => setRacionesObjetivo(e.target.value)} /></label>
          )}
          {modo === 'unidades' && receta.pesoUnidad && (
            <label className="block space-y-1 text-sm font-medium">Número de unidades (1 unidad = {receta.pesoUnidad} {receta.unidadFinal ?? 'g'})<Input type="number" min="0" step="any" className="rounded-xl" value={unidadesObjetivo} onChange={e => setUnidadesObjetivo(e.target.value)} /></label>
          )}
          {escalada ? (
            <div className="space-y-1 text-sm">
              <p>Factor de escalado: <span className="font-semibold tabular-nums">×{numero.format(escalada.factor)}</span> · Peso inicial: <span className="tabular-nums">{numero.format(escalada.pesoInicial)} {escalada.unidadFinal}</span> · Peso final: <span className="tabular-nums">{numero.format(escalada.pesoFinal)} {escalada.unidadFinal}</span></p>
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {escalada.resolucion.detalle.map((d, i) => (
                  <li key={i}>{d.nombre}: {numero.format(d.cantidad)} {d.unidad}{d.ruta.length > 1 ? ` (vía ${d.ruta.join(' → ')})` : ''}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="flex items-start gap-2 text-sm text-amber-800"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />Indica un peso final, un número de raciones o un número de unidades válido. Si la receta no tiene peso final de referencia, complétalo en su ficha.</p>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button type="submit" className="rounded-xl" disabled={guardando || !escalada}>{guardando ? 'Registrando…' : 'Registrar elaboración'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
