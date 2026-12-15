import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowDownToLine, ArrowRight, ArrowUpRight, Box, CalendarClock, CalendarDays, CircleDollarSign, ClipboardList, Clock, Database, Package, Play, ReceiptText, RefreshCw, Salad, ShieldAlert, Truck, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PanelGraficos } from '@/components/PanelGraficos';
import { AyudaContextual } from '@/components/AyudaContextual';
import { dashboardService, tieneCoste, type PanelDatos } from '@/lib/services/dashboardService';
import { estadoLote } from '@/lib/services/loteService';
import { conUbicacionVisible } from '@/lib/ubicacionLote';
import { ejecutarEjemploBizcocho } from '@/lib/ejemplo-flujo-bizcocho';
import type { Lote, Movimiento } from '@/db/schema';

const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 9 });
const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const fecha = (s?: string) => s && Number.isFinite(Date.parse(s)) ? new Date(s).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'Sin registrar';
const dia = (s: string) => s.slice(0, 10).split('-').reverse().join('/');
const enlaceLote = (id: string) => `/lotes?lote=${encodeURIComponent(id)}`;
const enlaceMateria = (id: string) => `/materias-primas?materia=${encodeURIComponent(id)}`;
type Fila = { id: string; titulo: string; descripcion: string; valor?: string; enlace?: string; movimiento?: Movimiento };
const tipos: Record<Movimiento['tipo'], string> = { entrada: 'Entrada', salida: 'Consumo', ajuste: 'Ajuste', merma: 'Merma o retirada', devolucion: 'Devolución', transferencia: 'Transferencia' };

