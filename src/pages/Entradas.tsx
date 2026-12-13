import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, Plus, Search, Trash2, Truck, CheckCircle2, XCircle, AlertCircle, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';
import { AyudaContextual } from '@/components/AyudaContextual';
import { entradaService } from '@/lib/services/entradaService';
import { proveedorService } from '@/lib/services/proveedorService';
import { materiaPrimaService } from '@/lib/services/materiaPrimaService';
import { establecimientosRepository } from '@/db/repositories';
import { ambitoInventario } from '@/lib/services/empresaHelper';
import { exportToCSV } from '@/lib/services/csvExport';
import type { Entrada, EstadoEntrada, EstadoEnvase } from '@/db/schema';

const ESTADO_LABEL: Record<EstadoEntrada, { label: string; color: string; icon: React.ReactNode }> = {
  pendiente: { label: 'Pendiente', color: 'bg-yellow-100 text-yellow-800', icon: <Clock className="h-3 w-3" /> },
  aprobado: { label: 'Aceptado', color: 'bg-emerald-100 text-emerald-800', icon: <CheckCircle2 className="h-3 w-3" /> },
  rechazado: { label: 'Rechazado', color: 'bg-red-100 text-red-800', icon: <XCircle className="h-3 w-3" /> },
  bloqueado: { label: 'Bloqueado', color: 'bg-muted text-muted-foreground', icon: <AlertCircle className="h-3 w-3" /> },
};

const ENVASE_LABEL: Record<EstadoEnvase, string> = {
  ok: 'En buen estado',
  deteriorado: 'Deteriorado',
  abierto: 'Abierto / dañado',
  otro: 'Otro',
};

const textoCSV = (s: string) => /^\s*[=+@-]|^[\t\n\r]/.test(s) ? `'${s.replace(/\r\n?/g, '\n')}` : s.replace(/\r\n?/g, '\n');
const fechaHora = (s: string) => s.slice(0, 16).replace('T', ' ');
const fecha = (s: string) => s.slice(0, 10);

