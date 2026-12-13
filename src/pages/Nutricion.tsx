import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, Calculator, CheckCircle2, ChefHat, Download, FileSpreadsheet, Pencil,
  Plus, Salad, Search, Trash2, Upload, X,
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
import { exportToCSV } from '@/lib/services/csvExport';
import { estadoNutricional, etiquetaProcedencia, validarComposicion } from '@/lib/nutricion';
import type { Elaboracion, MateriaPrima, ProductoTerminado } from '@/db/schema';
import {
  calcularNutricionElaboracion, nutricionService,
} from '@/lib/services/nutricionService';
import { calcularRecetaMaestra } from '@/lib/services/recetaService';
import type { DatosReceta, IngredienteReceta, Receta } from '@/lib/services/nutricionService';
import {
  aplicarImportacionNutricional, plantillaCSV, previsualizarImportacionNutricional,
} from '@/lib/services/nutricionImportService';
import type { VistaPreviaImportacion } from '@/lib/services/nutricionImportService';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

interface IngredienteForm {
  materiaPrimaId: string;
  cantidad: string;
  fraccionComestible: string;
  factorRetencion: string;
  fuenteRetencion: string;
}

const ingredienteVacio = (): IngredienteForm => ({ materiaPrimaId: '', cantidad: '', fraccionComestible: '', factorRetencion: '', fuenteRetencion: '' });