function indicadores(datos: PanelDatos) {
  const productos = new Map(datos.catalogo.map(m => [m.id, m.nombre]));
  const lotes = new Map(datos.lotes.map(l => [l.id, l]));
  const sedes = new Map(datos.establecimientos.map(s => [s.id, s]));
  const nombre = (id: string) => productos.get(id) ?? 'Producto no disponible en el catálogo';
  const filaLote = (l: Lote): Fila => {
    const sede = sedes.get(l.establecimientoId);
    const { ubicacionVisible } = conUbicacionVisible(l, sede);
    return { id: l.id, titulo: `${nombre(l.materiaPrimaId)} · ${l.numeroLote}`, descripcion: [estadoLote(l).texto, `Fecha: ${dia(l.fechaCaducidad)}`, sede?.nombre, ubicacionVisible].filter(Boolean).join(' · '), valor: `${numero.format(l.cantidadActual)} ${l.unidad}`, enlace: enlaceLote(l.id) };
  };
  const filaMovimiento = (m: Movimiento): Fila => {
    const lote = lotes.get(m.loteId);
    return { id: m.id, titulo: `${tipos[m.tipo]} · ${nombre(m.materiaPrimaId)}`, descripcion: [fecha(m.createdAt), lote?.numeroLote, m.motivo, m.usuarioId].filter(Boolean).join(' · '), valor: `${m.cantidad > 0 ? '+' : ''}${numero.format(m.cantidad)} ${m.unidad}`, enlace: lote && !lote.deletedAt ? enlaceLote(lote.id) : undefined, movimiento: m };
  };
  const unicos = (lista: Lote[]) => new Set(lista.map(l => l.materiaPrimaId)).size;
  const entradas = datos.movimientos.filter(m => m.tipo === 'entrada' && m.cantidad > 0);
  const salidas = datos.movimientos.filter(m => m.cantidad < 0 && m.tipo !== 'ajuste');
  const ultimaEntrada = entradas[0], ultimaSalida = salidas[0];
  return [
    { id: 'proveedores', titulo: 'Proveedores activos', valor: numero.format(datos.proveedoresActivos.length), nota: 'En la empresa actual', icono: Truck, filas: datos.proveedoresActivos.map(p => ({ id: p.id, titulo: p.razonSocial || p.nombre, enlace: `/proveedores?proveedor=${encodeURIComponent(p.id)}`, descripcion: [p.codigo, p.cif, p.contacto].filter(Boolean).join(' · ') || 'Proveedor activo' })), modulo: '/proveedores' },
    { id: 'materias', titulo: 'Materias primas', valor: numero.format(datos.catalogo.length), nota: 'Fichas no eliminadas', icono: Package, filas: datos.catalogo.map(m => ({ id: m.id, titulo: m.nombre, enlace: enlaceMateria(m.id), descripcion: [m.codigo, m.categoria, m.unidad, m.activa ? 'Activa' : 'Inactiva'].filter(Boolean).join(' · ') })), modulo: '/materias-primas' },
    { id: 'disponibles', titulo: 'Lotes disponibles', valor: numero.format(datos.disponibles.length), nota: 'Con existencias aptas para consumo', icono: Box, filas: datos.disponibles.map(filaLote) },
    { id: 'caducados', titulo: 'Productos caducados', valor: numero.format(unicos(datos.caducados)), nota: `${datos.caducados.length} lotes con existencias`, icono: AlertTriangle, filas: datos.caducados.map(filaLote), alerta: true },
    { id: 'proximos', titulo: 'Productos próximos a caducar', valor: numero.format(unicos(datos.proximos)), nota: `${datos.proximos.length} lotes con existencias · hasta ${datos.horizonte} días`, icono: CalendarClock, filas: datos.proximos.map(filaLote) },
    { id: 'preferente', titulo: 'Consumo preferente superado', valor: numero.format(unicos(datos.preferente)), nota: `${datos.preferente.length} lotes con existencias`, icono: Clock, filas: datos.preferente.map(filaLote), alerta: true },
    { id: 'minimo', titulo: 'Productos en stock mínimo', valor: numero.format(datos.minimo.length), nota: 'Stock apto positivo, igual o inferior al mínimo', icono: ClipboardList, modulo: '/materias-primas', filas: datos.minimo.map(m => ({ id: m.id, titulo: m.nombre, enlace: enlaceMateria(m.id), descripcion: `Mínimo: ${numero.format(m.stockMinimo ?? 0)} ${m.unidad}`, valor: `${numero.format(m.disponible)} ${m.unidad}` })) },
    { id: 'agotados', titulo: 'Productos agotados', valor: numero.format(datos.agotados.length), nota: 'Productos activos sin stock apto', icono: Package, modulo: '/materias-primas', filas: datos.agotados.map(m => ({ id: m.id, titulo: m.nombre, enlace: enlaceMateria(m.id), descripcion: 'Sin existencias aptas en su unidad de medida', valor: `0 ${m.unidad}` })) },
    { id: 'valor', titulo: 'Valor del inventario', valor: datos.fisicos.length && datos.fisicos.length === datos.sinCoste ? 'Sin valorar' : euros.format(datos.valor), nota: datos.sinCoste ? `Valor parcial · ${datos.sinCoste} lotes sin coste` : 'Existencias físicas a coste de lote', icono: CircleDollarSign, filas: datos.fisicos.map(l => ({ ...filaLote(l), valor: tieneCoste(l.costeUnitario) ? euros.format(l.cantidadActual * l.costeUnitario) : 'Sin coste registrado' })) },
    { id: 'movimientos', titulo: 'Últimas entradas y salidas', valor: `${Math.min(entradas.length, 5)} / ${Math.min(salidas.length, 5)}`, nota: `Última entrada: ${fecha(ultimaEntrada?.createdAt)} · Última salida: ${fecha(ultimaSalida?.createdAt)}`, icono: ArrowDownToLine, filas: [...entradas.slice(0,5), ...salidas.slice(0,5)].sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map(filaMovimiento) },
    { id: 'alertas', titulo: 'Alertas vigentes', valor: numero.format(datos.alertas.length), nota: 'Lotes con una condición de alerta vigente', icono: Activity, filas: datos.alertas.map(filaLote), alerta: true, modulo: '/alertas' },
    { id: 'ordenes-pendientes', titulo: 'Órdenes planificadas', valor: numero.format(datos.ordenesPendientes.length), nota: 'Pendientes de iniciar o ejecutar', icono: ClipboardList, modulo: '/ordenes', filas: datos.ordenesPendientes.map(o => ({ id: o.id, titulo: `${o.codigo} · ${o.recetaCodigo} ${o.recetaNombre}`, descripcion: [fecha(o.fechaPrevista), o.responsable].filter(Boolean).join(' · '), valor: `${numero.format(o.cantidadPrevista)} ${o.unidadPrevista}`, enlace: `/ordenes?orden=${encodeURIComponent(o.id)}` })) },
    { id: 'ordenes-curso', titulo: 'Órdenes en curso', valor: numero.format(datos.ordenesEnCurso.length), nota: 'Elaboración iniciada, pendiente de ejecutar', icono: Play, modulo: '/ordenes', filas: datos.ordenesEnCurso.map(o => ({ id: o.id, titulo: `${o.codigo} · ${o.recetaCodigo} ${o.recetaNombre}`, descripcion: [fecha(o.fechaPrevista), o.responsable].filter(Boolean).join(' · '), valor: `${numero.format(o.cantidadPrevista)} ${o.unidadPrevista}`, enlace: `/ordenes?orden=${encodeURIComponent(o.id)}` })) },
    { id: 'nutricion-incompleta', titulo: 'Recetas con nutrición incompleta', valor: numero.format(datos.recetasNutricionIncompleta.length), nota: 'Faltan nutrientes en alguna materia prima final', icono: Salad, modulo: '/recetas', alerta: datos.recetasNutricionIncompleta.length > 0, filas: datos.recetasNutricionIncompleta.map(r => ({ id: r.id, titulo: `${r.codigo} · ${r.nombre}`, descripcion: r.detalle, enlace: `/recetas?receta=${encodeURIComponent(r.id)}` })) },
    { id: 'alergenos-sin-declarar', titulo: 'Recetas con alérgenos sin declarar', valor: numero.format(datos.recetasSinDeclarar.length), nota: 'Grupos desconocidos: nunca se afirman como ausentes', icono: ShieldAlert, modulo: '/alergenos', alerta: datos.recetasSinDeclarar.length > 0, filas: datos.recetasSinDeclarar.map(r => ({ id: r.id, titulo: `${r.codigo} · ${r.nombre}`, descripcion: r.detalle, enlace: `/recetas?receta=${encodeURIComponent(r.id)}` })) },
    { id: 'escandallos-incompletos', titulo: 'Escandallos incompletos', valor: numero.format(datos.recetasEscandalloIncompleto.length), nota: 'Falta precio por el método elegido o de ficha', icono: ReceiptText, modulo: '/recetas?seccion=escandallo', alerta: datos.recetasEscandalloIncompleto.length > 0, filas: datos.recetasEscandalloIncompleto.map(r => ({ id: r.id, titulo: `${r.codigo} · ${r.nombre}`, descripcion: r.detalle, enlace: `/recetas?receta=${encodeURIComponent(r.id)}&seccion=escandallo` })) },
    { id: 'menus-proximos', titulo: 'Menús próximos', valor: numero.format(datos.menusProximos.length), nota: 'Con días a partir de hoy', icono: CalendarDays, modulo: '/menus', filas: datos.menusProximos.map(m => ({ id: m.id, titulo: m.nombre, descripcion: [dia(m.fecha), m.colectivo].filter(Boolean).join(' · '), enlace: `/menus?menu=${encodeURIComponent(m.id)}` })) },
    { id: 'copia', titulo: 'Última copia de seguridad', valor: fecha(datos.ultimaCopia), nota: datos.copiaAtrasada ? (datos.diasSinCopia === null ? 'Sin copia registrada: haz una copia cuanto antes' : `Hace ${datos.diasSinCopia} días: se recomienda actualizar la copia`) : 'Copia reciente', icono: Database, destino: '/seguridad', alerta: datos.copiaAtrasada, filas: [] },
  ];
}