export default function Entradas() {
  const [entradas, setEntradas] = useState<Entrada[]>([]);
  const [proveedores, setProveedores] = useState<{ id: string; nombre: string }[]>([]);
  const [materias, setMaterias] = useState<{ id: string; nombre: string; unidad: string }[]>([]);
  const [establecimientos, setEstablecimientos] = useState<{ id: string; nombre: string }[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<EstadoEntrada | ''>('');
  const [filtroProveedor, setFiltroProveedor] = useState<string>('');
  const [filtroMateria, setFiltroMateria] = useState<string>('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState<'nuevo' | 'editar' | null>(null);
  const [entradaEdicion, setEntradaEdicion] = useState<Entrada | null>(null);
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [accionPendiente, setAccionPendiente] = useState<{ tipo: 'aceptar' | 'rechazar' | 'bloquear' | 'eliminar'; entrada: Entrada } | null>(null);
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const [lista, provs, mat, ambito] = await Promise.all([
        entradaService.getAll(),
        proveedorService.getAll().then(ps => ps.filter(p => !p.deletedAt && p.activo).map(p => ({ id: p.id, nombre: p.razonSocial || p.nombre }))),
        materiaPrimaService.getAll().then(ms => ms.filter(m => !m.deletedAt && m.activa).map(m => ({ id: m.id, nombre: m.nombre, unidad: m.unidad }))),
        ambitoInventario(),
      ]);
      setEntradas(lista);
      setProveedores(provs);
      setMaterias(mat);
      setEstablecimientos(ambito.establecimientos.map(e => ({ id: e.id, nombre: e.nombre })));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las entradas.');
    } finally { setCargando(false); }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);

  const term = busqueda.trim().toLocaleLowerCase('es');
  const visibles = useMemo(() => {
    return entradas.filter(e => {
      if (filtroEstado && e.resultadoControl !== filtroEstado) return false;
      if (filtroProveedor && e.proveedorId !== filtroProveedor) return false;
      if (filtroMateria && e.materiaPrimaId !== filtroMateria) return false;
      if (!term) return true;
      const nombreMat = materias.find(m => m.id === e.materiaPrimaId)?.nombre ?? '';
      const nombreProv = proveedores.find(p => p.id === e.proveedorId)?.nombre ?? '';
      return [e.loteInterno, e.numeroFacturaAlbaran, e.numeroLoteFabricante, nombreMat, nombreProv, e.responsableRecepcion, e.incidencias]
        .some(v => v?.toLocaleLowerCase('es').includes(term));
    }).sort((a, b) => b.fechaEntrada.localeCompare(a.fechaEntrada));
  }, [entradas, filtroEstado, filtroProveedor, filtroMateria, term, materias, proveedores]);

  const pendientes = visibles.filter(e => e.resultadoControl === 'pendiente');

  function aceptar(e: Entrada) {
    setAccionPendiente({ tipo: 'aceptar', entrada: e });
    setConfirmacion({
      titulo: 'Aceptar entrada',
      descripcion: `¿Aceptar la entrada ${e.loteInterno}? El lote se añadirá al inventario disponible.`,
      etiquetaCampo: 'Responsable de la aceptación',
      valorInicial: e.responsableRecepcion,
      textoConfirmar: 'Aceptar entrada',
      obligatorio: true,
    });
  }

  function rechazar(e: Entrada) {
    setAccionPendiente({ tipo: 'rechazar', entrada: e });
    setConfirmacion({
      titulo: 'Rechazar entrada',
      descripcion: `La mercancía de la entrada ${e.loteInterno} no se incorporará al stock.`,
      etiquetaCampo: 'Motivo del rechazo',
      textoConfirmar: 'Rechazar entrada',
      destructivo: true,
      obligatorio: true,
    });
  }

  function bloquear(e: Entrada) {
    setAccionPendiente({ tipo: 'bloquear', entrada: e });
    setConfirmacion({
      titulo: 'Bloquear entrada',
      descripcion: `La mercancía de la entrada ${e.loteInterno} quedará en cuarentena, sin entrar al stock disponible.`,
      etiquetaCampo: 'Motivo del bloqueo',
      textoConfirmar: 'Bloquear entrada',
      destructivo: true,
      obligatorio: true,
    });
  }

  function eliminar(e: Entrada) {
    setAccionPendiente({ tipo: 'eliminar', entrada: e });
    setConfirmacion({
      titulo: 'Eliminar entrada',
      descripcion: `¿Eliminar la entrada ${e.loteInterno}?`,
      textoConfirmar: 'Eliminar',
      destructivo: true,
    });
  }

  async function ejecutarAccion(texto: string) {
    const accion = accionPendiente;
    setConfirmacion(null);
    setAccionPendiente(null);
    if (!accion) return;
    const e = accion.entrada;
    try {
      if (accion.tipo === 'aceptar') {
        await entradaService.aceptar(e.id, texto);
        toast({ title: 'Entrada aceptada', description: 'El lote se ha añadido al inventario disponible.' });
      } else if (accion.tipo === 'rechazar') {
        await entradaService.rechazar(e.id, texto, e.responsableRecepcion);
        toast({ title: 'Entrada rechazada', description: 'La mercancía no se ha incorporado al stock.' });
      } else if (accion.tipo === 'bloquear') {
        await entradaService.bloquear(e.id, texto, e.responsableRecepcion);
        toast({ title: 'Entrada bloqueada', description: 'La mercancía queda en cuarentena, sin entrar al stock disponible.' });
      } else {
        if (!await entradaService.eliminar(e.id)) throw new Error('No se encontró la entrada.');
        toast({ title: 'Entrada eliminada' });
      }
      await cargar();
    } catch (err) {
      const titulos: Record<typeof accion.tipo, string> = {
        aceptar: 'No se pudo aceptar',
        rechazar: 'No se pudo rechazar',
        bloquear: 'No se pudo bloquear',
        eliminar: 'No se pudo eliminar',
      };
      toast({ title: titulos[accion.tipo], description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    }
  }

  function exportar() {
    exportToCSV(visibles.map(e => ({
      'Lote interno': textoCSV(e.loteInterno),
      'Fecha entrada': fechaHora(e.fechaEntrada),
      'Establecimiento': e.establecimientoId,
      'Proveedor': proveedores.find(p => p.id === e.proveedorId)?.nombre ?? '',
      'Factura / Albarán': textoCSV(e.numeroFacturaAlbaran),
      'Materia prima': materias.find(m => m.id === e.materiaPrimaId)?.nombre ?? '',
      'Lote fabricante': textoCSV(e.numeroLoteFabricante),
      'Fecha elaboración': e.fechaElaboracion ? fecha(e.fechaElaboracion) : '',
      'Fecha caducidad': fecha(e.fechaCaducidad),
      'Tipo fecha': e.tipoFecha ?? '',
      'Cantidad': e.cantidadRecibida,
      'Unidad': e.unidad,
      'Precio unitario': e.precioUnitario ?? '',
      'Temperatura recepción (°C)': e.temperaturaRecepcion ?? '',
      'Estado envase': e.estadoEnvase,
      'Condiciones transporte': textoCSV(e.condicionesTransporte),
      'Resultado control': e.resultadoControl,
      'Responsable recepción': textoCSV(e.responsableRecepcion),
      'Incidencias': textoCSV(e.incidencias),
      'Medidas correctoras': textoCSV(e.medidasCorrectoras),
      'Lote vinculado': e.loteId ?? '',
    })), 'entradas_mercancias');
  }

  // ---------- Formulario de nueva entrada ----------
  const [form, setForm] = useState<Partial<Entrada> & { fechaHoraEntrada: string; fechaElaboracion: string }>({
    establecimientoId: '',
    proveedorId: '',
    materiaPrimaId: '',
    numeroFacturaAlbaran: '',
    numeroLoteFabricante: '',
    fechaEntrada: '',
    fechaHoraEntrada: '',
    fechaElaboracion: '',
    fechaCaducidad: '',
    tipoFecha: '',
    cantidadRecibida: '',
    unidad: '',
    precioUnitario: '',
    temperaturaRecepcion: '',
    estadoEnvase: 'ok',
    condicionesTransporte: '',
    responsableRecepcion: '',
    incidencias: '',
    medidasCorrectoras: '',
    adjuntos: [],
  });
  const [ocupado, setOcupado] = useState(false);

  const materiaSel = materias.find(m => m.id === form.materiaPrimaId);
  const proveedorSel = proveedores.find(p => p.id === form.proveedorId);

  const abrirNuevo = () => {
    setForm({
      establecimientoId: '',
      proveedorId: '',
      materiaPrimaId: '',
      numeroFacturaAlbaran: '',
      numeroLoteFabricante: '',
      fechaEntrada: new Date().toISOString().slice(0, 16),
      fechaHoraEntrada: new Date().toISOString().slice(0, 16),
      fechaElaboracion: '',
      fechaCaducidad: '',
      tipoFecha: '',
      cantidadRecibida: '',
      unidad: '',
      precioUnitario: '',
      temperaturaRecepcion: '',
      estadoEnvase: 'ok',
      condicionesTransporte: '',
      responsableRecepcion: '',
      incidencias: '',
      medidasCorrectoras: '',
      adjuntos: [],
    });
    setAbierta('nuevo');
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    try {
      const fechaEntrada = form.fechaHoraEntrada || form.fechaEntrada;
      if (!fechaEntrada) throw new Error('Indica la fecha y hora de entrada.');
      const fechaCaducidad = form.fechaCaducidad;
      if (!fechaCaducidad) throw new Error('Indica la fecha de caducidad o consumo preferente.');
      const entradaDia = new Date(fechaEntrada).getTime();
      const caducidadDia = new Date(fechaCaducidad).getTime();
      if (!Number.isFinite(entradaDia) || !Number.isFinite(caducidadDia) || caducidadDia < entradaDia) {
        throw new Error('La fecha de caducidad no puede ser anterior a la de entrada.');
      }
      const cantidad = Number(form.cantidadRecibida);
      if (!Number.isFinite(cantidad) || cantidad <= 0) throw new Error('La cantidad recibida debe ser mayor que cero.');
      const precio = form.precioUnitario === '' ? undefined : Number(form.precioUnitario);
      if (precio !== undefined && (!Number.isFinite(precio) || precio < 0)) throw new Error('El precio unitario no es válido.');
      const temp = form.temperaturaRecepcion === '' ? undefined : Number(form.temperaturaRecepcion);
      if (temp !== undefined && !Number.isFinite(temp)) throw new Error('La temperatura no es válida.');
      if (!form.responsableRecepcion?.trim()) throw new Error('Indica el responsable de recepción.');
      if (!form.condicionesTransporte?.trim()) throw new Error('Indica las condiciones del transporte.');
      if (!form.materiaPrimaId) throw new Error('Selecciona un producto.');
      if (!form.proveedorId) throw new Error('Selecciona un proveedor.');
      if (!form.establecimientoId) throw new Error('Selecciona un establecimiento.');

      await entradaService.create({
        establecimientoId: form.establecimientoId!,
        proveedorId: form.proveedorId!,
        materiaPrimaId: form.materiaPrimaId!,
        numeroFacturaAlbaran: form.numeroFacturaAlbaran!.trim(),
        numeroLoteFabricante: form.numeroLoteFabricante!.trim(),
        fechaEntrada,
        fechaElaboracion: form.fechaElaboracion || undefined,
        fechaCaducidad,
        tipoFecha: form.tipoFecha || undefined,
        cantidadRecibida: cantidad,
        unidad: form.unidad!,
        precioUnitario: precio,
        temperaturaRecepcion: temp,
        estadoEnvase: form.estadoEnvase as EstadoEnvase,
        condicionesTransporte: form.condicionesTransporte.trim(),
        responsableRecepcion: form.responsableRecepcion!.trim(),
        incidencias: form.incidencias?.trim() || '',
        medidasCorrectoras: form.medidasCorrectoras?.trim() || '',
        adjuntos: form.adjuntos ?? [],
      });
      toast({ title: 'Entrada registrada', description: 'Queda pendiente de control de recepción.' });
      setAbierta(null);
      await cargar();
    } catch (err) {
      toast({ title: 'No se pudo registrar la entrada', description: err instanceof Error ? err.message : undefined, variant: 'destructive' });
    } finally { setOcupado(false); }
  };

  const campo = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const target = e.target as HTMLInputElement & { valueAsNumber?: number };
    setForm(prev => ({ ...prev, [k]: target.type === 'number' ? (target.value === '' ? undefined : target.valueAsNumber) : target.value }));
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Truck className="size-6" aria-hidden="true" /></span>
          <div>
            <h1 className="flex items-center gap-1.5 text-2xl font-bold tracking-tight">Entradas de mercancías<AyudaContextual texto="Cada entrada queda pendiente de control. Al aceptarla, el lote se incorpora automáticamente al inventario disponible; las rechazadas o bloqueadas nunca suman existencias." /></h1>
            <p className="mt-1 text-sm text-muted-foreground">Recepción y control de materias primas. Actualiza el inventario al aceptar.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="rounded-xl" onClick={exportar} disabled={cargando || !!error || !visibles.length}>
            <Download className="mr-2 size-4" /> Exportar CSV
          </Button>
          <Button className="rounded-xl" onClick={abrirNuevo} disabled={cargando || !!error}>
            <Plus className="mr-2 size-4" /> Nueva entrada
          </Button>
        </div>
      </header>

      <Card className="overflow-hidden rounded-2xl">
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="rounded-xl pl-9" aria-label="Buscar entradas" placeholder="Buscar por lote, factura, producto o proveedor…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </div>
            <Select value={filtroEstado || 'todos'} onValueChange={v => setFiltroEstado(v === 'todos' ? '' : v as EstadoEntrada)} className="sm:w-48">
              <SelectTrigger aria-label="Filtrar por resultado" className="rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los estados</SelectItem>
                <SelectItem value="pendiente">Pendiente de control</SelectItem>
                <SelectItem value="aprobado">Aceptado</SelectItem>
                <SelectItem value="rechazado">Rechazado</SelectItem>
                <SelectItem value="bloqueado">Bloqueado</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filtroProveedor || 'todos'} onValueChange={v => setFiltroProveedor(v === 'todos' ? '' : v)} className="sm:w-48">
              <SelectTrigger aria-label="Filtrar por proveedor" className="rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los proveedores</SelectItem>
                {proveedores.map(p => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filtroMateria || 'todos'} onValueChange={v => setFiltroMateria(v === 'todos' ? '' : v)} className="sm:w-48">
              <SelectTrigger aria-label="Filtrar por producto" className="rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los productos</SelectItem>
                {materias.map(m => <SelectItem key={m.id} value={m.id}>{m.nombre}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {cargando ? (
            <p role="status" className="p-6 text-sm text-muted-foreground">Cargando entradas…</p>
          ) : error ? (
            <div role="alert" className="space-y-2 p-6">
              <p className="text-sm text-destructive">{error}</p>
              <Button variant="outline" onClick={cargar}>Reintentar</Button>
            </div>
          ) : !visibles.length ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center">
              <Truck className="size-8 text-muted-foreground" />
              <p className="font-medium">{entradas.length ? 'No hay entradas que coincidan con los filtros.' : 'Todavía no hay entradas de mercancías registradas.'}</p>
              {!entradas.length && <Button variant="outline" className="mt-2 rounded-xl" onClick={abrirNuevo}>Registrar la primera</Button>}
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  {['Lote interno', 'Fecha entrada', 'Producto', 'Proveedor', 'Factura / Albarán', 'Cantidad', 'Resultado', 'Acciones'].map(label => (
                    <TableHead key={label} className="whitespace-nowrap">{label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.map(e => {
                  const est = ESTADO_LABEL[e.resultadoControl];
                  const mat = materias.find(m => m.id === e.materiaPrimaId);
                  const prov = proveedores.find(p => p.id === e.proveedorId);
                  return (
                    <TableRow key={e.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs font-semibold">{e.loteInterno}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{fechaHora(e.fechaEntrada)}</TableCell>
                      <TableCell className="min-w-32">{mat?.nombre ?? 'Producto no disponible'}</TableCell>
                      <TableCell className="min-w-32">{prov?.nombre ?? 'Proveedor no disponible'}</TableCell>
                      <TableCell className="text-sm truncate" title={e.numeroFacturaAlbaran}>{e.numeroFacturaAlbaran}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums text-sm">{e.cantidadRecibida} {e.unidad}</TableCell>
                      <TableCell>
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${est.color}`}>
                          {est.icon} {est.label}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {e.resultadoControl === 'pendiente' && (
                            <>
                              <Button variant="ghost" size="icon" className="text-emerald-600 hover:bg-emerald-50" aria-label={`Aceptar ${e.loteInterno}`} onClick={() => aceptar(e)}>
                                <CheckCircle2 className="size-4" />
                              </Button>
                              <Button variant="ghost" size="icon" className="text-red-600 hover:bg-red-50" aria-label={`Rechazar ${e.loteInterno}`} onClick={() => rechazar(e)}>
                                <XCircle className="size-4" />
                              </Button>
                              <Button variant="ghost" size="icon" className="text-muted-foreground hover:bg-muted" aria-label={`Bloquear ${e.loteInterno}`} onClick={() => bloquear(e)}>
                                <AlertCircle className="size-4" />
                              </Button>
                            </>
                          )}
                          <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" aria-label={`Eliminar ${e.loteInterno}`} onClick={() => eliminar(e)} disabled={e.resultadoControl === 'aprobado'}>
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {!cargando && !error && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{visibles.length} de {entradas.length} entradas · {pendientes.length} pendiente{pendientes.length !== 1 ? 's' : ''} de control</p>}
        </CardContent>
      </Card>

      {/* Dialog: Nueva entrada */}
      <Dialog open={abierta === 'nuevo'} onOpenChange={open => { if (!open) setAbierta(null); }}>
        <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Nueva entrada de mercancías</DialogTitle>
            <DialogDescription>Registra la recepción de una materia prima. Quedará pendiente hasta que se apruebe o rechace el control de recepción.</DialogDescription>
          </DialogHeader>
          <form onSubmit={guardar} noValidate className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-sm font-medium">Establecimiento *</Label>
                <Select value={form.establecimientoId || 'sin-seleccionar'} onValueChange={v => setForm(prev => ({ ...prev, establecimientoId: v === 'sin-seleccionar' ? '' : v }))}>
                  <SelectTrigger className="rounded-xl"><SelectValue placeholder="Seleccionar establecimiento" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sin-seleccionar">Seleccionar establecimiento</SelectItem>
                    {establecimientos.map(e => <SelectItem key={e.id} value={e.id}>{e.nombre}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Proveedor *</Label>
                <Select value={form.proveedorId || 'sin-seleccionar'} onValueChange={v => setForm(prev => ({ ...prev, proveedorId: v === 'sin-seleccionar' ? '' : v }))}>
                  <SelectTrigger className="rounded-xl"><SelectValue placeholder="Seleccionar proveedor" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sin-seleccionar">Seleccionar proveedor</SelectItem>
                    {proveedores.map(p => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Producto / Materia prima *</Label>
                <Select value={form.materiaPrimaId || 'sin-seleccionar'} onValueChange={v => setForm(prev => ({ ...prev, materiaPrimaId: v === 'sin-seleccionar' ? '' : v, unidad: materias.find(m => m.id === v)?.unidad ?? prev.unidad }))}>
                  <SelectTrigger className="rounded-xl"><SelectValue placeholder="Seleccionar producto" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sin-seleccionar">Seleccionar producto</SelectItem>
                    {materias.map(m => <SelectItem key={m.id} value={m.id}>{m.nombre}</SelectItem>)}
                  </SelectContent>
                </Select>
                {materiaSel && <p className="text-xs text-muted-foreground">Unidad: {materiaSel.unidad}</p>}
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Nº factura o albarán *</Label>
                <Input className="rounded-xl" value={form.numeroFacturaAlbaran ?? ''} onChange={campo('numeroFacturaAlbaran')} placeholder="Ej. FA-2024-00123" />
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Lote del fabricante *</Label>
                <Input className="rounded-xl" value={form.numeroLoteFabricante ?? ''} onChange={campo('numeroLoteFabricante')} placeholder="Lote asignado por el proveedor" />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-sm font-medium">Lote interno (se asigna automáticamente)</Label>
                <Input className="rounded-xl bg-muted" value="LI-····" readOnly />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-sm font-medium">Fecha y hora de entrada *</Label>
                <Input className="rounded-xl" type="datetime-local" value={form.fechaHoraEntrada} onChange={campo('fechaHoraEntrada')} />
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Fecha de elaboración</Label>
                <Input className="rounded-xl" type="date" value={form.fechaElaboracion} onChange={campo('fechaElaboracion')} />
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Fecha de caducidad / consumo preferente *</Label>
                <Input className="rounded-xl" type="date" value={form.fechaCaducidad} onChange={campo('fechaCaducidad')} />
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Tipo de fecha</Label>
                <Select value={form.tipoFecha || 'sin-declarar'} onValueChange={v => setForm(prev => ({ ...prev, tipoFecha: v === 'sin-declarar' ? '' : v }))}>
                  <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sin-declarar">Sin declarar</SelectItem>
                    <SelectItem value="caducidad">Caducidad</SelectItem>
                    <SelectItem value="consumo_preferente">Consumo preferente</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Cantidad recibida *</Label>
                <Input className="rounded-xl" type="number" step="any" min="0" value={form.cantidadRecibida ?? ''} onChange={campo('cantidadRecibida')} />
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Unidad de medida *</Label>
                <Input className="rounded-xl" value={form.unidad ?? ''} onChange={campo('unidad')} placeholder={materiaSel?.unidad} />
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Precio unitario (€)</Label>
                <Input className="rounded-xl" type="number" step="0.01" min="0" value={form.precioUnitario ?? ''} onChange={campo('precioUnitario')} placeholder="0,00" />
              </div>
              <div className="space-y-1">
                <Label className="text-sm font-medium">Temperatura de recepción (°C)</Label>
                <Input className="rounded-xl" type="number" step="any" value={form.temperaturaRecepcion ?? ''} onChange={campo('temperaturaRecepcion')} placeholder="Ej. 4" />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-sm font-medium">Estado del envase *</Label>
                <Select value={form.estadoEnvase} onValueChange={v => setForm(prev => ({ ...prev, estadoEnvase: v }))}>
                  <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(ENVASE_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-sm font-medium">Condiciones del transporte *</Label>
                <Input className="rounded-xl" value={form.condicionesTransporte ?? ''} onChange={campo('condicionesTransporte')} placeholder="Ej. Vehículo refrigerado, cadena de frío mantenida" />
              </div>
            </div>

            <div className="space-y-1 sm:col-span-2">
              <Label className="text-sm font-medium">Responsable de recepción *</Label>
              <Input className="rounded-xl" value={form.responsableRecepcion ?? ''} onChange={campo('responsableRecepcion')} placeholder="Nombre y apellidos" />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-sm font-medium">Incidencias observadas</Label>
                <Textarea className="rounded-xl" value={form.incidencias ?? ''} onChange={campo('incidencias')} placeholder="Describe cualquier incidencia detectada en la recepción" rows={2} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-sm font-medium">Medidas correctoras</Label>
                <Textarea className="rounded-xl" value={form.medidasCorrectoras ?? ''} onChange={campo('medidasCorrectoras')} placeholder="Acciones tomadas para subsanar incidencias" rows={2} />
              </div>
            </div>

            <div className="space-y-1 sm:col-span-2">
              <Label className="text-sm font-medium">Documentación adjunta (máx. 5 MB por archivo)</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {['factura', 'albaran', 'certificado', 'otro'].map((tipo, i) => (
                  <div key={tipo} className="space-y-1 rounded-xl border p-3">
                    <Label className="text-sm font-medium block">{tipo.charAt(0).toUpperCase() + tipo.slice(1)}</Label>
                    <Input className="rounded-xl" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (file.size > 5 * 1024 * 1024) {
                        toast({ title: 'Archivo demasiado grande', description: 'Máximo 5 MB por archivo.', variant: 'destructive' });
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = () => {
                        setForm(prev => ({
                          ...prev,
                          adjuntos: [...(prev.adjuntos ?? []), { nombre: file.name, datos: (reader.result as string).split(',')[1] ?? '' }],
                        }));
                      };
                      reader.readAsDataURL(file);
                      e.target.value = '';
                    }} />
                  </div>
                ))}
              </div>
              {form.adjuntos?.length && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Archivos adjuntos:</p>
                  <div className="flex flex-wrap gap-1">
                    {form.adjuntos.map((a, i) => (
                      <span key={i} className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-1 text-xs text-primary">
                        <FileText className="h-3 w-3" /> {a.nombre}
                        <button type="button" onClick={() => setForm(prev => ({ ...prev, adjuntos: prev.adjuntos?.filter((_, j) => j !== i) }))} className="ml-1 hover:text-destructive">×</button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setAbierta(null)} disabled={ocupado}>Cancelar</Button>
              <Button type="submit" className="rounded-xl" disabled={ocupado}>{ocupado ? 'Registrando…' : 'Registrar entrada'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmacionDialog
        solicitud={confirmacion}
        onCancelar={() => { setConfirmacion(null); setAccionPendiente(null); }}
        onConfirmar={texto => { void ejecutarAccion(texto); }}
      />
    </div>
  );
}
