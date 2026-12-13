import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Filter, History, TriangleAlert, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { empresasRepository } from '@/db/repositories';
import type { Empresa } from '@/db/schema';
import {
  auditoriaService,
  etiquetaAccion,
  type FiltrosAuditoria,
} from '@/lib/services/auditoriaService';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const INPUT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';

const fmtFechaHora = (iso?: string) =>
  iso && Number.isFinite(Date.parse(iso))
    ? new Date(iso).toLocaleString('es-ES', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : 'Sin registrar';

const ACCIONES: { valor: string; label: string }[] = [
  { valor: 'create', label: 'Alta' },
  { valor: 'update', label: 'Modificación' },
  { valor: 'delete', label: 'Baja' },
  { valor: 'restore', label: 'Restauración' },
  { valor: 'stock', label: 'Cambio de stock' },
  { valor: 'fecha', label: 'Cambio de fecha' },
  { valor: 'lote', label: 'Cambio de lote' },
  { valor: 'incidencia', label: 'Incidencia' },
  { valor: 'retirada', label: 'Retirada' },
];

export default function Auditoria() {
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [logs, setLogs] = useState<{ id: string; empresaId: string; establecimientoId?: string; entidad: string; entidadId: string; accion: string; motivo?: string; responsable?: string; cambios?: Record<string, { anterior: unknown; posterior: unknown }>; usuarioId?: string; ip?: string; userAgent?: string; createdAt: string; updatedAt: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [filtros, setFiltros] = useState<FiltrosAuditoria>({});
  const [cargando, setCargando] = useState(false);
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [empresaSeleccionada, setEmpresaSeleccionada] = useState<string>('');
  const [entidadSeleccionada, setEntidadSeleccionada] = useState<string>('');
  const [accionSeleccionada, setAccionSeleccionada] = useState<string>('');
  const [responsableSeleccionado, setResponsableSeleccionado] = useState<string>('');
  const [fechaDesde, setFechaDesde] = useState<string>('');
  const [fechaHasta, setFechaHasta] = useState<string>('');
  const { toast } = useToast();
  const inputSearch = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const listaEmpresas = await empresasRepository.findActive();
      setEmpresas(listaEmpresas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
    } catch {
      toast({ title: 'Error', description: 'No se pudo cargar la organización.', variant: 'destructive' });
    } finally {
      setCargando(false);
    }
  }, [toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const consultar = useCallback(async () => {
    setCargando(true);
    try {
      const f: FiltrosAuditoria = {};
      if (empresaSeleccionada) f.empresaId = empresaSeleccionada;
      if (entidadSeleccionada) f.entidad = entidadSeleccionada;
      if (accionSeleccionada) f.accion = accionSeleccionada as any;
      if (responsableSeleccionado) f.responsable = responsableSeleccionado;
      if (fechaDesde) f.desde = new Date(fechaDesde);
      if (fechaHasta) f.hasta = new Date(fechaHasta);
      f.limit = 500;
      const resultado = await auditoriaService.consultarAuditoria(f);
      setLogs(resultado.logs);
      setTotal(resultado.total);
      setFiltros(f);
    } catch {
      toast({ title: 'Error', description: 'No se pudo consultar el registro de auditoría.', variant: 'destructive' });
    } finally {
      setCargando(false);
    }
  }, [
    empresaSeleccionada,
    entidadSeleccionada,
    accionSeleccionada,
    responsableSeleccionado,
    fechaDesde,
    fechaHasta,
    toast,
  ]);

  useEffect(() => {
    void consultar();
  }, [consultar]);

  // Entidades distintas presentes en los logs
  const entidades = useMemo(
    () => [...new Set(logs.map(l => l.entidad))].sort(),
    [logs]
  );

  // Responsables distintos presentes en los logs
  const responsables = useMemo(
    () =>
      [...new Set(logs.map(l => l.responsable ?? l.usuarioId).filter(Boolean))].sort(),
    [logs]
  );

  const textoBusqueda = '';
  const logsFiltrados = useMemo(() => {
    let resultado = logs;
    if (textoBusqueda) {
      const q = textoBusqueda.toLocaleLowerCase('es');
      resultado = resultado.filter(
        l =>
          l.entidad.toLocaleLowerCase('es').includes(q) ||
          l.entidadId.toLocaleLowerCase('es').includes(q) ||
          (l.responsable ?? '').toLocaleLowerCase('es').includes(q) ||
          (l.motivo ?? '').toLocaleLowerCase('es').includes(q)
      );
    }
    return resultado;
  }, [logs, textoBusqueda]);

  const limpiarFiltros = () => {
    setEmpresaSeleccionada('');
    setEntidadSeleccionada('');
    setAccionSeleccionada('');
    setResponsableSeleccionado('');
    setFechaDesde('');
    setFechaHasta('');
    if (inputSearch.current) inputSearch.current.value = '';
  };

  const tieneFiltrosActivos =
    !!empresaSeleccionada ||
    !!entidadSeleccionada ||
    !!accionSeleccionada ||
    !!responsableSeleccionado ||
    !!fechaDesde ||
    !!fechaHasta;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex items-start gap-4 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="rounded-2xl bg-primary/10 p-3 text-primary">
          <History className="size-6" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Registro de auditoría</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Historial local de altas, modificaciones, bajas, cambios de stock, fechas, lotes,
            restauraciones, incidencias y retiradas.
          </p>
        </div>
      </header>

      {/* Advertencia obligatoria (módulo 16) */}
      <div className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="alert">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">
            <strong>Advertencia importante:</strong> este registro local <strong>no constituye un sistema de auditoría inalterable</strong>
            ni una autenticación segura multiusuario.
          </p>
          <p className="mt-1 text-sm">
            Los datos se almacenan en este navegador (IndexedDB). El registro puede perderse si se borran los datos de
            navegación, se limpia el almacenamiento del sitio o cambia de dispositivo. No es una prueba jurídica
            inalterable ni sustituye un sistema de auditoría certificado. Haz copias de respaldo periódicas desde
            «Seguridad y copias de respaldo».
          </p>
        </div>
      </div>

      {/* Filtros */}
      <Card className="rounded-2xl">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2.5">
          <div className="flex items-center gap-2">
            <Filter className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className="font-medium text-sm">Filtros</span>
            {tieneFiltrosActivos && (
              <span className="ml-1 inline-flex items-center rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
                {total}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={() => setFiltrosAbiertos(!filtrosAbiertos)}
            >
              {filtrosAbiertos ? 'Ocultar filtros' : 'Mostrar filtros'}
            </Button>
            <Button variant="outline" size="sm" className="rounded-xl" onClick={limpiarFiltros} disabled={!tieneFiltrosActivos}>
              Limpiar
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {filtrosAbiertos && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
              <div className="space-y-1.5">
                <Label htmlFor="filtro-empresa">Empresa</Label>
                <Select
                  value={empresaSeleccionada}
                  onValueChange={value => setEmpresaSeleccionada(value ?? '')}
                >
                  <SelectTrigger className={SELECT}>
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    {empresas.map(e => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.nombre}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filtro-entidad">Entidad</Label>
                <Select
                  value={entidadSeleccionada}
                  onValueChange={value => setEntidadSeleccionada(value ?? '')}
                >
                  <SelectTrigger className={SELECT}>
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    {entidades.map(e => (
                      <SelectItem key={e} value={e}>
                        {e}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filtro-accion">Acción</Label>
                <Select
                  value={accionSeleccionada}
                  onValueChange={value => setAccionSeleccionada(value ?? '')}
                >
                  <SelectTrigger className={SELECT}>
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    {ACCIONES.map(a => (
                      <SelectItem key={a.valor} value={a.valor}>
                        {a.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filtro-responsable">Responsable</Label>
                <Select
                  value={responsableSeleccionado}
                  onValueChange={value => setResponsableSeleccionado(value ?? '')}
                >
                  <SelectTrigger className={SELECT}>
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    {responsables.map(r => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filtro-desde">Desde</Label>
                <Input
                  id="filtro-desde"
                  type="date"
                  className={INPUT}
                  value={fechaDesde}
                  onChange={e => setFechaDesde(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filtro-hasta">Hasta</Label>
                <Input
                  id="filtro-hasta"
                  type="date"
                  className={INPUT}
                  value={fechaHasta}
                  onChange={e => setFechaHasta(e.target.value)}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Resumen */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="text-lg font-semibold">Registros</CardTitle>
            <CardDescription>Entradas en el registro de auditoría</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{total}</div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="text-lg font-semibold">Entidades</CardTitle>
            <CardDescription>Tipos de entidad auditados</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{entidades.length}</div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="text-lg font-semibold">Responsables</CardTitle>
            <CardDescription>Responsables declarados en los registros</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{responsables.length}</div>
          </CardContent>
        </Card>
      </div>

      {/* Tabla de registros */}
      <Card className="rounded-2xl overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <FileText className="size-5 text-primary" aria-hidden="true" />
            Registro de auditoría
          </CardTitle>
          <CardDescription>
            {logsFiltrados.length} de {total} registro(s) mostrado(s). Los registros no se pueden eliminar individualmente.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="p-3">Fecha / Hora</th>
                  <th className="p-3">Entidad</th>
                  <th className="p-3">ID entidad</th>
                  <th className="p-3">Acción</th>
                  <th className="p-3">Responsable</th>
                  <th className="p-3">Motivo</th>
                  <th className="p-3">Valor anterior → nuevo</th>
                </tr>
              </thead>
              <tbody>
                {logsFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-muted-foreground">
                      No se encontraron registros de auditoría con los filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  logsFiltrados.map(log => (
                    <tr key={log.id} className="border-b hover:bg-muted/50">
                      <td className="p-3 font-mono text-xs">
                        {fmtFechaHora(log.createdAt)}
                      </td>
                      <td className="p-3 truncate max-w-[120px]">{log.entidad}</td>
                      <td className="p-3 font-mono text-xs truncate max-w-[140px]">
                        {log.entidadId}
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                            log.accion === 'create'
                              ? 'bg-emerald-100 text-emerald-800'
                              : log.accion === 'update'
                              ? 'bg-blue-100 text-blue-800'
                              : log.accion === 'delete'
                              ? 'bg-red-100 text-red-800'
                              : log.accion === 'restore'
                              ? 'bg-purple-100 text-purple-800'
                              : log.accion === 'stock'
                              ? 'bg-orange-100 text-orange-800'
                              : log.accion === 'fecha'
                              ? 'bg-amber-100 text-amber-800'
                              : log.accion === 'lote'
                              ? 'bg-indigo-100 text-indigo-800'
                              : log.accion === 'incidencia'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {etiquetaAccion(log.accion as any)}
                        </span>
                      </td>
                      <td className="p-3 truncate max-w-[140px]">
                        {log.responsable ?? log.usuarioId ?? 'No declarado'}
                      </td>
                      <td className="p-3 truncate max-w-[200px]">
                        {log.motivo ?? '—'}
                      </td>
                      <td className="p-3">
                        {log.cambios && Object.keys(log.cambios).length > 0 ? (
                          <ul className="list-none space-y-1 text-xs text-muted-foreground">
                            {Object.entries(log.cambios).map(([campo, { anterior, posterior }]) => (
                              <li key={campo} className="flex items-start gap-1">
                                <span className="font-medium text-slate-500">{campo}:</span>
                                <span className="text-slate-700 line-through">{formatoValor(anterior)}</span>
                                <span className="text-slate-500">→</span>
                                <span className="text-emerald-700">{formatoValor(posterior)}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-muted-foreground">Sin cambios detallados</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        El registro de auditoría se escribe automáticamente al crear, modificar, archivar o restaurar lotes, entradas,
        movimientos, productos terminados y otros registros. No existe función de borrado individual de registros para
        evitar la eliminación accidental del histórico.
      </p>
    </div>
  );
}

function formatoValor(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
