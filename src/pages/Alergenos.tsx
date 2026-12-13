import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileText, HelpCircle, Pencil, Search, ShieldAlert, Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { exportToCSV } from '@/lib/services/csvExport';
import { alergenoService } from '@/lib/services/alergenoService';
import type { InformeProducto, InformeProveedor, InformeRecetaAlergenos, ResumenAlergenos } from '@/lib/services/alergenoService';
import { GRUPOS_ALERGENOS, GRUPO_POR_CODIGO } from '@/lib/alergenos';
import { AlergenoIcono } from '@/components/AlergenoIcono';
import type { DeclaracionAlergeno, EstadoAlergeno, GrupoAlergeno } from '@/db/schema';
import { useToast } from '@/components/ui/use-toast';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const textoCSV = (s: string) => (/^\s*[=+@-]|^[\t\n\r]/.test(s) ? `'${s.replace(/\r\n?/g, '\n')}` : s.replace(/\r\n?/g, '\n'));
const fechaCorta = (iso?: string) => iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

const ETIQUETA_ESTADO: Record<EstadoAlergeno, string> = {
  ingrediente: 'Ingrediente',
  trazas: 'Trazas',
  contaminacion_cruzada: 'Contaminación cruzada',
  ausencia_documentada: 'Ausencia documentada',
  sin_declarar: 'Sin declarar',
};

const CLASE_ESTADO: Record<EstadoAlergeno, string> = {
  ingrediente: 'bg-red-100 text-red-900',
  trazas: 'bg-amber-100 text-amber-900',
  contaminacion_cruzada: 'bg-orange-100 text-orange-900',
  ausencia_documentada: 'bg-emerald-100 text-emerald-900',
  sin_declarar: 'bg-muted text-muted-foreground',
};

function IconoEstado({ estado }: { estado: EstadoAlergeno }) {
  if (estado === 'ingrediente') return <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />;
  if (estado === 'trazas') return <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />;
  if (estado === 'contaminacion_cruzada') return <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />;
  if (estado === 'ausencia_documentada') return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />;
  return <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />;
}

