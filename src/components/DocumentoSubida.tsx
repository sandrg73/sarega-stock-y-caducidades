import { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import type { CategoriaDocumentoArchivo } from '@/db/schema';
import {
  CATEGORIAS_DOCUMENTO, MAX_BYTES_DOCUMENTO, formatearTamano, inferirCategoria,
  leerArchivoBase64, subirDocumento,
} from '@/lib/services/documentoService';
import type { DatosSubida } from '@/lib/services/documentoService';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';

export interface CatalogoRelaciones {
  proveedores: { id: string; nombre: string }[];
  materiasPrimas: { id: string; nombre: string }[];
  productosTerminados: { id: string; nombre: string }[];
  lotes: { id: string; etiqueta: string }[];
}

interface ArchivoPendiente {
  nombre: string;
  contenidoBase64: string;
  tipoMime: string;
  tamanoBytes: number;
  categoria: CategoriaDocumentoArchivo;
}

const alternar = (lista: string[], id: string, activo: boolean) =>
  activo ? [...new Set([...lista, id])] : lista.filter(x => x !== id);

/**
 * Formulario de subida reutilizable (página Documentos y fichas).
 * Lee los archivos a base64, permite clasificarlos y relacionarlos con
 * proveedores, productos y lotes, y los guarda en IndexedDB.
 */
export function DocumentoSubida({ catalogo, preseleccion, onSubido, onError }: {
  catalogo: CatalogoRelaciones;
  preseleccion?: Partial<Pick<DatosSubida, 'proveedorIds' | 'materiaPrimaIds' | 'productoTerminadoIds' | 'loteIds' | 'establecimientoId' | 'entradaId' | 'documentoId' | 'origen' | 'origenId'>>;
  onSubido: () => void;
  onError: (mensaje: string) => void;
}) {
  const [pendientes, setPendientes] = useState<ArchivoPendiente[]>([]);
  const [categoria, setCategoria] = useState<CategoriaDocumentoArchivo | ''>('');
  const [descripcion, setDescripcion] = useState('');
  const [fechaDocumento, setFechaDocumento] = useState('');
  const [responsable, setResponsable] = useState('');
  const [proveedorIds, setProveedorIds] = useState<string[]>(preseleccion?.proveedorIds ?? []);
  const [materiaPrimaIds, setMateriaPrimaIds] = useState<string[]>(preseleccion?.materiaPrimaIds ?? []);
  const [productoTerminadoIds, setProductoTerminadoIds] = useState<string[]>(preseleccion?.productoTerminadoIds ?? []);
  const [loteIds, setLoteIds] = useState<string[]>(preseleccion?.loteIds ?? []);
  const [subiendo, setSubiendo] = useState(false);

  useEffect(() => {
    setProveedorIds(preseleccion?.proveedorIds ?? []);
    setMateriaPrimaIds(preseleccion?.materiaPrimaIds ?? []);
    setProductoTerminadoIds(preseleccion?.productoTerminadoIds ?? []);
    setLoteIds(preseleccion?.loteIds ?? []);
  }, [preseleccion]);

  async function anadirArchivos(files: File[]) {
    if (!files.length) return;
    const grandes = files.filter(f => f.size > MAX_BYTES_DOCUMENTO);
    if (grandes.length) {
      onError(`«${grandes[0].name}» supera el máximo de ${formatearTamano(MAX_BYTES_DOCUMENTO)} por archivo.`);
      return;
    }
    try {
      const leidos = await Promise.all(files.map(async f => ({
        nombre: f.name,
        ...(await leerArchivoBase64(f)),
        categoria: categoria || inferirCategoria(f.name, f.type),
      })));
      setPendientes(prev => [...prev, ...leidos]);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'No se pudieron leer los archivos.');
    }
  }

  async function subir() {
    if (!pendientes.length || subiendo) return;
    setSubiendo(true);
    try {
      for (const p of pendientes) {
        await subirDocumento({
          nombre: p.nombre,
          contenidoBase64: p.contenidoBase64,
          tipoMime: p.tipoMime,
          tamanoBytes: p.tamanoBytes,
          categoria: categoria || p.categoria,
          descripcion: descripcion || undefined,
          fechaDocumento: fechaDocumento || undefined,
          establecimientoId: preseleccion?.establecimientoId,
          proveedorIds, materiaPrimaIds, productoTerminadoIds, loteIds,
          entradaId: preseleccion?.entradaId,
          documentoId: preseleccion?.documentoId,
          origen: preseleccion?.origen ?? 'subida',
          origenId: preseleccion?.origenId,
          subidoPor: responsable || undefined,
        });
      }
      setPendientes([]);
      setDescripcion('');
      setFechaDocumento('');
      onSubido();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'No se pudo subir el documento.');
    } finally { setSubiendo(false); }
  }

  const grupo = (titulo: string, items: { id: string; etiqueta: string }[], seleccion: string[], fijar: (ids: string[]) => void) =>
    items.length ? (
      <div className="space-y-1.5">
        <Label>{titulo}</Label>
        <div className="grid max-h-36 gap-1 overflow-y-auto rounded-xl border p-2 sm:grid-cols-2">
          {items.map(item => (
            <label key={item.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-accent">
              <Checkbox checked={seleccion.includes(item.id)} onCheckedChange={v => fijar(alternar(seleccion, item.id, v === true))} />
              <span className="min-w-0 truncate" title={item.etiqueta}>{item.etiqueta}</span>
            </label>
          ))}
        </div>
      </div>
    ) : null;

  return (
    <div className="space-y-3 rounded-2xl border p-4">
      <div className="space-y-1.5">
        <Label htmlFor="doc-archivos">Archivos (hasta {formatearTamano(MAX_BYTES_DOCUMENTO)} por archivo)</Label>
        <Input id="doc-archivos" type="file" multiple disabled={subiendo}
          onChange={e => { void anadirArchivos(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      </div>
      {pendientes.length > 0 && (
        <ul className="space-y-1 text-sm">
          {pendientes.map((p, i) => (
            <li key={`${p.nombre}-${i}`} className="flex items-center gap-2 rounded-lg bg-muted/60 px-2 py-1.5">
              <span className="min-w-0 flex-1 truncate" title={p.nombre}>{p.nombre}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{formatearTamano(p.tamanoBytes)}</span>
              <button type="button" className="shrink-0 text-destructive hover:underline"
                onClick={() => setPendientes(prev => prev.filter((_, j) => j !== i))}>Quitar</button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="doc-categoria">Categoría</Label>
          <select id="doc-categoria" className={SELECT} value={categoria} onChange={e => setCategoria(e.target.value as CategoriaDocumentoArchivo | '')}>
            <option value="">Detectar por nombre del archivo</option>
            {CATEGORIAS_DOCUMENTO.map(c => <option key={c.codigo} value={c.codigo}>{c.etiqueta}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="doc-fecha">Fecha del documento</Label>
          <Input id="doc-fecha" type="date" value={fechaDocumento} onChange={e => setFechaDocumento(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="doc-descripcion">Descripción</Label>
        <Textarea id="doc-descripcion" rows={2} value={descripcion} onChange={e => setDescripcion(e.target.value)}
          placeholder="Notas sobre el documento (nº de factura, resultado del análisis…)" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="doc-responsable">Subido por</Label>
        <Input id="doc-responsable" value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre de la persona que adjunta el documento" />
      </div>
      {grupo('Proveedores relacionados', catalogo.proveedores.map(p => ({ id: p.id, etiqueta: p.nombre })), proveedorIds, setProveedorIds)}
      {grupo('Materias primas relacionadas', catalogo.materiasPrimas.map(m => ({ id: m.id, etiqueta: m.nombre })), materiaPrimaIds, setMateriaPrimaIds)}
      {grupo('Productos terminados relacionados', catalogo.productosTerminados.map(p => ({ id: p.id, etiqueta: p.nombre })), productoTerminadoIds, setProductoTerminadoIds)}
      {grupo('Lotes relacionados', catalogo.lotes, loteIds, setLoteIds)}
      <Button type="button" className="rounded-xl" disabled={!pendientes.length || subiendo} onClick={() => void subir()}>
        <Upload className="mr-2 size-4" /> {subiendo ? 'Subiendo…' : `Subir ${pendientes.length || ''} documento${pendientes.length === 1 ? '' : 's'}`.trim()}
      </Button>
    </div>
  );
}
