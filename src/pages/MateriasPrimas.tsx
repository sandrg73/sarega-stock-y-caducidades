import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { MateriaPrimaFicha } from '@/components/MateriaPrimaFicha';
import { ConfirmacionDialog, type SolicitudConfirmacion } from '@/components/ConfirmacionDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { useFichaEnlazada } from '@/hooks/useFichaEnlazada';
import type { MateriaPrima, Proveedor } from '@/db/schema';
import { exportToCSV } from '@/lib/services/csvExport';
import { materiaPrimaService, suministra } from '@/lib/services/materiaPrimaService';

const COLUMNAS = ['Código', 'Denominación', 'Categoría', 'Proveedores', 'Unidad', 'Stock mínimo', 'Stock máximo', 'Precio unitario'] as const;
const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const comparar = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const normalizar = (valor: string) => valor.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const fecha = (m: MateriaPrima) => m.tipoFecha === 'caducidad' ? 'Caducidad' : m.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : '';

export default function MateriasPrimas() {
  const [materias, setMaterias] = useState<MateriaPrima[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [ficha, setFicha] = useState<MateriaPrima | 'nueva' | null>(null);
  const [confirmacion, setConfirmacion] = useState<SolicitudConfirmacion | null>(null);
  const [materiaAEliminar, setMateriaAEliminar] = useState<MateriaPrima | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [categoria, setCategoria] = useState('');
  const [proveedor, setProveedor] = useState('');
  const [tipoFecha, setTipoFecha] = useState('');
  const [orden, setOrden] = useState<{ campo: typeof COLUMNAS[number]; asc: boolean }>({ campo: 'Denominación', asc: true });
  const { toast } = useToast();
  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [m, p] = await Promise.all([materiaPrimaService.getAll(), materiaPrimaService.getProveedores()]);
      setMaterias(m); setProveedores(p);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo cargar el catálogo.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);
  const enlace = useFichaEnlazada('materia', materias, !cargando && !error);
  const vista = ficha ?? enlace.registro;
  const cerrarFicha = () => { setFicha(null); enlace.cerrar(); };

  const filas = useMemo(() => materias.map(m => {
    const asociados = proveedores.filter(p => suministra(p, m));
    return { m, asociados, datos: {
      Código: m.codigo, Denominación: m.nombre, Categoría: m.categoria, Proveedores: asociados.map(p => p.nombre).join('; '),
      Unidad: m.unidad, 'Stock mínimo': m.stockMinimo, 'Stock máximo': m.stockMaximo, 'Precio unitario': m.precioUnitario,
      EAN: m.ean, Marca: m.marca, Descripción: m.descripcion, 'Formato comercial': m.formatoComercial, 'Peso neto (g)': m.pesoNetoGramos,
      'IVA (%)': m.iva, 'Condiciones de conservación': m.condicionesConservacion, 'Temperatura (°C)': m.temperaturaConservacion,
      'Tipo de fecha': fecha(m), 'Vida útil (días)': m.vidaUtilDias, 'Vida útil tras apertura (días)': m.vidaUtilTrasAperturaDias,
      Alérgenos: m.alergenos?.join('; '), Trazas: m.trazas?.join('; '), 'Ficha técnica': m.fichaTecnica?.nombre, Fotografía: m.fotografia?.nombre, Observaciones: m.notas,
    } };
  }), [materias, proveedores]);
  const categorias = [...new Set(materias.flatMap(m => m.categoria ? [m.categoria] : []))].sort(comparar.compare);
  const terminos = normalizar(busqueda.trim()).split(/\s+/).filter(Boolean);
  const visibles = filas.filter(({ m, asociados, datos }) => {
    if ((categoria && m.categoria !== categoria) || (proveedor && !asociados.some(p => p.id === proveedor)) || (tipoFecha && (m.tipoFecha ?? 'sin_declarar') !== tipoFecha)) return false;
    const texto = normalizar(Object.values(datos).join(' '));
    return terminos.every(t => texto.includes(t));
  }).sort((a,b) => {
    const x = a.datos[orden.campo], y = b.datos[orden.campo];
    if (x == null || y == null) return x == null ? y == null ? 0 : 1 : -1;
    return (typeof x === 'number' && typeof y === 'number' ? x - y : comparar.compare(String(x), String(y))) * (orden.asc ? 1 : -1);
  });

  function exportar() {
    exportToCSV(visibles.map(({ datos }) => Object.fromEntries(Object.entries(datos).map(([clave, valor]) => {
      const texto = typeof valor === 'string' ? valor.replace(/\r\n?/g, '\n') : valor;
      return [clave, typeof texto === 'string' && (/^\s*[=+@-]|^[\t\n]/.test(texto) || (clave === 'EAN' && texto)) ? `'${texto}` : texto];
    }))), 'materias_primas');
  }
  function eliminar(m: MateriaPrima) {
    setMateriaAEliminar(m);
    setConfirmacion({
      titulo: 'Quitar del catálogo',
      descripcion: `¿Quitar «${m.nombre}» del catálogo? Sus lotes históricos se conservan.`,
      textoConfirmar: 'Quitar',
      destructivo: true,
    });
  }
  async function ejecutarEliminar(m: MateriaPrima) {
    try {
      if (!await materiaPrimaService.delete(m.id)) throw new Error('No se encontró la ficha.');
      toast({ title: 'Materia prima eliminada del catálogo' });
      await cargar();
    } catch (e) { toast({ title: 'No se pudo eliminar', description: e instanceof Error ? e.message : undefined, variant: 'destructive' }); }
  }

  return <div className="space-y-5">
    <header className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex items-start gap-3"><span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Package className="size-6" aria-hidden="true" /></span><div><h1 className="text-2xl font-bold tracking-tight">Materias primas</h1><p className="mt-1 text-sm text-muted-foreground">Catálogo de productos, proveedores, conservación y documentación.</p></div></div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" className="rounded-xl" onClick={exportar} disabled={cargando || !!error || !visibles.length}><Download className="mr-2 size-4" />Exportar CSV</Button><Button className="rounded-xl" disabled={cargando || !!error} onClick={() => setFicha('nueva')}><Plus className="mr-2 size-4" />Nueva materia prima</Button></div>
    </header>
    <Card className="overflow-hidden rounded-2xl"><CardContent className="p-0">
      <div className="grid gap-3 border-b p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" /><Input className="rounded-xl pl-9" aria-label="Buscar en los campos del catálogo" placeholder="Buscar por cualquier campo…" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></div>
        <select className={SELECT} aria-label="Filtrar por categoría" value={categoria} onChange={e => setCategoria(e.target.value)}><option value="">Todas las categorías</option>{categorias.map(c => <option key={c}>{c}</option>)}</select>
        <select className={SELECT} aria-label="Filtrar por proveedor" value={proveedor} onChange={e => setProveedor(e.target.value)}><option value="">Todos los proveedores</option>{proveedores.map(p => <option value={p.id} key={p.id}>{p.nombre}</option>)}</select>
        <select className={SELECT} aria-label="Filtrar por tipo de fecha" value={tipoFecha} onChange={e => setTipoFecha(e.target.value)}><option value="">Todos los tipos de fecha</option><option value="caducidad">Caducidad</option><option value="consumo_preferente">Consumo preferente</option><option value="sin_declarar">Sin declarar</option></select>
      </div>
      {cargando ? <p role="status" className="p-6 text-sm text-muted-foreground">Cargando catálogo…</p> : error ? <div role="alert" className="space-y-2 p-6"><p className="text-sm text-destructive">{error}</p><Button variant="outline" onClick={cargar}>Reintentar</Button></div> : !visibles.length ? <div className="p-10 text-center"><p className="font-medium">{materias.length ? 'No hay resultados con estos filtros.' : 'Todavía no hay materias primas registradas.'}</p>{materias.length ? <Button variant="outline" className="mt-3 rounded-xl" onClick={() => {setBusqueda('');setCategoria('');setProveedor('');setTipoFecha('');}}>Limpiar filtros</Button> : <Button variant="outline" className="mt-3 rounded-xl" onClick={() => setFicha('nueva')}>Crear la primera</Button>}</div> : <Table><TableHeader className="bg-muted/40"><TableRow>{COLUMNAS.map(c => { const Icon = orden.campo === c ? orden.asc ? ArrowUp : ArrowDown : ArrowUpDown; return <TableHead key={c} aria-sort={orden.campo === c ? orden.asc ? 'ascending' : 'descending' : 'none'}><button type="button" className="inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground" onClick={() => setOrden({ campo: c, asc: orden.campo !== c || !orden.asc })}>{c}<Icon className="size-3" aria-hidden="true" /></button></TableHead>; })}<TableHead>Acciones</TableHead></TableRow></TableHeader><TableBody>{visibles.map(({ m, datos }) => <TableRow key={m.id}>{COLUMNAS.map(c => <TableCell key={c} className={c === 'Denominación' ? 'min-w-40' : 'whitespace-nowrap'}>{c === 'Denominación' ? <button type="button" className="text-left font-semibold hover:text-primary hover:underline" onClick={() => setFicha(m)}>{m.nombre}</button> : datos[c] === '' || datos[c] == null ? '—' : c === 'Precio unitario' ? Number(datos[c]).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 4 }) : datos[c]}</TableCell>)}<TableCell><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label={`Editar ${m.nombre}`} onClick={() => setFicha(m)}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon" className="hover:text-destructive" aria-label={`Eliminar ${m.nombre}`} onClick={() => void eliminar(m)}><Trash2 className="size-4" /></Button></div></TableCell></TableRow>)}</TableBody></Table>}
      {!cargando && !error && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{visibles.length} de {materias.length} materias primas</p>}
    </CardContent></Card>
    {enlace.noEncontrado && <p role="status" className="rounded-xl border bg-card p-4 text-sm">La materia prima enlazada no está disponible en este catálogo.</p>}
    <Dialog open={!!vista} onOpenChange={open => { if (!open) cerrarFicha(); }}>{vista && <MateriaPrimaFicha key={vista === 'nueva' ? 'nueva' : vista.id} materia={vista === 'nueva' ? null : vista} proveedores={proveedores} onCerrar={cerrarFicha} onGuardar={() => { toast({ title: vista === 'nueva' ? 'Materia prima creada' : 'Ficha actualizada' }); cerrarFicha(); void cargar(); }} />}</Dialog>
    <ConfirmacionDialog
      solicitud={confirmacion}
      onCancelar={() => { setConfirmacion(null); setMateriaAEliminar(null); }}
      onConfirmar={() => {
        const m = materiaAEliminar;
        setConfirmacion(null);
        setMateriaAEliminar(null);
        if (m) void ejecutarEliminar(m);
      }}
    />
  </div>;
}
