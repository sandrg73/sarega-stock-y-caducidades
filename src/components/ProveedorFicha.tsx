import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileText, Plus, X } from 'lucide-react';
import type { AdjuntoProveedor, MateriaPrima, Proveedor } from '@/db/schema';
import { proveedorService } from '@/lib/services/proveedorService';
import type { DatosProveedor } from '@/lib/services/proveedorService';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { DocumentosRelacionados } from '@/components/DocumentosRelacionados';

const CAMPOS = [
  { key: 'razonSocial', label: 'Razón social *' },
  { key: 'nombreComercial', label: 'Nombre comercial' },
  { key: 'cif', label: 'CIF/NIF' },
  { key: 'registroSanitario', label: 'Número de registro sanitario' },
  { key: 'direccion', label: 'Dirección' },
  { key: 'contacto', label: 'Persona de contacto' },
  { key: 'telefono', label: 'Teléfono', type: 'tel' },
  { key: 'email', label: 'Correo electrónico', type: 'email' },
] as const;

function leerAdjunto(file: File): Promise<AdjuntoProveedor> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}.`));
    reader.onload = () => resolve({ id: crypto.randomUUID(), nombre: file.name, contenidoBase64: String(reader.result).split(',')[1] });
    reader.readAsDataURL(file);
  });
}

function descargarAdjunto(adjunto: AdjuntoProveedor) {
  const bytes = Uint8Array.from(atob(adjunto.contenidoBase64), char => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = adjunto.nombre;
  enlace.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ProveedorFicha({ proveedor, productos, onGuardado, onCerrar }: {
  proveedor: Proveedor | null;
  productos: MateriaPrima[];
  onGuardado: () => void;
  onCerrar: () => void;
}) {
  const [form, setForm] = useState<DatosProveedor>(() => ({
    nombre: proveedor?.nombre ?? '', razonSocial: proveedor?.razonSocial ?? proveedor?.nombre ?? '',
    nombreComercial: proveedor?.nombreComercial, cif: proveedor?.cif, registroSanitario: proveedor?.registroSanitario,
    direccion: proveedor?.direccion, contacto: proveedor?.contacto, telefono: proveedor?.telefono,
    email: proveedor?.email, notas: proveedor?.notas, activo: proveedor?.activo ?? true,
    productosSuministrados: proveedor?.productosSuministrados ?? productos.filter(p => p.proveedorPreferidoId === proveedor?.id && proveedor).map(p => p.id),
    homologacion: proveedor?.homologacion ?? { estado: 'pendiente', fecha: '', evaluacion: '' },
    adjuntos: proveedor?.adjuntos ?? [], incidencias: proveedor?.incidencias ?? [],
  }));
  const [tab, setTab] = useState('datos');
  const [historial, setHistorial] = useState<Awaited<ReturnType<typeof proveedorService.getHistorial>> | null>(null);
  const [errorHistorial, setErrorHistorial] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [adjuntando, setAdjuntando] = useState(false);
  const incidencias = form.incidencias ?? [];
  const idsProductos = form.productosSuministrados ?? [];
  const nombres = new Map(productos.map(p => [p.id, p.nombre]));

  useEffect(() => {
    if (!proveedor || tab !== 'historial') return;
    let vigente = true;
    proveedorService.getHistorial(proveedor.id).then(lotes => {
      if (vigente) { setHistorial(lotes); setErrorHistorial(false); }
    }).catch(() => { if (vigente) setErrorHistorial(true); });
    return () => { vigente = false; };
  }, [proveedor, tab]);

  async function guardar(event: FormEvent) {
    event.preventDefault();
    if (guardando || adjuntando) return;
    setError('');
    if (!form.razonSocial?.trim() || (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))) {
      setTab('datos');
      setError(!form.razonSocial?.trim() ? 'Indica la razón social.' : 'Indica un correo electrónico válido.');
      return;
    }
    if (incidencias.some(item => !item.fecha || !item.descripcion.trim())) {
      setTab('incidencias');
      setError('Cada incidencia necesita una fecha y una descripción.');
      return;
    }
    setGuardando(true);
    try {
      const datos = { ...form, email: form.email?.trim() };
      if (proveedor) await proveedorService.update(proveedor.id, datos);
      else await proveedorService.create(datos);
      onGuardado();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la ficha.');
    } finally { setGuardando(false); }
  }

  async function adjuntar(files: File[]) {
    if (!files.length) return;
    setError('');
    if (files.some(file => file.size > 5 * 1024 * 1024)) {
      setError('Cada documento puede pesar hasta 5 MB.');
      return;
    }
    setAdjuntando(true);
    try {
      const adjuntos = await Promise.all(files.map(leerAdjunto));
      setForm(prev => ({ ...prev, adjuntos: [...(prev.adjuntos ?? []), ...adjuntos] }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron adjuntar los documentos.');
    } finally { setAdjuntando(false); }
  }

  return (
    <DialogContent className="w-[calc(100%-1rem)] max-w-3xl max-h-[92dvh] overflow-y-auto rounded-xl p-4 sm:p-6">
      <DialogHeader>
        <DialogTitle className="text-xl">{proveedor ? 'Ficha del proveedor' : 'Nuevo proveedor'}</DialogTitle>
        <DialogDescription>{proveedor?.codigo ?? 'El código se asigna automáticamente al guardar.'}</DialogDescription>
      </DialogHeader>
      <form onSubmit={guardar} noValidate className="space-y-4">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl p-1">
            {[['datos', 'Datos'], ['productos', 'Productos'], ['documentos', 'Documentos'], ['evaluacion', 'Homologación'], ['incidencias', 'Incidencias'], ['historial', 'Historial']].map(([value, label]) => (
              <TabsTrigger key={value} value={value} className="rounded-lg">{label}</TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="datos" className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {CAMPOS.map(campo => <div key={campo.key} className="space-y-1.5">
                <Label htmlFor={`prov-${campo.key}`}>{campo.label}</Label>
                <Input id={`prov-${campo.key}`} type={'type' in campo ? campo.type : 'text'} required={campo.key === 'razonSocial'} value={form[campo.key] ?? ''} onChange={e => setForm({ ...form, [campo.key]: e.target.value })} />
              </div>)}
            </div>
            <label className="flex items-center gap-2 rounded-lg border p-3 text-sm font-medium"><Checkbox checked={form.activo} onCheckedChange={v => setForm({ ...form, activo: v === true })} /> Proveedor activo</label>
            <div className="space-y-1.5"><Label htmlFor="prov-notas">Observaciones</Label><Textarea id="prov-notas" value={form.notas ?? ''} onChange={e => setForm({ ...form, notas: e.target.value })} /></div>
          </TabsContent>
          <TabsContent value="productos" className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground">Selecciona las materias primas que suministra este proveedor.</p>
            {!productos.length && <p className="rounded-lg border border-dashed p-4 text-sm">No hay productos en el catálogo. Puedes crearlos en Materias Primas.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {productos.map(p => <label key={p.id} className="flex items-center gap-2 rounded-lg border p-3 text-sm">
                <Checkbox checked={idsProductos.includes(p.id)} onCheckedChange={v => setForm({ ...form, productosSuministrados: v === true ? [...idsProductos, p.id] : idsProductos.filter(id => id !== p.id) })} />{p.nombre}
              </label>)}
              {idsProductos.filter(id => !nombres.has(id)).map(id => <label key={id} className="flex items-center gap-2 rounded-lg border p-3 text-sm"><Checkbox checked onCheckedChange={() => setForm({ ...form, productosSuministrados: idsProductos.filter(productoId => productoId !== id) })} />Producto fuera del catálogo</label>)}
            </div>
          </TabsContent>
          <TabsContent value="documentos" className="mt-4 space-y-3">
            <Label htmlFor="prov-archivos">Adjuntar documentación (hasta 5 MB por archivo)</Label>
            <Input id="prov-archivos" type="file" multiple disabled={adjuntando || guardando} onChange={e => { void adjuntar(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
            {!form.adjuntos?.length && <p className="text-sm text-muted-foreground">No hay documentos adjuntos.</p>}
            {form.adjuntos?.map(doc => <div key={doc.id} className="flex items-center gap-2 rounded-lg border p-2 text-sm">
              <FileText className="size-4 shrink-0 text-muted-foreground" /><span className="flex-1 truncate" title={doc.nombre}>{doc.nombre}</span>
              <Button type="button" size="icon" variant="ghost" aria-label={`Descargar ${doc.nombre}`} onClick={() => { try { descargarAdjunto(doc); } catch { setError('No se pudo leer el documento adjunto.'); } }}><Download className="size-4" /></Button>
              <Button type="button" size="icon" variant="ghost" aria-label={`Quitar ${doc.nombre}`} onClick={() => setForm({ ...form, adjuntos: form.adjuntos?.filter(d => d.id !== doc.id) })}><X className="size-4" /></Button>
            </div>)}
            {proveedor && (
              <div className="border-t pt-4">
                <h3 className="mb-2 text-sm font-semibold">Almacén documental</h3>
                <DocumentosRelacionados tipo="proveedor" id={proveedor.id} preseleccion={{ proveedorIds: [proveedor.id], origen: 'proveedor', origenId: proveedor.id }} />
              </div>
            )}
          </TabsContent>
          <TabsContent value="evaluacion" className="mt-4 space-y-3">
            {form.homologacion && <><div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="prov-homologacion">Estado de homologación</Label><select id="prov-homologacion" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.homologacion.estado} onChange={e => setForm({ ...form, homologacion: { ...form.homologacion!, estado: e.target.value as NonNullable<Proveedor['homologacion']>['estado'] } })}><option value="pendiente">Pendiente</option><option value="homologado">Homologado</option><option value="no_homologado">No homologado</option></select></div>
              <div className="space-y-1.5"><Label htmlFor="prov-fecha-evaluacion">Fecha de evaluación</Label><Input id="prov-fecha-evaluacion" type="date" value={form.homologacion.fecha} onChange={e => setForm({ ...form, homologacion: { ...form.homologacion!, fecha: e.target.value } })} /></div>
            </div><div className="space-y-1.5"><Label htmlFor="prov-evaluacion">Evaluación del proveedor</Label><Textarea id="prov-evaluacion" rows={4} value={form.homologacion.evaluacion} onChange={e => setForm({ ...form, homologacion: { ...form.homologacion!, evaluacion: e.target.value } })} /></div></>}
          </TabsContent>
          <TabsContent value="incidencias" className="mt-4 space-y-3">
            {!incidencias.length && <p className="text-sm text-muted-foreground">No hay incidencias ni no conformidades registradas.</p>}
            {incidencias.map(item => {
              const cambiar = (cambio: Partial<typeof item>) => setForm({ ...form, incidencias: incidencias.map(i => i.id === item.id ? { ...i, ...cambio } : i) });
              return <div key={item.id} className="space-y-2 rounded-xl border p-3">
                <div className="flex flex-wrap items-end gap-3"><div><Label htmlFor={`fecha-${item.id}`}>Fecha *</Label><Input id={`fecha-${item.id}`} type="date" required value={item.fecha} onChange={e => cambiar({ fecha: e.target.value })} /></div><label className="flex h-10 items-center gap-2 text-sm"><Checkbox checked={item.cerrada} onCheckedChange={v => cambiar({ cerrada: v === true })} /> Cerrada</label><Button type="button" variant="ghost" className="ml-auto" onClick={() => setForm({ ...form, incidencias: incidencias.filter(i => i.id !== item.id) })}>Quitar</Button></div>
                <Label htmlFor={`descripcion-${item.id}`}>Incidencia o no conformidad *</Label><Textarea id={`descripcion-${item.id}`} required value={item.descripcion} onChange={e => cambiar({ descripcion: e.target.value })} />
                <Label htmlFor={`medida-${item.id}`}>Medida correctiva</Label><Textarea id={`medida-${item.id}`} value={item.medidaCorrectiva} onChange={e => cambiar({ medidaCorrectiva: e.target.value })} />
              </div>;
            })}
            <Button type="button" variant="outline" className="rounded-lg" onClick={() => setForm({ ...form, incidencias: [...incidencias, { id: crypto.randomUUID(), fecha: '', descripcion: '', medidaCorrectiva: '', cerrada: false }] })}><Plus className="mr-2 size-4" /> Añadir incidencia</Button>
          </TabsContent>
          <TabsContent value="historial" className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground">Entradas de lotes en el ámbito seleccionado, incluidas las de lotes archivados.</p>
            {!proveedor ? <p className="text-sm">Guarda la ficha para consultar sus suministros.</p> : errorHistorial ? <p role="alert" className="text-sm text-destructive">No se pudo cargar el historial.</p> : !historial ? <p role="status" className="text-sm">Cargando historial…</p> : !historial.length ? <p className="text-sm">No hay suministros registrados en el ámbito seleccionado.</p> : (
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted"><tr>{['Entrada', 'Establecimiento', 'Lote', 'Producto', 'Cantidad inicial'].map(c => <th key={c} scope="col" className="px-3 py-2">{c}</th>)}</tr></thead>
                  <tbody>{historial.map(lote => <tr key={lote.id} className="border-t">
                    <td className="px-3 py-2 tabular-nums">{lote.fechaEntrada.slice(0, 10).split('-').reverse().join('/')}</td>
                    <td className="px-3 py-2">{lote.establecimientoNombre}</td>
                    <td className="px-3 py-2">{lote.deletedAt ? <>{lote.numeroLote} <span className="inline-block rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Archivado</span></> : <Link className="font-medium text-primary underline-offset-2 hover:underline" to={`/lotes?lote=${encodeURIComponent(lote.id)}`}>{lote.numeroLote}</Link>}</td>
                    <td className="px-3 py-2">{nombres.get(lote.materiaPrimaId) ?? 'Producto fuera del catálogo'}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{lote.cantidadInicial} {lote.unidad}</td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
          </TabsContent>
        </Tabs>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <DialogFooter className="gap-2"><Button type="button" variant="outline" disabled={guardando} onClick={onCerrar}>Cancelar</Button><Button type="submit" disabled={guardando || adjuntando}>{guardando ? 'Guardando…' : adjuntando ? 'Adjuntando…' : 'Guardar proveedor'}</Button></DialogFooter>
      </form>
    </DialogContent>
  );
}