function FilaIconos({ mapa }: { mapa: Record<GrupoAlergeno, EstadoAlergeno> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {GRUPOS_ALERGENOS.map(g => {
        const estado = mapa[g.codigo];
        return (
          <span key={g.codigo} title={`${g.nombre}: ${ETIQUETA_ESTADO[estado]}`} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium ${CLASE_ESTADO[estado]}`}>
            <AlergenoIcono grupo={g.codigo} className="h-4 w-4" />
            <span className="hidden xl:inline">{g.simbolo}</span>
          </span>
        );
      })}
    </div>
  );
}

export default function Alergenos() {
  const [productos, setProductos] = useState<InformeProducto[]>([]);
  const [proveedores, setProveedores] = useState<InformeProveedor[]>([]);
  const [recetas, setRecetas] = useState<InformeRecetaAlergenos[]>([]);
  const [resumen, setResumen] = useState<ResumenAlergenos>();
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [soloIncompletos, setSoloIncompletos] = useState(false);
  const [editando, setEditando] = useState<InformeProducto | InformeProveedor['proveedor'] | null>(null);
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [prods, provs, res, recs] = await Promise.all([
        alergenoService.informeProductos(),
        alergenoService.informeProveedores(),
        alergenoService.resumen(),
        alergenoService.informeRecetas(),
      ]);
      setProductos(prods); setProveedores(provs); setResumen(res); setRecetas(recs);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo cargar el control de alérgenos.'); }
    finally { setCargando(false); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const visibles = useMemo(() => {
    const filtro = normalizar(busqueda.trim());
    return productos.filter(p => {
      if (soloIncompletos && p.completo) return false;
      return normalizar([p.nombre, p.codigo ?? '', p.proveedores.join(' ')].join(' ')).includes(filtro);
    });
  }, [productos, busqueda, soloIncompletos]);

  const exportarProductos = useCallback(() => {
    const filas: string[][] = [
      ['Informe de alérgenos por producto', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
      ['Producto', 'Código/lote', 'Tipo', 'Proveedores', ...GRUPOS_ALERGENOS.map(g => g.nombre), 'Ingredientes', 'Trazas', 'Contaminación cruzada', 'Ausencia documentada', 'Sin declarar', 'Completo'],
      ...visibles.map(p => [
        p.nombre, p.codigo ?? '', p.tipo === 'materiaPrima' ? 'Materia prima' : 'Producto terminado', p.proveedores.join('; '),
        ...GRUPOS_ALERGENOS.map(g => ETIQUETA_ESTADO[p.mapa[g.codigo]]),
        String(p.ingredientes), String(p.trazas), String(p.contaminacionCruzada), String(p.ausenciaDocumentada), String(p.sinDeclarar), p.completo ? 'Sí' : 'No',
      ]),
    ];
    exportToCSV(filas.map(f => f.map(textoCSV)), 'informe-alergenos-productos.csv');
    toast({ title: 'Informe exportado', description: 'Se ha descargado el informe de alérgenos por producto.' });
  }, [visibles, toast]);

  const exportarRecetas = useCallback(() => {
    const filas: string[][] = [
      ['Matriz de alérgenos por receta (herencia automática desde materias primas y subrecetas)', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
      ['Código', 'Receta', 'Categoría', 'Versión', 'Revisión', ...GRUPOS_ALERGENOS.map(g => g.nombre), 'Ingredientes', 'Trazas', 'Contaminación cruzada', 'Ausencia documentada', 'Sin declarar', 'Completo'],
      ...recetas.map(r => [
        r.codigo, r.nombre, r.categoria ?? '', `v${r.version}`, r.fechaRevision,
        ...GRUPOS_ALERGENOS.map(g => ETIQUETA_ESTADO[r.mapa[g.codigo]]),
        String(r.ingredientes), String(r.trazas), String(r.contaminacionCruzada), String(r.ausenciaDocumentada), String(r.sinDeclarar), r.completo ? 'Sí' : 'No',
      ]),
    ];
    exportToCSV(filas.map(f => f.map(textoCSV)), 'matriz-alergenos-recetas.csv');
    toast({ title: 'Matriz exportada', description: 'Se ha descargado la matriz de alérgenos por receta.' });
  }, [recetas, toast]);

  const exportarProveedores = useCallback(() => {
    const filas: string[][] = [
      ['Informe de alérgenos por proveedor', '', '', '', '', '', '', ''],
      ['Proveedor', 'Productos suministrados', 'Ingredientes', 'Trazas', 'Contaminación cruzada', 'Ausencia documentada', 'Sin declarar', 'Completo', 'Declaración del proveedor'],
      ...proveedores.map(p => [
        p.proveedor.nombre, String(p.productos.length), String(p.ingredientes), String(p.trazas), String(p.contaminacionCruzada), String(p.ausenciaDocumentada), String(p.sinDeclarar),
        p.completo ? 'Sí' : 'No',
        (p.proveedor.declaracionesAlergenos ?? []).map(d => `${GRUPO_POR_CODIGO[d.grupo].nombre}: ${ETIQUETA_ESTADO[d.estado]}`).join('; ') || 'Sin declaración registrada',
      ]),
    ];
    exportToCSV(filas.map(f => f.map(textoCSV)), 'informe-alergenos-proveedores.csv');
    toast({ title: 'Informe exportado', description: 'Se ha descargado el informe de alérgenos por proveedor.' });
  }, [proveedores, toast]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Control de alérgenos</h1>
          <p className="text-sm text-muted-foreground">Los 14 grupos de declaración obligatoria (Reglamento (UE) 1169/2011, Anexo II). Se distingue presencia como ingrediente, posibles trazas, riesgo de contaminación cruzada y ausencia declarada documentalmente. Sin información documental, el grupo figura como «sin declarar»: nunca se infiere su ausencia. Las recetas heredan automáticamente los alérgenos de sus ingredientes y subrecetas.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportarProductos} disabled={!visibles.length} className="rounded-xl"><Download className="mr-2 h-4 w-4" /> Por producto</Button>
          <Button variant="outline" onClick={exportarProveedores} disabled={!proveedores.length} className="rounded-xl"><Download className="mr-2 h-4 w-4" /> Por proveedor</Button>
          <Button variant="outline" onClick={exportarRecetas} disabled={!recetas.length} className="rounded-xl"><Download className="mr-2 h-4 w-4" /> Matriz de recetas</Button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}

      {resumen && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Materias primas completas</p><p className="text-2xl font-bold">{resumen.materiasCompletas}<span className="text-sm font-normal text-muted-foreground"> / {resumen.totalMaterias}</span></p></div>
          <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Materias primas incompletas</p><p className="text-2xl font-bold text-amber-700">{resumen.materiasIncompletas}</p></div>
          <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Productos terminados completos</p><p className="text-2xl font-bold">{resumen.productosCompletos}<span className="text-sm font-normal text-muted-foreground"> / {resumen.totalProductos}</span></p></div>
          <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Productos terminados incompletos</p><p className="text-2xl font-bold text-amber-700">{resumen.productosIncompletos}</p></div>
        </div>
      )}

      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" /> Leyenda de estados</CardTitle></CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(ETIQUETA_ESTADO) as EstadoAlergeno[]).map(estado => (
              <span key={estado} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${CLASE_ESTADO[estado]}`}>
                <IconoEstado estado={estado} /> {ETIQUETA_ESTADO[estado]}
              </span>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">La ausencia documentada exige indicar la fuente (ficha técnica o declaración del proveedor) y su fecha. Los productos terminados y las recetas heredan ingredientes, trazas y contaminación cruzada de sus materias primas finales (incluidas las subrecetas); la ausencia solo se hereda si <strong>todas</strong> las materias primas finales la declaran documentalmente. Si cambia la ficha técnica de una materia prima, las recetas afectadas se actualizan automáticamente, pero las elaboraciones ya registradas conservan su foto histórica sin modificar.</p>
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader><CardTitle>Informe por producto</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input className="rounded-xl pl-9" placeholder="Buscar producto, código/lote o proveedor…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={soloIncompletos} onChange={e => setSoloIncompletos(e.target.checked)} className="size-4" />
              Solo declaraciones incompletas
            </label>
          </div>
          {cargando ? <p className="text-sm text-muted-foreground">Cargando alérgenos…</p> : (
            <div className="space-y-3">
              {visibles.map(p => (
                <div key={`${p.tipo}-${p.id}`} className="rounded-2xl border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{p.nombre} <span className="text-xs font-normal text-muted-foreground">· {p.tipo === 'materiaPrima' ? 'Materia prima' : 'Producto terminado'}{p.codigo ? ` · ${p.codigo}` : ''}</span></p>
                      <p className="text-xs text-muted-foreground">{p.proveedores.length ? `Proveedores: ${p.proveedores.join(', ')}` : 'Sin proveedor asociado'} · {p.detalle}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${p.completo ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
                        {p.completo ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                        {p.completo ? 'Completo' : `${p.sinDeclarar} sin declarar`}
                      </span>
                      {p.tipo === 'materiaPrima' && <Button size="sm" variant="outline" className="rounded-lg" onClick={() => setEditando(p)}><Pencil className="mr-1 h-3.5 w-3.5" /> Declaración</Button>}
                    </div>
                  </div>
                  <div className="mt-3"><FilaIconos mapa={p.mapa} /></div>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full bg-red-100 px-2.5 py-1 font-medium text-red-900">Ingredientes: {p.ingredientes}</span>
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-900">Trazas: {p.trazas}</span>
                    <span className="rounded-full bg-orange-100 px-2.5 py-1 font-medium text-orange-900">Contaminación cruzada: {p.contaminacionCruzada}</span>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-900">Ausencia documentada: {p.ausenciaDocumentada}</span>
                    <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground">Sin declarar: {p.sinDeclarar}</span>
                  </div>
                  {p.declaraciones.length > 0 && (
                    <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                      {p.declaraciones.map(d => (
                        <li key={d.grupo} className="flex flex-wrap items-center gap-1.5">
                          <AlergenoIcono grupo={d.grupo} className="h-4 w-4" />
                          <span className="font-medium text-foreground">{GRUPO_POR_CODIGO[d.grupo].nombre}:</span> {ETIQUETA_ESTADO[d.estado]}
                          {d.fuente && <span>· Fuente: {d.fuente}</span>}
                          {d.fecha && <span>· {fechaCorta(d.fecha)}</span>}
                          {d.responsable && <span>· {d.responsable}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {!visibles.length && <p className="py-8 text-center text-sm text-muted-foreground">Sin productos que coincidan con la búsqueda.</p>}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader><CardTitle>Matriz de alérgenos por receta</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">Herencia automática desde todas las materias primas finales, incluidas las subrecetas. La ausencia solo aparece si todas las materias primas finales la declaran documentalmente; en caso contrario el grupo queda «sin declarar».</p>
          {cargando ? <p className="text-sm text-muted-foreground">Cargando recetas…</p> : (
            <div className="space-y-3">
              {recetas.map(r => (
                <div key={r.recetaId} className="rounded-2xl border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{r.nombre} <span className="text-xs font-normal text-muted-foreground">· {r.codigo} · v{r.version} · rev. {fechaCorta(r.fechaRevision)}{r.categoria ? ` · ${r.categoria}` : ''}</span></p>
                      <p className="text-xs text-muted-foreground">
                        {r.materiasFinales.length ? `Materias primas finales: ${r.materiasFinales.map(m => m.nombre).join(', ')}` : 'Sin materias primas finales resueltas'}
                        {r.subrecetas.length ? ` · Subrecetas: ${r.subrecetas.map(s => `${s.codigo} ${s.nombre}`).join(', ')}` : ''}
                      </p>
                    </div>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${r.completo ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
                      {r.completo ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                      {r.completo ? 'Completo' : `${r.sinDeclarar} sin declarar`}
                    </span>
                  </div>
                  <div className="mt-3"><FilaIconos mapa={r.mapa} /></div>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full bg-red-100 px-2.5 py-1 font-medium text-red-900">Ingredientes: {r.ingredientes}</span>
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-900">Trazas: {r.trazas}</span>
                    <span className="rounded-full bg-orange-100 px-2.5 py-1 font-medium text-orange-900">Contaminación cruzada: {r.contaminacionCruzada}</span>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-900">Ausencia documentada: {r.ausenciaDocumentada}</span>
                    <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground">Sin declarar: {r.sinDeclarar}</span>
                  </div>
                  <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                    {r.detalle.filter(d => d.estado !== 'sin_declarar').map(d => (
                      <li key={d.grupo} className="flex flex-wrap items-center gap-1.5">
                        <AlergenoIcono grupo={d.grupo} className="h-4 w-4" />
                        <span className="font-medium text-foreground">{d.nombre}:</span> {ETIQUETA_ESTADO[d.estado]}
                        {d.estado === 'ingrediente' && d.comoIngrediente.length > 0 && <span>· en {d.comoIngrediente.map(c => `${c.nombre} (${c.ruta.join(' → ')})`).join('; ')}</span>}
                        {d.estado === 'trazas' && d.conTrazas.length > 0 && <span>· en {d.conTrazas.map(c => `${c.nombre} (${c.ruta.join(' → ')})`).join('; ')}</span>}
                        {d.estado === 'contaminacion_cruzada' && d.conContaminacionCruzada.length > 0 && <span>· en {d.conContaminacionCruzada.map(c => `${c.nombre} (${c.ruta.join(' → ')})`).join('; ')}</span>}
                        {d.estado === 'ausencia_documentada' && d.fuentes.length > 0 && <span>· Fuentes: {d.fuentes.join('; ')}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {!recetas.length && <p className="py-8 text-center text-sm text-muted-foreground">Sin recetas maestras registradas.</p>}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader><CardTitle>Informe por proveedor</CardTitle></CardHeader>
        <CardContent>
          {cargando ? <p className="text-sm text-muted-foreground">Cargando proveedores…</p> : (
            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Proveedor</TableHead><TableHead>Productos</TableHead><TableHead>Ingredientes</TableHead><TableHead>Trazas</TableHead><TableHead>Contam. cruzada</TableHead><TableHead>Ausencia doc.</TableHead><TableHead>Sin declarar</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">Acciones</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {proveedores.map(p => (
                    <TableRow key={p.proveedor.id}>
                      <TableCell className="font-medium">{p.proveedor.nombre}</TableCell>
                      <TableCell>{p.productos.length}</TableCell>
                      <TableCell>{p.ingredientes}</TableCell>
                      <TableCell>{p.trazas}</TableCell>
                      <TableCell>{p.contaminacionCruzada}</TableCell>
                      <TableCell>{p.ausenciaDocumentada}</TableCell>
                      <TableCell>{p.sinDeclarar}</TableCell>
                      <TableCell><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${p.completo ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>{p.completo ? 'Completo' : 'Incompleto'}</span></TableCell>
                      <TableCell className="text-right"><Button size="sm" variant="outline" className="rounded-lg" onClick={() => setEditando(p.proveedor)}><Pencil className="mr-1 h-3.5 w-3.5" /> Declaración</Button></TableCell>
                    </TableRow>
                  ))}
                  {!proveedores.length && <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">Sin proveedores registrados.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {resumen && (
        <Card className="rounded-2xl">
          <CardHeader><CardTitle>Cobertura por grupo de alérgeno</CardTitle></CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader><TableRow><TableHead>Grupo</TableHead><TableHead>Ingrediente</TableHead><TableHead>Trazas</TableHead><TableHead>Contaminación cruzada</TableHead><TableHead>Ausencia documentada</TableHead><TableHead>Sin declarar</TableHead></TableRow></TableHeader>
                <TableBody>
                  {resumen.porGrupo.map(g => (
                    <TableRow key={g.grupo}>
                      <TableCell><span className="inline-flex items-center gap-2"><AlergenoIcono grupo={g.grupo} className="h-5 w-5" /> {g.nombre}</span></TableCell>
                      <TableCell>{g.ingredientes}</TableCell>
                      <TableCell>{g.trazas}</TableCell>
                      <TableCell>{g.contaminacionCruzada}</TableCell>
                      <TableCell>{g.ausenciaDocumentada}</TableCell>
                      <TableCell>{g.sinDeclarar}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={!!editando} onOpenChange={open => { if (!open) setEditando(null); }}>
        {editando && <FormularioDeclaracion destino={editando} onCerrar={() => setEditando(null)} onGuardado={async () => { toast({ title: 'Declaración guardada' }); setEditando(null); await cargar(); }} />}
      </Dialog>
    </div>
  );
}

function FormularioDeclaracion({ destino, onCerrar, onGuardado }: {
  destino: InformeProducto | InformeProveedor['proveedor'];
  onCerrar: () => void;
  onGuardado: () => Promise<void>;
}) {
  const esMateria = 'tipo' in destino && destino.tipo === 'materiaPrima';
  const nombre = esMateria ? (destino as InformeProducto).nombre : (destino as InformeProveedor['proveedor']).nombre;
  const iniciales = (destino as InformeProducto).declaraciones ?? (destino as InformeProveedor['proveedor']).declaracionesAlergenos ?? [];
  const [declaraciones, setDeclaraciones] = useState<DeclaracionAlergeno[]>(iniciales);
  const [responsable, setResponsable] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const estadoDe = (grupo: GrupoAlergeno): EstadoAlergeno => declaraciones.find(d => d.grupo === grupo)?.estado ?? 'sin_declarar';
  const fijar = (grupo: GrupoAlergeno, estado: EstadoAlergeno) => {
    setDeclaraciones(prev => {
      const resto = prev.filter(d => d.grupo !== grupo);
      if (estado === 'sin_declarar') return resto;
      const anterior = prev.find(d => d.grupo === grupo);
      return [...resto, { grupo, estado: estado as DeclaracionAlergeno['estado'], fuente: anterior?.fuente, fecha: anterior?.fecha, responsable: anterior?.responsable }];
    });
  };
  const fijarCampo = (grupo: GrupoAlergeno, campo: 'fuente' | 'fecha', valor: string) => {
    setDeclaraciones(prev => prev.map(d => d.grupo === grupo ? { ...d, [campo]: valor } : d));
  };

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      if (esMateria) await alergenoService.guardarDeclaracionMateria((destino as InformeProducto).id, declaraciones, responsable.trim() || undefined);
      else await alergenoService.guardarDeclaracionProveedor((destino as InformeProveedor['proveedor']).id, declaraciones, responsable.trim() || undefined);
      await onGuardado();
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo guardar la declaración.'); }
    finally { setGuardando(false); }
  }

  return (
    <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
      <form onSubmit={guardar} className="space-y-4">
        <DialogHeader>
          <DialogTitle>Declaración de alérgenos</DialogTitle>
          <DialogDescription>{esMateria ? 'Materia prima' : 'Proveedor'}: {nombre}. La ausencia solo puede declararse con fuente documental. La contaminación cruzada se marca cuando existe un riesgo identificado (p. ej., líneas compartidas).</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <label className="block space-y-1 text-sm font-medium">Responsable de la declaración<Input className="rounded-xl" value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre de quien declara" /></label>
        <div className="grid gap-2 sm:grid-cols-2">
          {GRUPOS_ALERGENOS.map(g => {
            const estado = estadoDe(g.codigo);
            const declaracion = declaraciones.find(d => d.grupo === g.codigo);
            return (
              <div key={g.codigo} className="space-y-2 rounded-xl border p-3">
                <div className="flex items-center gap-2">
                  <AlergenoIcono grupo={g.codigo} className="h-9 w-9 shrink-0" />
                  <div className="min-w-0"><p className="text-sm font-medium">{g.nombre}</p><p className="truncate text-xs text-muted-foreground">{g.detalle}</p></div>
                </div>
                <label className="block space-y-1 text-sm font-medium">Estado
                  <select className={SELECT} value={estado} onChange={e => fijar(g.codigo, e.target.value as EstadoAlergeno)}>
                    <option value="sin_declarar">Sin declarar</option>
                    <option value="ingrediente">Presente como ingrediente</option>
                    <option value="trazas">Posibles trazas</option>
                    <option value="contaminacion_cruzada">Riesgo de contaminación cruzada</option>
                    <option value="ausencia_documentada">Ausencia documentada</option>
                  </select>
                </label>
                {estado !== 'sin_declarar' && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block space-y-1 text-sm font-medium">Fuente{estado === 'ausencia_documentada' ? ' *' : ''}<Input className="rounded-xl" value={declaracion?.fuente ?? ''} onChange={e => fijarCampo(g.codigo, 'fuente', e.target.value)} placeholder="Ficha técnica / declaración" /></label>
                    <label className="block space-y-1 text-sm font-medium">Fecha<Input type="date" className="rounded-xl" value={declaracion?.fecha ?? ''} onChange={e => fijarCampo(g.codigo, 'fecha', e.target.value)} /></label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" className="rounded-xl" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar declaración'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
