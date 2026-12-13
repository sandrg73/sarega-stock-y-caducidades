import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Plus, Search, Trash2, Truck } from 'lucide-react';
import { ProveedorFicha } from '@/components/ProveedorFicha';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { useFichaEnlazada } from '@/hooks/useFichaEnlazada';
import type { MateriaPrima, Proveedor } from '@/db/schema';
import { exportToCSV } from '@/lib/services/csvExport';
import { proveedorService } from '@/lib/services/proveedorService';

const HOMOLOGACION = { pendiente: 'Pendiente', homologado: 'Homologado', no_homologado: 'No homologado' };
const razonSocial = (p: Proveedor) => p.razonSocial || p.nombre;

// Evitar que una hoja de cálculo interprete los campos escritos por el usuario como fórmulas.
function textoCSV(value = '') {
  const texto = value.replace(/\r\n?/g, '\n');
  return /^\s*[=+@-]|^[\t\n]/.test(texto) ? `'${texto}` : texto;
}

export default function Proveedores() {
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [productos, setProductos] = useState<MateriaPrima[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState('todos');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [ficha, setFicha] = useState<Proveedor | 'nuevo' | null>(null);
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [proveedorAEliminar, setProveedorAEliminar] = useState<Proveedor | null>(null);
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const [registros, catalogo] = await Promise.all([proveedorService.getAll(), proveedorService.getProductos()]);
      setProveedores(registros);
      setProductos(catalogo);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los proveedores.');
    } finally { setCargando(false); }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);
  const enlace = useFichaEnlazada('proveedor', proveedores, !cargando && !error);
  const vista = ficha ?? enlace.registro;
  const cerrarFicha = () => { setFicha(null); enlace.cerrar(); };

  const nombres = useMemo(() => new Map(productos.map(p => [p.id, p.nombre])), [productos]);
  function productosDe(p: Proveedor) {
    const ids = p.productosSuministrados ?? productos.filter(m => m.proveedorPreferidoId === p.id).map(m => m.id);
    return ids.map(id => nombres.get(id) ?? 'Producto fuera del catálogo').sort((a, b) => a.localeCompare(b, 'es'));
  }

  const term = busqueda.trim().toLocaleLowerCase('es');
  const visibles = proveedores.filter(p => {
    if (estado !== 'todos' && p.activo !== (estado === 'activos')) return false;
    return !term || [p.codigo, razonSocial(p), p.nombreComercial, p.cif, p.registroSanitario, p.direccion, p.contacto, p.telefono, p.email, ...productosDe(p)].some(valor => valor?.toLocaleLowerCase('es').includes(term));
  }).sort((a, b) => razonSocial(a).localeCompare(razonSocial(b), 'es'));

  function exportar() {
    exportToCSV(visibles.map(p => ({
      Código: textoCSV(p.codigo), 'Razón social': textoCSV(razonSocial(p)), 'Nombre comercial': textoCSV(p.nombreComercial),
      'CIF/NIF': textoCSV(p.cif), 'Registro sanitario': textoCSV(p.registroSanitario), Dirección: textoCSV(p.direccion),
      Contacto: textoCSV(p.contacto), Teléfono: textoCSV(p.telefono), 'Correo electrónico': textoCSV(p.email),
      Productos: textoCSV(productosDe(p).join('; ')), Estado: p.activo ? 'Activo' : 'Inactivo', Observaciones: textoCSV(p.notas),
      Documentos: textoCSV((p.adjuntos ?? []).map(d => d.nombre).join('; ')), Homologación: HOMOLOGACION[p.homologacion?.estado ?? 'pendiente'],
      'Fecha de evaluación': textoCSV(p.homologacion?.fecha), Evaluación: textoCSV(p.homologacion?.evaluacion),
      Incidencias: textoCSV((p.incidencias ?? []).map(i => `${i.fecha}: ${i.descripcion} (${i.cerrada ? 'cerrada' : 'abierta'})${i.medidaCorrectiva ? ` — ${i.medidaCorrectiva}` : ''}`).join('; ')),
    })), 'proveedores');
  }

  function solicitarEliminar(p: Proveedor) {
    setProveedorAEliminar(p);
    setConfirmacion({
      titulo: 'Eliminar proveedor',
      descripcion: `¿Eliminar a ${razonSocial(p)} del listado de proveedores? Esta acción no se puede deshacer desde esta pantalla.`,
      textoConfirmar: 'Eliminar',
      destructivo: true,
    });
  }

  async function eliminar(p: Proveedor) {
    try {
      if (!await proveedorService.delete(p.id)) throw new Error('No se encontró el proveedor.');
      toast({ title: 'Proveedor eliminado' });
      await cargar();
    } catch (e) {
      toast({ title: 'No se pudo eliminar el proveedor', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Truck aria-hidden="true" className="size-6" /></span>
          <div><h1 className="text-2xl font-bold tracking-tight">Proveedores</h1><p className="mt-1 text-sm text-muted-foreground">Consulta fichas de proveedor, documentación y trazabilidad de suministros.</p></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="rounded-xl" onClick={exportar} disabled={cargando || !!error || !visibles.length}><Download className="mr-2 size-4" /> Exportar CSV</Button>
          <Button className="rounded-xl" onClick={() => setFicha('nuevo')} disabled={cargando || !!error}><Plus className="mr-2 size-4" /> Nuevo proveedor</Button>
        </div>
      </header>
      <Card className="overflow-hidden rounded-2xl">
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center">
            <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="rounded-xl pl-9" aria-label="Buscar proveedores" placeholder="Buscar por nombre, código, CIF/NIF o producto…" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></div>
            <Select value={estado} onValueChange={setEstado}><SelectTrigger aria-label="Filtrar por estado" className="rounded-xl sm:w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="todos">Todos los estados</SelectItem><SelectItem value="activos">Activos</SelectItem><SelectItem value="inactivos">Inactivos</SelectItem></SelectContent></Select>
          </div>
          {cargando ? <p role="status" className="p-6 text-sm text-muted-foreground">Cargando proveedores…</p> : error ? <div role="alert" className="space-y-2 p-6"><p className="text-sm text-destructive">{error}</p><Button variant="outline" onClick={cargar}>Reintentar</Button></div> : !visibles.length ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center">
              <Truck className="size-8 text-muted-foreground" />
              <p className="font-medium">{proveedores.length ? 'No hay proveedores que coincidan con los filtros.' : 'Todavía no hay proveedores registrados.'}</p>
              {!proveedores.length && <Button variant="outline" className="mt-2 rounded-xl" onClick={() => setFicha('nuevo')}>Crear el primero</Button>}
            </div>
          ) : <Table>
            <TableHeader className="bg-muted/40"><TableRow>{['Código', 'Proveedor', 'CIF/NIF y registro', 'Contacto', 'Productos', 'Estado', 'Acciones'].map(label => <TableHead key={label} className="whitespace-nowrap">{label}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{visibles.map(p => {
              const suministros = productosDe(p);
              return <TableRow key={p.id}>
                <TableCell className="whitespace-nowrap font-mono text-xs">{p.codigo}</TableCell>
                <TableCell className="min-w-40"><button type="button" className="text-left font-semibold hover:text-primary hover:underline" onClick={() => setFicha(p)}>{razonSocial(p)}</button>{p.nombreComercial && <p className="text-xs text-muted-foreground">{p.nombreComercial}</p>}</TableCell>
                <TableCell className="min-w-32"><div>{p.cif || '—'}</div>{p.registroSanitario && <div className="text-xs text-muted-foreground">{p.registroSanitario}</div>}</TableCell>
                <TableCell className="min-w-32"><div>{p.contacto || p.telefono || p.email || '—'}</div>{p.contacto && (p.telefono || p.email) && <div className="text-xs text-muted-foreground">{p.telefono || p.email}</div>}</TableCell>
                <TableCell className="min-w-36"><span title={suministros.join(', ')}>{suministros.slice(0, 2).join(', ') || '—'}</span>{suministros.length > 2 && <span className="ml-1 text-xs text-muted-foreground">+{suministros.length - 2}</span>}</TableCell>
                <TableCell><Badge variant="outline" className={p.activo ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'}>{p.activo ? 'Activo' : 'Inactivo'}</Badge><div className="mt-1 whitespace-nowrap text-xs text-muted-foreground">{HOMOLOGACION[p.homologacion?.estado ?? 'pendiente']}</div></TableCell>
                <TableCell><div className="flex items-center gap-1"><Button variant="ghost" size="icon" aria-label={`Editar ${razonSocial(p)}`} onClick={() => setFicha(p)}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" aria-label={`Eliminar ${razonSocial(p)}`} onClick={() => solicitarEliminar(p)}><Trash2 className="size-4" /></Button></div></TableCell>
              </TableRow>;
            })}</TableBody>
          </Table>}
          {!cargando && !error && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{visibles.length} de {proveedores.length} proveedores · Ordenados por razón social</p>}
        </CardContent>
      </Card>
      {enlace.noEncontrado && <p role="status" className="rounded-xl border bg-card p-4 text-sm">El proveedor enlazado no está disponible en este catálogo.</p>}
      <Dialog open={!!vista} onOpenChange={open => { if (!open) cerrarFicha(); }}>
        {vista && <ProveedorFicha key={vista === 'nuevo' ? 'nuevo' : vista.id} proveedor={vista === 'nuevo' ? null : vista} productos={productos} onCerrar={cerrarFicha} onGuardado={() => { toast({ title: vista === 'nuevo' ? 'Proveedor creado' : 'Ficha actualizada' }); cerrarFicha(); void cargar(); }} />}
      </Dialog>
      <ConfirmacionDialog
        solicitud={confirmacion}
        onCancelar={() => { setConfirmacion(null); setProveedorAEliminar(null); }}
        onConfirmar={() => {
          const p = proveedorAEliminar;
          setConfirmacion(null);
          setProveedorAEliminar(null);
          if (p) void eliminar(p);
        }}
      />
    </div>
  );
}