export default function Dashboard() {
  const [datos, setDatos] = useState<PanelDatos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [detalle, setDetalle] = useState<string>();
  const [ejecutandoEjemplo, setEjecutandoEjemplo] = useState(false);
  const [resultadoEjemplo, setResultadoEjemplo] = useState<any>(null);
  const [errorEjemplo, setErrorEjemplo] = useState('');
  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try { setDatos(await dashboardService.getStats()); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo consultar el inventario.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const ejecutarEjemplo = async () => {
    setEjecutandoEjemplo(true);
    setErrorEjemplo('');
    setResultadoEjemplo(null);
    try {
      const resumen = await ejecutarEjemploBizcocho();
      setResultadoEjemplo(resumen);
      // Refrescar los indicadores para reflejar lo creado (lotes, órdenes…).
      void cargar();
    } catch (e) {
      setErrorEjemplo(e instanceof Error ? e.message : 'Error al ejecutar el ejemplo.');
    } finally {
      setEjecutandoEjemplo(false);
    }
  };
  const tarjetas = datos ? indicadores(datos) : [];
  const abierta = tarjetas.find(t => t.id === detalle);
  return <div className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5 sm:p-7">
      <div className="flex items-start gap-4"><span className="rounded-2xl bg-primary/10 p-3 text-primary"><Activity className="size-6" aria-hidden="true" /></span><div><p className="text-xs font-semibold uppercase tracking-widest text-primary">SAREGA · Inventario</p><h1 className="mt-1 flex items-center gap-1.5 text-2xl font-bold tracking-tight sm:text-3xl">Panel de control<AyudaContextual texto="Resumen del inventario del ámbito seleccionado: proveedores, lotes disponibles, caducidades próximas, stock mínimo, valor y últimas entradas y salidas. Pulsa cualquier tarjeta para ver el detalle." /></h1><p className="mt-1 text-sm text-muted-foreground">{datos?.empresa?.nombre ?? 'Resumen de stock y caducidades'}</p></div></div>
      <Button className="rounded-xl" variant="outline" disabled={cargando} onClick={() => void cargar()}><RefreshCw className="mr-2 size-4" />Actualizar</Button>
    </header>
    {cargando ? <p role="status" className="rounded-2xl border bg-card p-5 text-sm">Cargando indicadores…</p> : error ? <p role="alert" className="rounded-2xl border bg-card p-5 text-sm text-destructive">{error}</p> : !datos ? <section className="space-y-3 rounded-2xl border bg-card p-5"><h2 className="font-semibold">No hay una empresa configurada</h2><p className="text-sm text-muted-foreground">Crea tu primera empresa y su establecimiento para empezar. Si tienes registros de la versión anterior, abre Migración.</p><div className="flex flex-wrap gap-2"><Button asChild className="rounded-xl"><Link to="/empresas">Gestionar empresas</Link></Button><Button asChild variant="outline" className="rounded-xl"><Link to="/migracion">Abrir migración</Link></Button></div></section> : <>
      {datos.copiaAtrasada && (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold">Copia de seguridad atrasada.</span>{' '}
            {datos.diasSinCopia === null
              ? 'Todavía no consta ninguna copia completa registrada.'
              : `Han pasado ${datos.diasSinCopia} días desde la última copia.`}{' '}
            Los datos viven solo en este navegador: genera una copia cuanto antes en{' '}
            <Link className="font-semibold underline" to="/seguridad">Seguridad y copias de respaldo</Link>.
          </span>
        </p>
      )}
      <section aria-label="Indicadores del inventario" className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-4">
        {tarjetas.map(t => {
          const Icono = t.icono;
          const clase = 'group flex min-w-0 flex-col gap-2 rounded-2xl border bg-card p-3 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:p-4';
          const contenido = <><span className="flex items-center justify-between gap-2"><span className={`rounded-xl p-2 ${t.alerta && t.filas.length ? 'bg-red-100 text-red-800' : 'bg-primary/10 text-primary'}`}><Icono className="size-4" aria-hidden="true" /></span><ArrowUpRight className="size-4 text-muted-foreground group-hover:text-primary" aria-hidden="true" /></span><span className="text-sm font-semibold">{t.titulo}</span><span className={`${t.id === 'copia' ? 'text-base sm:text-lg' : 'text-xl sm:text-2xl'} break-words font-bold tabular-nums`}>{t.valor}</span><span className="text-xs leading-relaxed text-muted-foreground">{t.nota}</span></>;
          return t.destino ? <Link key={t.id} to={t.destino} className={clase}>{contenido}</Link> : <button key={t.id} type="button" className={clase} onClick={() => setDetalle(t.id)}>{contenido}</button>;
        })}
      </section>
      <PanelGraficos datos={datos} />
      <nav aria-label="Acciones rápidas" className="flex flex-wrap gap-2 rounded-2xl border bg-card p-4">{[['/proveedores','Proveedores'],['/materias-primas','Materias primas'],['/lotes','Gestionar lotes'],['/alertas','Ver alertas'],['/ordenes','Órdenes de elaboración'],['/menus','Menús de colectividades'],['/recetas','Recetas maestras']].map(([ruta,texto]) => <Button asChild variant="outline" className="rounded-xl" key={ruta}><Link to={ruta}>{texto}<ArrowRight className="ml-2 size-4" /></Link></Button>)}{ejecutandoEjemplo ? <Button variant="destructive" className="rounded-xl" disabled onClick={ejecutarEjemplo}><XCircle className="mr-2 size-4" />Ejecutando ejemplo…</Button> : <Button variant="secondary" className="rounded-xl" onClick={ejecutarEjemplo}><Play className="mr-2 size-4" />Ejemplo: Bizcocho</Button>}</nav>

      {resultadoEjemplo && (
        <section className="rounded-2xl border border-green-200 bg-green-50 p-4 mb-4">
          <h3 className="font-semibold text-green-900 mb-2 flex items-center gap-2"><CheckCircle2 className="size-4" /> Ejemplo completado</h3>
          <p className="text-sm text-green-800 mb-3">Se ha creado todo el flujo: proveedor, compras, receta, orden de elaboración, cliente, pedido, albarán y factura.</p>
          <details className="text-xs text-green-700/80">
            <summary className="cursor-pointer font-medium">Ver detalle</summary>
            <pre className="mt-2 bg-white p-3 rounded border border-green-100 overflow-x-auto">{JSON.stringify(resultadoEjemplo, null, 2)}</pre>
          </details>
        </section>
      )}

      {errorEjemplo && (
        <section className="rounded-2xl border border-red-200 bg-red-50 p-4 mb-4">
          <h3 className="font-semibold text-red-900 mb-2 flex items-center gap-2"><XCircle className="size-4" /> Error</h3>
          <p className="text-sm text-red-800">{errorEjemplo}</p>
        </section>
      )}
    </>}
    <Dialog open={!!abierta} onOpenChange={open => { if (!open) setDetalle(undefined); }}>
      {abierta && <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6"><DialogHeader><DialogTitle>{abierta.titulo}</DialogTitle><DialogDescription>{abierta.nota}</DialogDescription></DialogHeader>
        {abierta.filas.length ? <ul className="divide-y rounded-xl border">{abierta.filas.map(f => <li key={f.id} className="p-3 text-sm">{f.movimiento ? <details>
          <summary className="cursor-pointer break-words font-semibold hover:text-primary">{f.titulo} · {f.valor}</summary>
          <p className="mt-1 break-words text-xs text-muted-foreground">{f.descripcion}</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-muted/40 p-3 text-xs">
            <dt>Antes / después</dt><dd>{numero.format(f.movimiento.cantidadAnterior)} / {numero.format(f.movimiento.cantidadPosterior)} {f.movimiento.unidad}</dd>
            <dt>Referencia</dt><dd className="break-words">{f.movimiento.referencia || 'Sin registrar'}</dd>
            <dt>Coste</dt><dd>{tieneCoste(f.movimiento.costeTotal) ? euros.format(f.movimiento.costeTotal) : 'Sin registrar'}</dd>
            <dt>ID del movimiento</dt><dd className="break-all">{f.id}</dd>
          </dl>
          {f.enlace && <Link to={f.enlace} className="mt-2 inline-block font-medium text-primary underline">Abrir ficha del lote</Link>}
        </details> : <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-semibold">{f.enlace ? <Link to={f.enlace} className="text-primary underline-offset-2 hover:underline">{f.titulo}</Link> : f.titulo}</p><p className="break-words text-xs text-muted-foreground">{f.descripcion}</p></div>{f.valor && <span className="text-right font-medium tabular-nums">{f.valor}</span>}</div>}</li>)}</ul> : <p className="rounded-xl bg-muted/40 p-4 text-sm text-muted-foreground">No hay registros para este indicador.</p>}
        {abierta.modulo && <Button asChild variant="outline" className="w-fit rounded-xl"><Link to={abierta.modulo}>{abierta.id === 'alertas' ? 'Gestionar alertas' : 'Abrir catálogo'} <ArrowRight className="ml-2 size-4" /></Link></Button>}
      </DialogContent>}
    </Dialog>
  </div>;
}