export default function Nutricion() {
  const [materias, setMaterias] = useState<MateriaPrima[]>([]);
  const [recetas, setRecetas] = useState<Receta[]>([]);
  const [elaboraciones, setElaboraciones] = useState<Elaboracion[]>([]);
  const [productos, setProductos] = useState<ProductoTerminado[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('');
  const [recetaEditando, setRecetaEditando] = useState<Receta | 'nueva' | null>(null);
  const [recetaSeleccionadaId, setRecetaSeleccionadaId] = useState('');
  const [elaboracionSeleccionadaId, setElaboracionSeleccionadaId] = useState('');
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [accionConfirmacion, setAccionConfirmacion] = useState<(() => Promise<void>) | null>(null);
  const [vistaImportacion, setVistaImportacion] = useState<VistaPreviaImportacion | null>(null);
  const [importando, setImportando] = useState(false);
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [m, r, e, p] = await Promise.all([
        nutricionService.materias(),
        nutricionService.listarRecetas(),
        nutricionService.elaboraciones(),
        nutricionService.productosTerminados(),
      ]);
      setMaterias(m); setRecetas(r); setElaboraciones(e); setProductos(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la valoración nutricional.');
    } finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const materiasPorId = useMemo(() => new Map(materias.map(m => [m.id, m])), [materias]);

  const cobertura = useMemo(() => {
    let completas = 0, incompletas = 0, sinDatos = 0, validadas = 0;
    for (const m of materias) {
      const estado = estadoNutricional(m.nutricion);
      if (estado === 'completa') completas++;
      else if (estado === 'incompleta') incompletas++;
      else sinDatos++;
      if (m.nutricion?.validada) validadas++;
    }
    return { total: materias.length, completas, incompletas, sinDatos, validadas };
  }, [materias]);

  const visibles = useMemo(() => {
    const termino = normalizar(busqueda.trim());
    return materias.filter(m => {
      if (filtroEstado && estadoNutricional(m.nutricion) !== filtroEstado) return false;
      if (!termino) return true;
      return normalizar(`${m.nombre} ${m.codigo ?? ''} ${m.ean ?? ''} ${m.categoria ?? ''} ${m.nutricion?.fuente ?? ''}`).includes(termino);
    });
  }, [materias, busqueda, filtroEstado]);

  const recetasPorId = useMemo(() => new Map(recetas.map(r => [r.id, r])), [recetas]);
  const recetaSeleccionada = recetas.find(r => r.id === recetaSeleccionadaId);
  const resultadoReceta = useMemo(
    () => recetaSeleccionada ? calcularRecetaMaestra(recetaSeleccionada, recetasPorId, materiasPorId).nutricional : null,
    [recetaSeleccionada, recetasPorId, materiasPorId],
  );

  const elaboracionSeleccionada = elaboraciones.find(e => e.id === elaboracionSeleccionadaId);
  const resultadoElaboracion = useMemo(
    () => elaboracionSeleccionada ? calcularNutricionElaboracion(elaboracionSeleccionada, materiasPorId) : null,
    [elaboracionSeleccionada, materiasPorId],
  );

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

  async function manejarArchivoImportacion(archivo?: File) {
    if (!archivo) return;
    setImportando(true);
    try {
      const vista = await previsualizarImportacionNutricional(archivo);
      setVistaImportacion(vista);
    } catch (e) {
      toast({ title: 'No se pudo leer el archivo', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally { setImportando(false); }
  }

  async function aplicarImportacion() {
    if (!vistaImportacion) return;
    setImportando(true);
    try {
      const { aplicadas, omitidas } = await aplicarImportacionNutricional(vistaImportacion);
      toast({ title: 'Importación aplicada', description: `${aplicadas} composición(es) guardada(s)${omitidas ? ` · ${omitidas} fila(s) omitida(s) por errores` : ''}.` });
      setVistaImportacion(null);
      await cargar();
    } catch (e) {
      toast({ title: 'No se pudo aplicar la importación', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally { setImportando(false); }
  }

  function descargarPlantilla() {
    const blob = new Blob(['\uFEFF' + plantillaCSV()], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'plantilla-nutricion.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportarResultadoReceta() {
    if (!resultadoReceta || !recetaSeleccionada) return;
    exportToCSV(filasExportacionNutricional(resultadoReceta), `nutricion-${recetaSeleccionada.nombre.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`);
  }

  function exportarResultadoElaboracion() {
    if (!resultadoElaboracion || !elaboracionSeleccionada) return;
    exportToCSV(filasExportacionNutricional(resultadoElaboracion), `nutricion-elaboracion-${elaboracionSeleccionada.numeroLoteProducto.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`);
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Salad className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              Valoración nutricional
              <AyudaContextual texto="Composición por 100 g o 100 ml de cada materia prima, con procedencia documentada. El motor calcula recetas y elaboraciones sin inventar valores: lo desconocido se muestra como «No disponible» y bloquea la validación definitiva." />
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Composición de materias primas, cálculo de recetas y elaboraciones, importación CSV/Excel y validaciones automáticas. Todo local, sin servicios externos.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="rounded-xl" onClick={descargarPlantilla}><Download className="mr-2 size-4" />Plantilla CSV</Button>
          <label className="inline-flex">
            <input type="file" accept=".csv,.xlsx,.xls" className="sr-only" disabled={importando} onChange={e => { void manejarArchivoImportacion(e.target.files?.[0]); e.target.value = ''; }} />
            <span className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-input bg-background px-4 text-sm font-medium hover:bg-accent">
              <Upload className="mr-2 size-4" />{importando ? 'Procesando…' : 'Importar CSV/Excel'}
            </span>
          </label>
        </div>
      </header>

      {error && (
        <div role="alert" className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" className="rounded-xl" onClick={() => void cargar()}>Reintentar</Button>
        </div>
      )}

      {!cargando && !error && (
        <div className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-4">
          <div className="rounded-2xl border bg-card p-3 sm:p-4">
            <p className="text-xs font-medium text-muted-foreground sm:text-sm">Materias primas</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{cobertura.total}</p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 sm:p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-800 sm:text-sm"><CheckCircle2 className="size-4" aria-hidden="true" />Composición completa</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-900">{cobertura.completas}</p>
            <p className="text-xs text-emerald-700">{cobertura.validadas} validada(s) definitivamente</p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 sm:p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-amber-800 sm:text-sm"><AlertTriangle className="size-4" aria-hidden="true" />Incompleta</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-amber-900">{cobertura.incompletas}</p>
            <p className="text-xs text-amber-700">Faltan datos esenciales o hay incoherencias</p>
          </div>
          <div className="rounded-2xl border bg-card p-3 sm:p-4">
            <p className="text-xs font-medium text-muted-foreground sm:text-sm">Sin datos nutricionales</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{cobertura.sinDatos}</p>
            <p className="text-xs text-muted-foreground">Completa la ficha desde Materias primas</p>
          </div>
        </div>
      )}

      <Card className="overflow-hidden rounded-2xl">
        <CardHeader>
          <CardTitle>Composición nutricional de materias primas</CardTitle>
          <CardDescription>
            Procedencia, fecha, versión y responsable de cada composición. Un valor en blanco es «desconocido»; un 0 solo consta cuando la fuente lo declara.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid gap-3 border-b p-4 sm:grid-cols-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input className="rounded-xl pl-9" aria-label="Buscar materias primas" placeholder="Buscar por nombre, código, EAN o fuente…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </div>
            <select className={SELECT} aria-label="Filtrar por estado nutricional" value={filtroEstado} onChange={e => setFiltroEstado(e.target.value)}>
              <option value="">Todos los estados</option>
              <option value="completa">Composición completa</option>
              <option value="incompleta">Incompleta</option>
              <option value="sin_datos">Sin datos</option>
            </select>
          </div>
          {cargando ? <p role="status" className="p-6 text-sm text-muted-foreground">Cargando valoración nutricional…</p>
            : !visibles.length ? <p className="p-6 text-sm text-muted-foreground">{materias.length ? 'No hay materias primas con estos filtros.' : 'Todavía no hay materias primas registradas.'}</p>
            : (
              <div className="table-responsive">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>Materia prima</TableHead>
                      <TableHead>Base</TableHead>
                      <TableHead>Energía</TableHead>
                      <TableHead>Procedencia</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibles.map(m => {
                      const estado = estadoNutricional(m.nutricion);
                      const validacion = validarComposicion(m.nutricion);
                      const energia = m.nutricion?.valores.energiaKcal !== undefined
                        ? `${numero.format(m.nutricion.valores.energiaKcal)} kcal`
                        : m.nutricion?.valores.energiaKj !== undefined
                          ? `${numero.format(m.nutricion.valores.energiaKj)} kJ`
                          : '—';
                      return (
                        <TableRow key={m.id}>
                          <TableCell className="min-w-44">
                            <p className="font-semibold">{m.nombre}</p>
                            <p className="text-xs text-muted-foreground">{m.codigo ?? ''}{m.ean ? ` · EAN ${m.ean}` : ''}</p>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{m.nutricion ? (m.nutricion.base === '100g' ? '100 g' : '100 ml') : '—'}</TableCell>
                          <TableCell className="whitespace-nowrap tabular-nums">{energia}</TableCell>
                          <TableCell className="min-w-40 text-sm">
                            {m.nutricion?.procedencia?.tipo || m.nutricion?.fuente
                              ? <>{etiquetaProcedencia(m.nutricion.procedencia?.tipo)}{m.nutricion.procedencia?.fecha ? ` · ${m.nutricion.procedencia.fecha}` : ''}{m.nutricion.procedencia?.version ? ` · ${m.nutricion.procedencia.version}` : ''}</>
                              : <span className="text-muted-foreground">Sin procedencia registrada</span>}
                          </TableCell>
                          <TableCell>
                            {estado === 'completa'
                              ? <Badge className="rounded-full bg-emerald-100 text-emerald-900 hover:bg-emerald-100">{m.nutricion?.validada ? 'Validada' : 'Completa'}</Badge>
                              : estado === 'incompleta'
                                ? <Badge variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-amber-900">Incompleta</Badge>
                                : <Badge variant="outline" className="rounded-full text-muted-foreground">Sin datos</Badge>}
                            {validacion.bloqueantes.length > 0 && estado !== 'sin_datos' && (
                              <p className="mt-1 max-w-56 text-xs text-red-700">{validacion.bloqueantes[0]}</p>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              <Button asChild variant="outline" size="sm" className="rounded-lg">
                                <Link to={`/materias-primas?materia=${encodeURIComponent(m.id)}`}><Pencil className="mr-1.5 size-3.5" />Editar ficha</Link>
                              </Button>
                              {estado === 'completa' && !m.nutricion?.validada && (
                                <Button
                                  variant="outline" size="sm" className="rounded-lg"
                                  onClick={() => pedirConfirmacion(
                                    {
                                      titulo: 'Validar composición definitivamente',
                                      descripcion: `¿Validar definitivamente la composición nutricional de «${m.nombre}»? Quedará registrado el responsable y la fecha.`,
                                      etiquetaCampo: 'Responsable de la validación',
                                      obligatorio: true,
                                      textoConfirmar: 'Validar',
                                    },
                                    async responsable => {
                                      await nutricionService.validarComposicionMateria(m.id, responsable);
                                      toast({ title: 'Composición validada', description: m.nombre });
                                      await cargar();
                                    },
                                  )}
                                ><CheckCircle2 className="mr-1.5 size-3.5" />Validar</Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          {!cargando && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{visibles.length} de {materias.length} materias primas</p>}
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2"><ChefHat className="size-5 text-primary" aria-hidden="true" />Recetas maestras y productos elaborados</CardTitle>
            <CardDescription>
              Fórmula con cantidades, parte comestible, rendimiento, pérdidas/ganancias de agua, raciones y envase. Las subrecetas se resuelven recursivamente. Gestiona la ficha completa (procedimiento, equipos, conservación, versiones) en <Link to="/recetas" className="font-medium text-primary underline-offset-4 hover:underline">Recetas maestras</Link>.
            </CardDescription>
          </div>
          <Button className="rounded-xl" onClick={() => setRecetaEditando('nueva')} disabled={cargando || !!error}><Plus className="mr-2 size-4" />Nueva receta</Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {cargando ? <p role="status" className="text-sm text-muted-foreground">Cargando recetas…</p>
            : !recetas.length ? <p className="text-sm text-muted-foreground">Todavía no hay recetas. Crea la primera para calcular su valoración nutricional.</p>
            : (
              <>
                <div className="grid gap-3 sm:grid-cols-[2fr_auto_auto]">
                  <select className={SELECT} aria-label="Seleccionar receta" value={recetaSeleccionadaId} onChange={e => setRecetaSeleccionadaId(e.target.value)}>
                    <option value="">Selecciona una receta para ver su cálculo…</option>
                    {recetas.map(r => <option key={r.id} value={r.id}>{r.codigo ? `${r.codigo} · ` : ''}{r.nombre}{r.validada ? ' · validada' : ''}</option>)}
                  </select>
                  {recetaSeleccionada && (
                    <>
                      <Button variant="outline" className="rounded-xl" onClick={() => setRecetaEditando(recetaSeleccionada)}><Pencil className="mr-2 size-4" />Editar</Button>
                      <Button variant="outline" className="rounded-xl hover:text-destructive" onClick={() => pedirConfirmacion(
                        {
                          titulo: 'Archivar receta',
                          descripcion: `¿Archivar la receta «${recetaSeleccionada.nombre}»? No se borrará físicamente y podrás seguir consultando las elaboraciones ya registradas.`,
                          textoConfirmar: 'Archivar', destructivo: true,
                        },
                        async () => {
                          await nutricionService.eliminarReceta(recetaSeleccionada.id);
                          toast({ title: 'Receta archivada' });
                          setRecetaSeleccionadaId('');
                          await cargar();
                        },
                      )}><Trash2 className="mr-2 size-4" />Archivar</Button>
                    </>
                  )}
                </div>
                {recetaSeleccionada && resultadoReceta && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{recetaSeleccionada.nombre}</p>
                      {recetaSeleccionada.validada
                        ? <Badge className="rounded-full bg-emerald-100 text-emerald-900 hover:bg-emerald-100">Validada{recetaSeleccionada.validadaPor ? ` por ${recetaSeleccionada.validadaPor}` : ''}</Badge>
                        : <Badge variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-amber-900">Sin validar definitivamente</Badge>}
                      <span className="text-xs text-muted-foreground">{recetaSeleccionada.ingredientes.length} ingrediente(s)</span>
                    </div>
                    <NutricionResultados resultado={resultadoReceta} />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" className="rounded-xl" onClick={exportarResultadoReceta}><Download className="mr-2 size-4" />Exportar CSV</Button>
                      {!recetaSeleccionada.validada && (
                        <Button
                          className="rounded-xl"
                          disabled={!resultadoReceta.completa}
                          onClick={() => pedirConfirmacion(
                            {
                              titulo: 'Validar receta definitivamente',
                              descripcion: '¿Validar definitivamente esta receta? Solo es posible cuando todos los ingredientes tienen composición completa.',
                              etiquetaCampo: 'Responsable de la validación',
                              obligatorio: true,
                              textoConfirmar: 'Validar receta',
                            },
                            async responsable => {
                              await nutricionService.validarReceta(recetaSeleccionada.id, responsable);
                              toast({ title: 'Receta validada definitivamente' });
                              await cargar();
                            },
                          )}
                        ><CheckCircle2 className="mr-2 size-4" />Validar definitivamente</Button>
                      )}
                      {!resultadoReceta.completa && (
                        <span className="self-center text-xs text-red-700">La validación está bloqueada: faltan datos esenciales en algún ingrediente.</span>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Calculator className="size-5 text-primary" aria-hidden="true" />Nutrición de elaboraciones registradas</CardTitle>
          <CardDescription>
            Calcula la valoración de una elaboración ya registrada en Movimientos, con sus lotes reales (FEFO/FIFO) y su trazabilidad. No modifica ningún registro.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!cargando && !elaboraciones.length && <p className="text-sm text-muted-foreground">Todavía no hay elaboraciones registradas. Regístralas desde «Movimientos de almacén → Elaboración».</p>}
          {elaboraciones.length > 0 && (
            <>
              <select className={SELECT} aria-label="Seleccionar elaboración" value={elaboracionSeleccionadaId} onChange={e => setElaboracionSeleccionadaId(e.target.value)}>
                <option value="">Selecciona una elaboración…</option>
                {elaboraciones.map(el => {
                  const prod = productos.find(p => p.id === el.productoTerminadoId);
                  return <option key={el.id} value={el.id}>{prod?.nombre ?? 'Producto terminado'} · Lote {el.numeroLoteProducto} · {fechaHora(el.fecha)}</option>;
                })}
              </select>
              {elaboracionSeleccionada && resultadoElaboracion && (
                <div className="space-y-3">
                  <NutricionResultados resultado={resultadoElaboracion} />
                  <Button variant="outline" className="rounded-xl" onClick={exportarResultadoElaboracion}><Download className="mr-2 size-4" />Exportar CSV</Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!recetaEditando} onOpenChange={open => { if (!open) setRecetaEditando(null); }}>
        {recetaEditando && (
          <FormularioReceta
            receta={recetaEditando === 'nueva' ? null : recetaEditando}
            materias={materias}
            onCerrar={() => setRecetaEditando(null)}
            onGuardado={async mensaje => {
              toast({ title: mensaje });
              setRecetaEditando(null);
              await cargar();
            }}
          />
        )}
      </Dialog>

      <Dialog open={!!vistaImportacion} onOpenChange={open => { if (!open) setVistaImportacion(null); }}>
        {vistaImportacion && (
          <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle>Vista previa de la importación</DialogTitle>
              <DialogDescription>
                Archivo «{vistaImportacion.nombreArchivo}»: {vistaImportacion.validas} fila(s) válida(s), {vistaImportacion.conErrores} con errores, {vistaImportacion.duplicadas} duplicada(s). Las celdas vacías se guardan como «desconocido», nunca se inventan valores. Revisa antes de aplicar.
              </DialogDescription>
            </DialogHeader>
            <div className="table-responsive rounded-xl border">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow><TableHead>Fila</TableHead><TableHead>Materia prima</TableHead><TableHead>Resultado</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {vistaImportacion.filas.map(f => (
                    <TableRow key={f.numero}>
                      <TableCell className="tabular-nums">{f.numero}</TableCell>
                      <TableCell className="min-w-36">
                        <p className="font-medium">{f.materiaPrimaNombre ?? f.identificacion}</p>
                        <p className="text-xs text-muted-foreground">{f.identificacion}</p>
                      </TableCell>
                      <TableCell className="min-w-48 text-sm">
                        {f.errores.length
                          ? <span className="text-red-700">{f.errores.join(' ')}</span>
                          : <span className="text-emerald-700">Lista para importar</span>}
                        {f.advertencias.map((a, i) => <p key={i} className="mt-0.5 text-xs text-amber-700">{a}</p>)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" className="rounded-xl" onClick={() => setVistaImportacion(null)} disabled={importando}>Cancelar</Button>
              <Button className="rounded-xl" onClick={() => void aplicarImportacion()} disabled={importando || vistaImportacion.validas === 0}>
                <FileSpreadsheet className="mr-2 size-4" />{importando ? 'Aplicando…' : `Aplicar ${vistaImportacion.validas} composición(es)`}
              </Button>
            </DialogFooter>
          </DialogContent>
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

function FormularioReceta({ receta, materias, onCerrar, onGuardado }: {
  receta: Receta | null;
  materias: MateriaPrima[];
  onCerrar: () => void;
  onGuardado: (mensaje: string) => Promise<void>;
}) {
  const [nombre, setNombre] = useState(receta?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(receta?.descripcion ?? '');
  const [notas, setNotas] = useState('');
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
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const num = (texto: string) => {
    const limpio = texto.trim().replace(',', '.');
    return limpio === '' ? undefined : Number(limpio);
  };

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      const ingredientesDatos: IngredienteReceta[] = ingredientes.map(i => {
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
      const datos: DatosReceta = {
        nombre: nombre.trim(),
        descripcion: [descripcion.trim(), notas.trim()].filter(Boolean).join(' — ') || undefined,
        ingredientes: ingredientesDatos,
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
        // Se conservan los metadatos de la receta maestra (módulo 22) que este
        // formulario rápido no edita: categoría, subrecetas, procedimiento…
        categoria: receta?.categoria,
        subrecetas: receta?.subrecetas,
        pesoInicial: receta?.pesoInicial,
        mermas: receta?.mermas,
        procedimiento: receta?.procedimiento,
        equipos: receta?.equipos,
        tiempoMinutos: receta?.tiempoMinutos,
        temperaturaCelsius: receta?.temperaturaCelsius,
        condicionesConservacion: receta?.condicionesConservacion,
        vidaUtilDias: receta?.vidaUtilDias,
        formatoEnvasado: receta?.formatoEnvasado,
        instruccionesUtilizacion: receta?.instruccionesUtilizacion,
        fotografia: receta?.fotografia,
        observaciones: receta?.observaciones,
        productoTerminadoId: receta?.productoTerminadoId,
        elaboracionId: receta?.elaboracionId,
        validada: receta?.validada,
        validadaPor: receta?.validadaPor,
        fechaValidacion: receta?.fechaValidacion,
      };
      await nutricionService.guardarReceta(datos, receta?.id);
      await onGuardado(receta ? 'Receta actualizada' : 'Receta creada');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la receta.');
    } finally { setGuardando(false); }
  }

  return (
    <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
      <form onSubmit={guardar} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{receta ? 'Editar receta' : 'Nueva receta'}</DialogTitle>
          <DialogDescription>Indica cantidades, parte comestible y parámetros de elaboración. Los factores de retención solo se aplican si están documentados.</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">Nombre de la receta / producto<Input required className="rounded-xl" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Salsa de tomate casera" /></label>
          <label className="space-y-1 text-sm font-medium">Descripción (opcional)<Input className="rounded-xl" value={descripcion} onChange={e => setDescripcion(e.target.value)} placeholder="Ej.: Salsa para pasta, lote familiar" /></label>
          <label className="space-y-1 text-sm font-medium">Peso final real<Input type="number" min="0" step="any" className="rounded-xl" value={pesoFinal} onChange={e => setPesoFinal(e.target.value)} placeholder="Si se omite, se usa el neto ± agua" /></label>
          <label className="space-y-1 text-sm font-medium">Unidad del peso final<select className={SELECT} value={unidadFinal} onChange={e => setUnidadFinal(e.target.value === 'ml' ? 'ml' : 'g')}><option value="g">Gramos (g)</option><option value="ml">Mililitros (ml)</option></select></label>
          <label className="space-y-1 text-sm font-medium">Densidad final (g/ml)<Input type="number" min="0" step="any" className="rounded-xl" value={densidadFinal} onChange={e => setDensidadFinal(e.target.value)} placeholder="Para expresar por 100 ml" /></label>
          <label className="space-y-1 text-sm font-medium">Energía declarada del producto (kcal)<Input type="number" min="0" step="any" className="rounded-xl" value={energiaDeclaradaKcal} onChange={e => setEnergiaDeclaradaKcal(e.target.value)} placeholder="Para comparar con la calculada" /></label>
          <label className="space-y-1 text-sm font-medium">Pérdida de agua (g)<Input type="number" min="0" step="any" className="rounded-xl" value={perdidaAgua} onChange={e => setPerdidaAgua(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Ganancia de agua (g)<Input type="number" min="0" step="any" className="rounded-xl" value={gananciaAgua} onChange={e => setGananciaAgua(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Número de raciones<Input type="number" min="0" step="any" className="rounded-xl" value={raciones} onChange={e => setRaciones(e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Peso de la ración<Input type="number" min="0" step="any" className="rounded-xl" value={pesoRacion} onChange={e => setPesoRacion(e.target.value)} placeholder="En la unidad final" /></label>
          <label className="space-y-1 text-sm font-medium">Peso por unidad/envase<Input type="number" min="0" step="any" className="rounded-xl" value={pesoUnidad} onChange={e => setPesoUnidad(e.target.value)} placeholder="En la unidad final" /></label>
          <label className="space-y-1 text-sm font-medium">Peso del envase (g, informativo)<Input type="number" min="0" step="any" className="rounded-xl" value={pesoEnvase} onChange={e => setPesoEnvase(e.target.value)} /></label>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-semibold">Ingredientes</p>
          {ingredientes.map((ing, idx) => {
            const materia = materias.find(m => m.id === ing.materiaPrimaId);
            const estado = materia ? estadoNutricional(materia.nutricion) : null;
            return (
              <div key={idx} className="space-y-2 rounded-xl border p-3">
                <div className="grid gap-2 sm:grid-cols-[2fr_1fr_auto]">
                  <select required className={SELECT} aria-label="Ingrediente" value={ing.materiaPrimaId} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, materiaPrimaId: e.target.value } : p))}>
                    <option value="">Selecciona materia prima…</option>
                    {materias.map(m => <option key={m.id} value={m.id}>{m.nombre} ({m.unidad})</option>)}
                  </select>
                  <Input required type="number" min="0" step="any" className="rounded-xl" aria-label="Cantidad" placeholder={materia ? `Cantidad (${materia.unidad})` : 'Cantidad'} value={ing.cantidad} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, cantidad: e.target.value } : p))} />
                  <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={ingredientes.length === 1} onClick={() => setIngredientes(prev => prev.filter((_, i) => i !== idx))}><X className="mr-1 size-3.5" />Quitar</Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="space-y-1 text-xs font-medium">Parte comestible (0–1)<Input type="number" min="0" max="1" step="any" className="rounded-xl" value={ing.fraccionComestible} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, fraccionComestible: e.target.value } : p))} placeholder="1 = todo comestible" /></label>
                  <label className="space-y-1 text-xs font-medium">Factor de retención (0–1)<Input type="number" min="0" max="1" step="any" className="rounded-xl" value={ing.factorRetencion} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, factorRetencion: e.target.value } : p))} placeholder="Solo si está documentado" /></label>
                  <label className="space-y-1 text-xs font-medium">Fuente del factor<Input className="rounded-xl" value={ing.fuenteRetencion} onChange={e => setIngredientes(prev => prev.map((p, i) => i === idx ? { ...p, fuenteRetencion: e.target.value } : p))} placeholder="Documento / tabla" /></label>
                </div>
                {materia && (
                  <p className="text-xs">
                    {estado === 'completa' && <span className="text-emerald-700">Composición completa ({materia.nutricion?.base === '100ml' ? 'por 100 ml' : 'por 100 g'})</span>}
                    {estado === 'incompleta' && <span className="text-amber-700">Composición incompleta: el cálculo será parcial.</span>}
                    {estado === 'sin_datos' && <span className="text-red-700">Sin composición nutricional: completa su ficha en Materias primas.</span>}
                  </p>
                )}
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setIngredientes(prev => [...prev, ingredienteVacio()])}><Plus className="mr-1 size-3.5" />Añadir ingrediente</Button>
        </div>

        <label className="block space-y-1 text-sm font-medium">Notas adicionales (opcional)<Textarea className="rounded-xl" value={notas} onChange={e => setNotas(e.target.value)} rows={2} placeholder="Observaciones de la receta…" /></label>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button type="submit" className="rounded-xl" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar receta'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
