import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, ClipboardList, Plus, Printer, Salad, Search, Trash2, X } from 'lucide-react';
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
import { menuService, valorarMenu, TIPOS_MENU, etiquetaTipoMenu } from '@/lib/services/menuService';
import type { MenuColectividad, ValoracionMenu, TipoMenu } from '@/lib/services/menuService';
import { ambitoInventario } from '@/lib/services/empresaHelper';
import { recetaService } from '@/lib/services/recetaService';
import type { Receta } from '@/lib/services/recetaService';
import { GRUPOS_ALERGENOS } from '@/lib/alergenos';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const fechaCorta = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });

const fmt = (v?: number, unidad = '') => v !== undefined ? `${numero.format(v)}${unidad ? ` ${unidad}` : ''}` : '—';

export default function Menus() {
  const [menus, setMenus] = useState<MenuColectividad[]>([]);
  const [recetas, setRecetas] = useState<Receta[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [seleccionadoId, setSeleccionadoId] = useState('');
  const [valoracion, setValoracion] = useState<ValoracionMenu | null>(null);
  const [cargando, setCargando] = useState(true);
  const [valorando, setValorando] = useState(false);
  const [error, setError] = useState('');
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<MenuColectividad | null>(null);
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [accionConfirmacion, setAccionConfirmacion] = useState<((texto: string) => Promise<void>) | null>(null);
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const [generandoOrdenes, setGenerandoOrdenes] = useState(false);
  const [establecimientosMenu, setEstablecimientosMenu] = useState<{ id: string; nombre: string }[]>([]);

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [m, r] = await Promise.all([menuService.listarMenus(), recetaService.listarRecetas()]);
      setMenus(m); setRecetas(r);
      if (m.length && !m.some(x => x.id === seleccionadoId)) setSeleccionadoId(m[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los menús.');
    } finally { setCargando(false); }
  }, [seleccionadoId]);

  useEffect(() => { void cargar(); }, [cargar]);

  useEffect(() => {
    void (async () => {
      try {
        const ambito = await ambitoInventario();
        setEstablecimientosMenu(ambito.establecimientos ?? []);
      } catch { /* se muestra el error al generar */ }
    })();
  }, []);

  // Selección inicial desde el buscador global (?menu=<id>).
  useEffect(() => {
    const id = searchParams.get('menu');
    if (id && menus.some(m => m.id === id)) setSeleccionadoId(id);
  }, [searchParams, menus]);

  useEffect(() => {
    if (!seleccionadoId) { setValoracion(null); return; }
    let vigente = true;
    setValorando(true);
    void (async () => {
      try {
        const v = await menuService.valorarMenuPorId(seleccionadoId);
        if (vigente) setValoracion(v);
      } catch (err) {
        if (vigente) { setValoracion(null); setError(err instanceof Error ? err.message : 'No se pudo valorar el menú.'); }
      } finally { if (vigente) setValorando(false); }
    })();
    return () => { vigente = false; };
  }, [seleccionadoId]);

  const visibles = useMemo(() => {
    const filtro = normalizar(busqueda.trim());
    return menus.filter(m => normalizar([m.nombre, etiquetaTipoMenu(m.tipo), m.colectivo ?? '', m.grupoEdad ?? ''].join(' ')).includes(filtro));
  }, [menus, busqueda]);

  const seleccionado = menus.find(m => m.id === seleccionadoId);

  function pedirConfirmacion(solicitud: SolicitudConfirmacion, accion: (texto: string) => Promise<void>) {
    setConfirmacion(solicitud);
    setAccionConfirmacion(() => accion);
  }

  function eliminar(menu: MenuColectividad) {
    pedirConfirmacion({
      titulo: `Archivar el menú «${menu.nombre}»`,
      descripcion: 'El menú dejará de estar disponible en los listados. Esta acción queda registrada en la auditoría.',
      textoConfirmar: 'Archivar menú',
      etiquetaCampo: 'Motivo del archivado',
      obligatorio: true,
      destructivo: true,
    }, async () => {
      try {
        await menuService.eliminarMenu(menu.id);
        toast({ title: 'Menú archivado' });
        setSeleccionadoId('');
        await cargar();
      } catch (err) {
        toast({ title: 'No se pudo archivar el menú', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
      }
    });
  }

  async function generarOrdenes(menu: MenuColectividad, soloFecha?: string) {
    if (generandoOrdenes) return;
    if (!establecimientosMenu.length) {
      toast({ title: 'Sin establecimientos', description: 'Crea o selecciona un establecimiento en Empresas y establecimientos antes de generar órdenes.', variant: 'destructive' });
      return;
    }
    const establecimientoId = establecimientosMenu.length === 1 ? establecimientosMenu[0].id : establecimientosMenu[0].id;
    pedirConfirmacion({
      titulo: `Generar órdenes desde «${menu.nombre}»`,
      descripcion: soloFecha
        ? `Se creará una orden por plato del día ${soloFecha.split('-').reverse().join('/')} (${menu.comensales ?? 1} comensal(es) previstos), escalada desde las recetas maestras.`
        : `Se creará una orden por plato de todo el menú (${menu.dias.length} día(s), ${menu.comensales ?? 1} comensal(es) previstos), escalada desde las recetas maestras.`,
      etiquetaCampo: 'Responsable de las elaboraciones',
      obligatorio: true,
      textoConfirmar: 'Generar órdenes',
    }, async responsable => {
      setGenerandoOrdenes(true);
      try {
        const ordenes = await menuService.generarOrdenesDesdeMenu(menu.id, {
          establecimientoId,
          responsable,
          soloFecha,
        });
        toast({
          title: `${ordenes.length} orden(es) generada(s)`,
          description: ordenes.map(o => o.codigo).join(', '),
        });
        const v = await menuService.valorarMenuPorId(menu.id);
        setValoracion(v);
      } catch (err) {
        toast({ title: 'No se pudieron generar las órdenes', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
      } finally { setGenerandoOrdenes(false); }
    });
  }

  function imprimirMenu() {
    if (!valoracion) return;
    const ventana = window.open('', '_blank', 'width=900,height=700');
    if (!ventana) return;
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const diasHtml = valoracion.dias.map(dia => `
      <h2>${esc(fechaCorta(dia.fecha))}</h2>
      ${dia.comidas.map(comida => `<h3>${esc(comida.nombre)}</h3><ul>${comida.platos.map(p => `<li>${esc(p.codigo)} · ${esc(p.nombre)} (${numero.format(p.racionesPorComensal)} ración(es)) — ${p.nutrientes.energiaKcal !== undefined ? `${numero.format(p.nutrientes.energiaKcal)} kcal` : 'energía desconocida'}</li>`).join('')}</ul>`).join('')}
      <p><strong>Total del día:</strong> ${dia.nutrientes.energiaKcal !== undefined ? `${numero.format(dia.nutrientes.energiaKcal)} kcal` : '—'} · Proteínas: ${fmt(dia.nutrientes.proteinas, 'g')} · Fibra: ${fmt(dia.nutrientes.fibra, 'g')} · Sal: ${fmt(dia.nutrientes.sal, 'g')}</p>`).join('');
    ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Menú ${esc(valoracion.menu.nombre)}</title><style>body{font-family:Arial,sans-serif;color:#111;margin:16px}h1{color:#8B1C3A}h2{margin-top:18px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 8px;text-align:left}</style></head><body>
      <h1>Menú: ${esc(valoracion.menu.nombre)}</h1>
      <p>${esc(etiquetaTipoMenu(valoracion.menu.tipo))}${valoracion.menu.colectivo ? ` · Colectivo: ${esc(valoracion.menu.colectivo)}` : ''}${valoracion.menu.grupoEdad ? ` · Grupo de edad: ${esc(valoracion.menu.grupoEdad)}` : ''}${valoracion.menu.comensales ? ` · Comensales previstos: ${valoracion.menu.comensales}` : ''}</p>
      ${diasHtml}
      <h2>Media diaria por comensal</h2>
      <p>Energía: ${fmt(valoracion.mediaDiaria.energiaKcal, 'kcal')} · Proteínas: ${fmt(valoracion.mediaDiaria.proteinas, 'g')} · Fibra: ${fmt(valoracion.mediaDiaria.fibra, 'g')} · Sal: ${fmt(valoracion.mediaDiaria.sal, 'g')}</p>
      ${valoracion.fuentesObjetivos ? `<p><strong>Fuente de los objetivos:</strong> ${esc(valoracion.fuentesObjetivos)}</p>` : '<p>Sin objetivos configurados: no se muestran desviaciones.</p>'}
      <p><small>Documento generado desde las recetas maestras registradas. No inventa recomendaciones nutricionales ni requisitos legales.</small></p>
      <script>window.onload=function(){window.focus();window.print();};</script></body></html>`);
    ventana.document.close();
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Salad className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Valoración nutricional de menús</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Planificación y valoración de menús para colectividades (diarios, semanales, mensuales, escolares, escuelas infantiles, residencias y dietas especiales) desde las recetas maestras.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <AyudaContextual titulo="Menús de colectividades" ruta="/ayuda" ancla="menus">
            <p>Crea un menú con días, comidas y platos (recetas maestras). La valoración calcula la composición por plato, comida, día y periodo, la media diaria por comensal y por grupo de edad, la distribución de la energía y las desviaciones frente a tus objetivos configurados.</p>
            <p className="mt-2">Desde el menú puedes generar las órdenes de elaboración de un día o de todo el periodo (una por plato, escaladas a los comensales previstos). Los objetivos exigen fuente y versión: este módulo no inventa recomendaciones nutricionales ni requisitos legales.</p>
          </AyudaContextual>
          <Button variant="outline" className="rounded-xl" onClick={imprimirMenu} disabled={!valoracion}>
            <Printer className="mr-2 size-4" />Imprimir menú
          </Button>
          <Button className="rounded-xl" onClick={() => setCreando(true)} disabled={!recetas.length}>
            <Plus className="mr-2 size-4" />Nuevo menú
          </Button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="overflow-hidden rounded-2xl">
          <CardContent className="p-0">
            <div className="border-b p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
                <Input className="rounded-xl pl-9" aria-label="Buscar menús" placeholder="Buscar por nombre, tipo o colectivo…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
              </div>
            </div>
            {cargando ? <p role="status" className="p-4 text-sm text-muted-foreground">Cargando menús…</p>
              : !visibles.length ? <p className="p-6 text-center font-medium">{menus.length ? 'Ningún menú coincide con la búsqueda.' : 'Todavía no hay menús. Crea el primero desde tus recetas maestras.'}</p>
              : (
                <ul className="divide-y">
                  {visibles.map(m => (
                    <li key={m.id}>
                      <button type="button" className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-accent ${m.id === seleccionadoId ? 'bg-primary/5' : ''}`} onClick={() => setSeleccionadoId(m.id)}>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{m.nombre}</span>
                          <span className="block text-xs text-muted-foreground">{etiquetaTipoMenu(m.tipo)} · {m.dias.length} día(s){m.colectivo ? ` · ${m.colectivo}` : ''}</span>
                        </span>
                        <Badge variant="outline" className="shrink-0 rounded-lg">{m.dias.length} d</Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          {valorando ? <p role="status" className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">Valorando el menú…</p>
            : !valoracion || !seleccionado ? <p className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">Selecciona un menú para ver su valoración nutricional.</p>
            : (
              <>
                <Card className="rounded-2xl">
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <CardTitle>{seleccionado.nombre}</CardTitle>
                        <CardDescription>
                          {etiquetaTipoMenu(seleccionado.tipo)}{seleccionado.colectivo ? ` · Colectivo: ${seleccionado.colectivo}` : ''}{seleccionado.grupoEdad ? ` · Grupo de edad: ${seleccionado.grupoEdad}` : ''}{seleccionado.comensales ? ` · ${seleccionado.comensales} comensales previstos` : ''}
                        </CardDescription>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button className="rounded-xl" disabled={generandoOrdenes} onClick={() => void generarOrdenes(seleccionado)}>
                          <ClipboardList className="mr-2 size-4" />Generar órdenes
                        </Button>
                        <Button variant="outline" className="rounded-xl" onClick={() => setEditando(seleccionado)}>Editar</Button>
                        <Button variant="outline" className="rounded-xl text-red-700" onClick={() => eliminar(seleccionado)}><Trash2 className="mr-2 size-4" />Archivar</Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="rounded-xl border p-3">
                        <p className="text-xs font-medium text-muted-foreground">Energía media diaria</p>
                        <p className="text-xl font-bold tabular-nums">{fmt(valoracion.mediaDiaria.energiaKcal, 'kcal')}</p>
                      </div>
                      <div className="rounded-xl border p-3">
                        <p className="text-xs font-medium text-muted-foreground">Proteínas / día</p>
                        <p className="text-xl font-bold tabular-nums">{fmt(valoracion.mediaDiaria.proteinas, 'g')}</p>
                      </div>
                      <div className="rounded-xl border p-3">
                        <p className="text-xs font-medium text-muted-foreground">Fibra / día</p>
                        <p className="text-xl font-bold tabular-nums">{fmt(valoracion.mediaDiaria.fibra, 'g')}</p>
                      </div>
                      <div className="rounded-xl border p-3">
                        <p className="text-xs font-medium text-muted-foreground">Sal / día</p>
                        <p className="text-xl font-bold tabular-nums">{fmt(valoracion.mediaDiaria.sal, 'g')}</p>
                      </div>
                    </div>

                    {valoracion.desviaciones.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-sm font-semibold">Desviaciones frente a los objetivos configurados</p>
                        <p className="text-xs text-muted-foreground">Fuente: {valoracion.fuentesObjetivos ?? 'sin identificar'} · Tolerancia: {seleccionado.objetivos?.toleranciaPorcentaje ?? 10} %</p>
                        <div className="overflow-x-auto rounded-xl border">
                          <Table>
                            <TableHeader><TableRow><TableHead>Nutriente</TableHead><TableHead className="text-right">Objetivo</TableHead><TableHead className="text-right">Media diaria</TableHead><TableHead className="text-right">Desviación</TableHead><TableHead>Estado</TableHead></TableRow></TableHeader>
                            <TableBody>
                              {valoracion.desviaciones.map((d, i) => (
                                <TableRow key={i}>
                                  <TableCell>{d.nutriente}</TableCell>
                                  <TableCell className="text-right tabular-nums">{numero.format(d.objetivo)}</TableCell>
                                  <TableCell className="text-right tabular-nums">{numero.format(d.valor)}</TableCell>
                                  <TableCell className="text-right tabular-nums">{d.desviacionPorcentaje > 0 ? '+' : ''}{numero.format(d.desviacionPorcentaje)} %</TableCell>
                                  <TableCell><Badge className={d.dentroDeObjetivo ? 'border-0 bg-emerald-100 text-emerald-800' : 'border-0 bg-amber-100 text-amber-800'}>{d.dentroDeObjetivo ? 'Dentro del objetivo' : 'Fuera del objetivo'}</Badge></TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-xl bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                        Sin objetivos configurados con fuente: no se muestran desviaciones. Este módulo no inventa recomendaciones nutricionales.
                      </p>
                    )}

                    <div className="space-y-2">
                      <p className="flex items-center gap-2 text-sm font-semibold"><CalendarDays className="size-4 text-primary" aria-hidden="true" />Detalle por día</p>
                      {valoracion.dias.map(dia => (
                        <div key={dia.fecha} className="rounded-xl border p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold">{fechaCorta(dia.fecha)}</p>
                            <Button variant="outline" size="sm" className="rounded-lg" disabled={generandoOrdenes} onClick={() => void generarOrdenes(seleccionado, dia.fecha)}>
                              <ClipboardList className="mr-1.5 size-3.5" />Órdenes del día
                            </Button>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">
                            Energía: {fmt(dia.nutrientes.energiaKcal, 'kcal')} · Proteínas: {fmt(dia.nutrientes.proteinas, 'g')} · Fibra: {fmt(dia.nutrientes.fibra, 'g')} · Sal: {fmt(dia.nutrientes.sal, 'g')}
                            {dia.distribucionEnergia.grasas !== undefined ? ` · Distribución: grasas ${numero.format(dia.distribucionEnergia.grasas)} %, hidratos ${numero.format(dia.distribucionEnergia.hidratos ?? 0)} %, proteínas ${numero.format(dia.distribucionEnergia.proteinas ?? 0)} %` : ''}
                            {dia.desconocidos.length ? ` · Nutrientes desconocidos: ${dia.desconocidos.join(', ')}` : ''}
                          </p>
                          <ul className="mt-2 space-y-1 text-sm">
                            {dia.comidas.map((comida, ci) => (
                              <li key={ci}>
                                <span className="font-medium">{comida.nombre}:</span>{' '}
                                {comida.platos.map(p => `${p.codigo} ${p.nombre} (${numero.format(p.racionesPorComensal)} r.)`).join(' · ') || 'sin platos'}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>

                    <div className="grid gap-4 lg:grid-cols-2">
                      <div className="space-y-2">
                        <p className="text-sm font-semibold">Frecuencia de grupos de alimentos</p>
                        <ul className="space-y-1 text-sm">
                          {valoracion.frecuenciaGrupos.map(f => (
                            <li key={f.grupo} className="flex justify-between rounded-lg border px-3 py-1.5"><span>{f.grupo}</span><span className="tabular-nums">{f.apariciones}</span></li>
                          ))}
                        </ul>
                      </div>
                      <div className="space-y-2">
                        <p className="text-sm font-semibold">Matriz de alérgenos del menú</p>
                        <div className="flex flex-wrap gap-1.5">
                          {GRUPOS_ALERGENOS.map(g => {
                            const estado = valoracion.alergenosMenu[g.codigo];
                            const clase = estado === 'ingrediente' ? 'bg-red-100 text-red-800' : estado === 'trazas' ? 'bg-amber-100 text-amber-800' : estado === 'contaminacion_cruzada' ? 'bg-orange-100 text-orange-800' : estado === 'ausencia_documentada' ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground';
                            return <Badge key={g.codigo} className={`border-0 ${clase}`}>{g.simbolo} · {estado === 'sin_declarar' ? 'sin declarar' : estado.replace('_', ' ')}</Badge>;
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-sm font-semibold">Listado de compras ({seleccionado.comensales ?? 1} comensal(es) previstos)</p>
                      <ul className="grid gap-1 text-sm sm:grid-cols-2">
                        {valoracion.listadoCompras.map(c => (
                          <li key={c.materiaPrimaId} className="flex justify-between rounded-lg border px-3 py-1.5"><span>{c.nombre}</span><span className="tabular-nums">{numero.format(c.cantidad)} {c.unidad}</span></li>
                        ))}
                      </ul>
                      {valoracion.ordenesRelacionadas.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                          Órdenes relacionadas: {valoracion.ordenesRelacionadas.map(o => `${o.codigo} (${o.recetaCodigo}, ${o.estado}${o.origenMenuFecha ? `, ${o.origenMenuFecha.split('-').reverse().join('/')} ${o.origenMenuComida ?? ''}` : ''})`).join(' · ')}. <Link className="font-semibold text-primary hover:underline" to="/ordenes">Ver órdenes de elaboración</Link>
                        </p>
                      )}
                      {valoracion.advertencias.map((a, i) => (
                        <p key={i} className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{a}</p>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </>
            )}
        </div>
      </div>

      {(creando || editando) && (
        <FormularioMenu
          menu={editando ?? undefined}
          recetas={recetas}
          onCerrar={() => { setCreando(false); setEditando(null); }}
          onGuardado={async mensaje => {
            toast({ title: mensaje });
            setCreando(false); setEditando(null);
            await cargar();
          }}
        />
      )}

      <ConfirmacionDialog
        solicitud={confirmacion}
        onCancelar={() => { setConfirmacion(null); setAccionConfirmacion(null); }}
        onConfirmar={async texto => {
          const accion = accionConfirmacion;
          setConfirmacion(null); setAccionConfirmacion(null);
          if (accion) await accion(texto);
        }}
      />
    </div>
  );
}

/* ------------------------------ Formulario de menú ------------------------------ */

interface PlatoForm { recetaId: string; raciones: string }
interface ComidaForm { nombre: string; platos: PlatoForm[] }
interface DiaForm { fecha: string; comidas: ComidaForm[] }

function FormularioMenu({ menu, recetas, onCerrar, onGuardado }: {
  menu?: MenuColectividad;
  recetas: Receta[];
  onCerrar: () => void;
  onGuardado: (mensaje: string) => Promise<void>;
}) {
  const [nombre, setNombre] = useState(menu?.nombre ?? '');
  const [tipo, setTipo] = useState<TipoMenu>(menu?.tipo ?? 'semanal');
  const [colectivo, setColectivo] = useState(menu?.colectivo ?? '');
  const [grupoEdad, setGrupoEdad] = useState(menu?.grupoEdad ?? '');
  const [comensales, setComensales] = useState(menu?.comensales !== undefined ? String(menu.comensales) : '');
  const [observaciones, setObservaciones] = useState(menu?.observaciones ?? '');
  const [dias, setDias] = useState<DiaForm[]>(
    menu?.dias.length
      ? menu.dias.map(d => ({
          fecha: d.fecha,
          comidas: d.comidas.map(c => ({
            nombre: c.nombre,
            platos: c.platos.map(p => ({ recetaId: p.recetaId, raciones: String(p.racionesPorComensal) })),
          })),
        }))
      : [{ fecha: new Date().toISOString().slice(0, 10), comidas: [{ nombre: 'Comida', platos: [{ recetaId: '', raciones: '1' }] }] }],
  );
  const [objEnergia, setObjEnergia] = useState(menu?.objetivos?.energiaKcalDia !== undefined ? String(menu.objetivos.energiaKcalDia) : '');
  const [objProteinas, setObjProteinas] = useState(menu?.objetivos?.proteinasDia !== undefined ? String(menu.objetivos.proteinasDia) : '');
  const [objFibra, setObjFibra] = useState(menu?.objetivos?.fibraDia !== undefined ? String(menu.objetivos.fibraDia) : '');
  const [objSal, setObjSal] = useState(menu?.objetivos?.salDia !== undefined ? String(menu.objetivos.salDia) : '');
  const [objGrasas, setObjGrasas] = useState(menu?.objetivos?.grasasDia !== undefined ? String(menu.objetivos.grasasDia) : '');
  const [objHidratos, setObjHidratos] = useState(menu?.objetivos?.hidratosDia !== undefined ? String(menu.objetivos.hidratosDia) : '');
  const [tolerancia, setTolerancia] = useState(menu?.objetivos?.toleranciaPorcentaje !== undefined ? String(menu.objetivos.toleranciaPorcentaje) : '10');
  const [fuenteObjetivos, setFuenteObjetivos] = useState(menu?.objetivos?.fuente ?? '');
  const [versionFuente, setVersionFuente] = useState(menu?.objetivos?.versionFuente ?? '');
  const [responsableObj, setResponsableObj] = useState(menu?.objetivos?.responsable ?? '');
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
      const hayObjetivos = [objEnergia, objProteinas, objFibra, objSal, objGrasas, objHidratos].some(v => v.trim() !== '');
      const guardado = await menuService.guardarMenu({
        nombre: nombre.trim(),
        tipo,
        colectivo: colectivo.trim() || undefined,
        grupoEdad: grupoEdad.trim() || undefined,
        comensales: num(comensales),
        dias: dias.map(d => ({
          fecha: d.fecha,
          comidas: d.comidas.map(c => ({
            nombre: c.nombre.trim(),
            platos: c.platos.map(p => ({ recetaId: p.recetaId, racionesPorComensal: num(p.raciones) ?? NaN })),
          })),
        })),
        objetivos: hayObjetivos ? {
          energiaKcalDia: num(objEnergia), proteinasDia: num(objProteinas), fibraDia: num(objFibra),
          salDia: num(objSal), grasasDia: num(objGrasas), hidratosDia: num(objHidratos),
          toleranciaPorcentaje: num(tolerancia),
          fuente: fuenteObjetivos.trim() || undefined,
          versionFuente: versionFuente.trim() || undefined,
          responsable: responsableObj.trim() || undefined,
        } : undefined,
        observaciones: observaciones.trim() || undefined,
      }, menu?.id);
      await onGuardado(menu ? `Menú «${guardado.nombre}» actualizado.` : `Menú «${guardado.nombre}» creado.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el menú.');
    } finally { setGuardando(false); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onCerrar(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
        <form onSubmit={guardar} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{menu ? 'Editar menú' : 'Nuevo menú de colectividades'}</DialogTitle>
            <DialogDescription>
              Planifica días, comidas y platos desde las recetas maestras. Los objetivos nutricionales los configuras tú, identificando la fuente y la versión: el módulo no inventa recomendaciones.
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">Nombre del menú
              <Input required className="rounded-xl" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Menú escolar semana 1" />
            </label>
            <label className="space-y-1 text-sm font-medium">Tipo de menú
              <select className={SELECT} value={tipo} onChange={e => setTipo(e.target.value as TipoMenu)}>
                {TIPOS_MENU.map(t => <option key={t.id} value={t.id}>{t.etiqueta}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">Colectivo destinatario
              <Input className="rounded-xl" value={colectivo} onChange={e => setColectivo(e.target.value)} placeholder="Ej.: escolares, residentes…" />
            </label>
            <label className="space-y-1 text-sm font-medium">Grupo de edad
              <Input className="rounded-xl" value={grupoEdad} onChange={e => setGrupoEdad(e.target.value)} placeholder="Ej.: 6-12 años" />
            </label>
            <label className="space-y-1 text-sm font-medium">Comensales previstos
              <Input type="number" min="1" step="1" className="rounded-xl" value={comensales} onChange={e => setComensales(e.target.value)} placeholder="Para el listado de compras" />
            </label>
            <label className="space-y-1 text-sm font-medium">Observaciones
              <Input className="rounded-xl" value={observaciones} onChange={e => setObservaciones(e.target.value)} />
            </label>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-semibold">Días, comidas y platos</p>
            {dias.map((dia, di) => (
              <div key={di} className="space-y-2 rounded-xl border p-3">
                <div className="flex items-center gap-2">
                  <Input type="date" className="w-44 rounded-xl" aria-label={`Fecha del día ${di + 1}`} value={dia.fecha} onChange={e => setDias(prev => prev.map((d, i) => i === di ? { ...d, fecha: e.target.value } : d))} />
                  <Button type="button" variant="outline" size="sm" className="rounded-lg text-red-700" onClick={() => setDias(prev => prev.filter((_, i) => i !== di))}><Trash2 className="size-3.5" /></Button>
                </div>
                {dia.comidas.map((comida, ci) => (
                  <div key={ci} className="space-y-2 rounded-lg bg-muted/40 p-2">
                    <div className="flex items-center gap-2">
                      <Input className="w-48 rounded-xl" aria-label={`Nombre de la comida ${ci + 1}`} value={comida.nombre} onChange={e => setDias(prev => prev.map((d, i) => i === di ? { ...d, comidas: d.comidas.map((c, j) => j === ci ? { ...c, nombre: e.target.value } : c) } : d))} placeholder="Desayuno, comida, cena…" />
                      <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setDias(prev => prev.map((d, i) => i === di ? { ...d, comidas: d.comidas.map((c, j) => j === ci ? { ...c, platos: [...c.platos, { recetaId: '', raciones: '1' }] } : c) } : d))}>
                        <Plus className="mr-1 size-3.5" />Plato
                      </Button>
                      <Button type="button" variant="outline" size="sm" className="rounded-lg text-red-700" onClick={() => setDias(prev => prev.map((d, i) => i === di ? { ...d, comidas: d.comidas.filter((_, j) => j !== ci) } : d))}><X className="size-3.5" /></Button>
                    </div>
                    {comida.platos.map((plato, pi) => (
                      <div key={pi} className="grid gap-2 sm:grid-cols-[1fr_130px_auto]">
                        <select className={SELECT} aria-label={`Receta del plato ${pi + 1}`} value={plato.recetaId} onChange={e => setDias(prev => prev.map((d, i) => i === di ? { ...d, comidas: d.comidas.map((c, j) => j === ci ? { ...c, platos: c.platos.map((p, k) => k === pi ? { ...p, recetaId: e.target.value } : p) } : c) } : d))}>
                          <option value="">Selecciona receta…</option>
                          {recetas.map(r => <option key={r.id} value={r.id}>{r.codigo} · {r.nombre}</option>)}
                        </select>
                        <Input type="number" min="0" step="any" className="rounded-xl" aria-label={`Raciones por comensal del plato ${pi + 1}`} placeholder="Raciones/comensal" value={plato.raciones} onChange={e => setDias(prev => prev.map((d, i) => i === di ? { ...d, comidas: d.comidas.map((c, j) => j === ci ? { ...c, platos: c.platos.map((p, k) => k === pi ? { ...p, raciones: e.target.value } : p) } : c) } : d))} />
                        <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setDias(prev => prev.map((d, i) => i === di ? { ...d, comidas: d.comidas.map((c, j) => j === ci ? { ...c, platos: c.platos.filter((_, k) => k !== pi) } : c) } : d))}><X className="size-3.5" /></Button>
                      </div>
                    ))}
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setDias(prev => prev.map((d, i) => i === di ? { ...d, comidas: [...d.comidas, { nombre: 'Comida', platos: [{ recetaId: '', raciones: '1' }] }] } : d))}>
                  <Plus className="mr-1 size-3.5" />Añadir comida
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setDias(prev => [...prev, { fecha: new Date().toISOString().slice(0, 10), comidas: [{ nombre: 'Comida', platos: [{ recetaId: '', raciones: '1' }] }] }])}>
              <Plus className="mr-1 size-3.5" />Añadir día
            </Button>
          </div>

          <div className="space-y-3 rounded-xl border p-3">
            <p className="text-sm font-semibold">Objetivos nutricionales (opcionales, con fuente obligatoria)</p>
            <p className="text-xs text-muted-foreground">Configura los valores de referencia para el colectivo destinatario identificando la fuente y la versión. Sin fuente no se guardan objetivos y no se muestran desviaciones.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="space-y-1 text-xs font-medium">Energía (kcal/día)<Input type="number" min="0" step="any" className="rounded-xl" value={objEnergia} onChange={e => setObjEnergia(e.target.value)} /></label>
              <label className="space-y-1 text-xs font-medium">Proteínas (g/día)<Input type="number" min="0" step="any" className="rounded-xl" value={objProteinas} onChange={e => setObjProteinas(e.target.value)} /></label>
              <label className="space-y-1 text-xs font-medium">Fibra (g/día)<Input type="number" min="0" step="any" className="rounded-xl" value={objFibra} onChange={e => setObjFibra(e.target.value)} /></label>
              <label className="space-y-1 text-xs font-medium">Sal (g/día)<Input type="number" min="0" step="any" className="rounded-xl" value={objSal} onChange={e => setObjSal(e.target.value)} /></label>
              <label className="space-y-1 text-xs font-medium">Grasas (g/día)<Input type="number" min="0" step="any" className="rounded-xl" value={objGrasas} onChange={e => setObjGrasas(e.target.value)} /></label>
              <label className="space-y-1 text-xs font-medium">Hidratos (g/día)<Input type="number" min="0" step="any" className="rounded-xl" value={objHidratos} onChange={e => setObjHidratos(e.target.value)} /></label>
              <label className="space-y-1 text-xs font-medium">Tolerancia (%)<Input type="number" min="0" max="100" step="any" className="rounded-xl" value={tolerancia} onChange={e => setTolerancia(e.target.value)} /></label>
              <label className="space-y-1 text-xs font-medium">Fuente de los objetivos<Input className="rounded-xl" value={fuenteObjetivos} onChange={e => setFuenteObjetivos(e.target.value)} placeholder="Documento / guía utilizada" /></label>
              <label className="space-y-1 text-xs font-medium">Versión de la fuente<Input className="rounded-xl" value={versionFuente} onChange={e => setVersionFuente(e.target.value)} placeholder="Ej.: edición 2024" /></label>
              <label className="space-y-1 text-xs font-medium">Responsable de la configuración<Input className="rounded-xl" value={responsableObj} onChange={e => setResponsableObj(e.target.value)} /></label>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
            <Button type="submit" className="rounded-xl" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar menú'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
