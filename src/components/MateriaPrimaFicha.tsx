import { useState } from 'react';
import type { FormEvent } from 'react';
import { Download, X } from 'lucide-react';
import type { ArchivoMateriaPrima, MateriaPrima, Proveedor } from '@/db/schema';
import { materiaPrimaService, suministra } from '@/lib/services/materiaPrimaService';
import type { DatosMateriaPrima } from '@/lib/services/materiaPrimaService';
import { CATEGORIAS_MATERIA_PRIMA, UNIDADES_MEDIDA } from '@/lib/types';
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NUTRIENTES, normalizarNutricion, type Nutriente, type ValoracionNutricional } from '@/lib/nutricion';
import { GRUPOS_ALERGENOS } from '@/lib/alergenos';
import { AlergenoIcono } from '@/components/AlergenoIcono';
import type { DeclaracionAlergeno, GrupoAlergeno } from '@/db/schema';
import { DocumentosRelacionados } from '@/components/DocumentosRelacionados';

export const ALERGENOS = GRUPOS_ALERGENOS.map(g => g.nombre);
const SELECT = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';

function leerArchivo(archivo: File): Promise<ArchivoMateriaPrima> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve({ nombre: archivo.name, datos: String(lector.result).split(',')[1] });
    lector.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    lector.readAsDataURL(archivo);
  });
}

function descargar(archivo: ArchivoMateriaPrima) {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(archivo.datos), c => c.charCodeAt(0))], { type: 'application/octet-stream' }));
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = archivo.nombre;
  enlace.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MateriaPrimaFicha({ materia, proveedores, onGuardar, onCerrar }: { materia: MateriaPrima | null; proveedores: Proveedor[]; onGuardar: () => void; onCerrar: () => void }) {
  const [form, setForm] = useState<DatosMateriaPrima>(() => ({
    nombre: materia?.nombre ?? '', categoria: materia?.categoria, unidad: materia?.unidad ?? 'kg', activa: materia?.activa ?? true,
    diasAlertaCaducidad: materia?.diasAlertaCaducidad ?? 7, ean: materia?.ean, marca: materia?.marca, descripcion: materia?.descripcion,
    formatoComercial: materia?.formatoComercial, pesoNetoGramos: materia?.pesoNetoGramos, precioUnitario: materia?.precioUnitario, iva: materia?.iva,
    stockMinimo: materia?.stockMinimo, stockMaximo: materia?.stockMaximo, condicionesConservacion: materia?.condicionesConservacion,
    temperaturaConservacion: materia?.temperaturaConservacion, tipoFecha: materia?.tipoFecha, vidaUtilDias: materia?.vidaUtilDias,
    vidaUtilTrasAperturaDias: materia?.vidaUtilTrasAperturaDias, alergenos: materia?.alergenos, trazas: materia?.trazas,
    declaracionesAlergenos: materia?.declaracionesAlergenos,
    fichaTecnica: materia?.fichaTecnica, fotografia: materia?.fotografia, notas: materia?.notas,
    proveedorPreferidoId: materia?.proveedorPreferidoId, proveedoresIds: materia ? proveedores.filter(p => suministra(p, materia)).map(p => p.id) : [],
  }));
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [tab, setTab] = useState('datos');
  const [baseNutricion, setBaseNutricion] = useState<ValoracionNutricional['base']>(materia?.nutricion?.base ?? '100g');
  const [fuenteNutricion, setFuenteNutricion] = useState(materia?.nutricion?.fuente ?? '');
  const [valoresNutricion, setValoresNutricion] = useState<Partial<Record<Nutriente, string>>>(() => Object.fromEntries(
    NUTRIENTES.map(([clave]) => [clave, String(materia?.nutricion?.valores[clave] ?? '')]),
  ));
  const set = <K extends keyof DatosMateriaPrima>(key: K, value: DatosMateriaPrima[K]) => setForm(prev => ({ ...prev, [key]: value }));

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (ocupado) return;
    setError(''); setOcupado(true);
    try {
      const valores: ValoracionNutricional['valores'] = {};
      let nutricion: ValoracionNutricional | undefined;
      try {
        for (const [clave, etiqueta, unidad] of NUTRIENTES) {
          const texto = valoresNutricion[clave]?.trim();
          if (!texto) continue;
          if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(texto)) throw new Error(`${etiqueta} (${unidad}): introduce un número igual o mayor que cero.`);
          valores[clave] = Number(texto.replace(',', '.'));
        }
        nutricion = normalizarNutricion({ base: baseNutricion, fuente: fuenteNutricion, valores });
      } catch (e) { setTab('nutricion'); throw e; }
      if (!form.nombre.trim() || !form.categoria?.trim() || !form.unidad.trim()) setTab('datos');
      const datos = { ...form, nutricion };
      if (materia) await materiaPrimaService.update(materia.id, datos);
      else await materiaPrimaService.create(datos);
      onGuardar();
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar la ficha.'); }
    finally { setOcupado(false); }
  }

  async function adjuntar(key: 'fichaTecnica' | 'fotografia', archivo?: File) {
    if (!archivo) return;
    setError('');
    if (archivo.size > 5 * 1024 * 1024) { setError('El archivo no puede superar 5 MB.'); return; }
    if (key === 'fotografia' && !['image/jpeg', 'image/png', 'image/webp'].includes(archivo.type)) { setError('Selecciona una imagen JPG, PNG o WebP.'); return; }
    setOcupado(true);
    try { set(key, await leerArchivo(archivo)); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo adjuntar el archivo.'); }
    finally { setOcupado(false); }
  }

  const numeros = [ ['pesoNetoGramos', 'Peso neto (g)'], ['precioUnitario', 'Precio unitario (€)'], ['iva', 'IVA (%)'], ['stockMinimo', 'Stock mínimo'], ['stockMaximo', 'Stock máximo'] ] as const;
  const conservacion = [ ['temperaturaConservacion', 'Temperatura de conservación (°C)'], ['vidaUtilDias', 'Vida útil orientativa (días)'], ['vidaUtilTrasAperturaDias', 'Vida útil tras la apertura (días)'] ] as const;
  const asociados = form.proveedoresIds ?? [];
  const estadoGrupo = (codigo: GrupoAlergeno): DeclaracionAlergeno['estado'] | '' => form.declaracionesAlergenos?.find(d => d.grupo === codigo)?.estado ?? '';
  const fijarGrupo = (codigo: GrupoAlergeno, estado: DeclaracionAlergeno['estado'] | '') => {
    setForm(prev => {
      const anterior = (prev.declaracionesAlergenos ?? []).find(d => d.grupo === codigo);
      const resto = (prev.declaracionesAlergenos ?? []).filter(d => d.grupo !== codigo);
      const declaraciones = estado ? [...resto, { grupo: codigo, estado, fuente: anterior?.fuente, fecha: anterior?.fecha, responsable: anterior?.responsable }] : resto;
      return { ...prev, declaracionesAlergenos: declaraciones };
    });
  };
  const foto = form.fotografia?.datos;
  const tipoFoto = foto?.startsWith('/9j/') ? 'jpeg' : foto?.startsWith('iVBORw0KGgo') ? 'png' : foto?.startsWith('UklGR') ? 'webp' : undefined;

  return <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-2xl p-4 sm:p-6">
    <DialogHeader><DialogTitle>{materia ? 'Ficha de materia prima' : 'Nueva materia prima'}</DialogTitle><DialogDescription>{materia?.codigo ?? 'El código interno se asigna automáticamente.'}</DialogDescription></DialogHeader>
    <form onSubmit={guardar} noValidate className="space-y-4">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl">{[['datos','Datos'],['proveedores','Proveedores'],['conservacion','Conservación'],['alergenos','Alérgenos'],['nutricion','Nutrición'],['adjuntos','Adjuntos']].map(([id,label]) => <TabsTrigger key={id} value={id} className="rounded-lg">{label}</TabsTrigger>)}</TabsList>
        <TabsContent value="nutricion" className="space-y-4">
          <div className="space-y-3 rounded-xl border bg-muted/40 p-4">
            <div><h3 className="font-semibold">Valoración nutricional</h3><p className="text-sm text-muted-foreground">Introduce los valores de la etiqueta o ficha técnica. Deja en blanco lo que no esté declarado; escribe 0 solo si la fuente lo indica.</p></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm font-medium">Base de referencia<select className={SELECT} value={baseNutricion} onChange={e => setBaseNutricion(e.target.value === '100ml' ? '100ml' : '100g')}><option value="100g">Por 100 g</option><option value="100ml">Por 100 ml</option></select></label>
              <label className="space-y-1 text-sm font-medium">Fuente (opcional)<Input className="rounded-xl bg-background" value={fuenteNutricion} onChange={e => setFuenteNutricion(e.target.value)} placeholder="Ej.: ficha técnica del proveedor" /></label>
            </div>
            <p className="text-xs text-muted-foreground">Cambiar la base no convierte los valores automáticamente.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {NUTRIENTES.map(([clave, etiqueta, unidad]) => <label key={clave} className="space-y-1 text-sm font-medium">{etiqueta} ({unidad})<Input className="rounded-xl" inputMode="decimal" value={valoresNutricion[clave] ?? ''} onChange={e => setValoresNutricion(prev => ({ ...prev, [clave]: e.target.value }))} placeholder="Sin declarar" /></label>)}
          </div>
        </TabsContent>
        <TabsContent value="datos" className="grid gap-3 sm:grid-cols-2">
          {([['nombre','Denominación *'],['ean','Código de barras EAN'],['marca','Marca comercial'],['formatoComercial','Formato comercial']] as const).map(([k,label]) => <label key={k} className="space-y-1 text-sm font-medium">{label}<Input className="rounded-xl" value={form[k] ?? ''} inputMode={k === 'ean' ? 'numeric' : undefined} onChange={e => set(k,e.target.value)} /></label>)}
          <label className="space-y-1 text-sm font-medium">Categoría *<Input className="rounded-xl" list="mp-categorias" value={form.categoria ?? ''} onChange={e => set('categoria',e.target.value)} /></label><datalist id="mp-categorias">{CATEGORIAS_MATERIA_PRIMA.map(c => <option value={c} key={c} />)}</datalist>
          <label className="space-y-1 text-sm font-medium">Unidad de medida *<Input className="rounded-xl" list="mp-unidades" value={form.unidad} onChange={e => set('unidad',e.target.value)} /></label><datalist id="mp-unidades">{UNIDADES_MEDIDA.map(u => <option value={u} key={u} />)}</datalist>
          {numeros.map(([k,label]) => <label className="space-y-1 text-sm font-medium" key={k}>{label}<Input className="rounded-xl" type="number" step="any" min={0} value={form[k] ?? ''} onChange={e => set(k,e.target.value === '' ? undefined : e.target.valueAsNumber)} /></label>)}
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Observaciones<Textarea className="rounded-xl" value={form.notas ?? ''} onChange={e => set('notas',e.target.value)} /></label>
        </TabsContent>
        <TabsContent value="proveedores" className="space-y-3">
          <p className="text-sm text-muted-foreground">Una materia prima puede tener varios proveedores. Los cambios se reflejan en sus fichas.</p>
          {!proveedores.length && <p className="text-sm">No hay proveedores registrados.</p>}
          <div className="grid gap-2 sm:grid-cols-2">{proveedores.map(p => <label key={p.id} className="flex items-center gap-2 rounded-xl border p-3 text-sm"><input className="accent-primary" type="checkbox" checked={asociados.includes(p.id)} onChange={e => set('proveedoresIds',e.target.checked ? [...asociados,p.id] : asociados.filter(id => id !== p.id))} />{p.nombre}{!p.activo && ' (inactivo)'}</label>)}</div>
          {asociados.length > 0 && <label className="block space-y-1 text-sm font-medium">Proveedor preferido<select className={SELECT} value={asociados.includes(form.proveedorPreferidoId ?? '') ? form.proveedorPreferidoId : asociados[0]} onChange={e => set('proveedorPreferidoId',e.target.value)}>{proveedores.filter(p => asociados.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>}
        </TabsContent>
        <TabsContent value="conservacion" className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Condiciones de conservación<Textarea className="rounded-xl" value={form.condicionesConservacion ?? ''} onChange={e => set('condicionesConservacion',e.target.value)} /></label>
          <label className="space-y-1 text-sm font-medium">Tipo de fecha<select className={SELECT} value={form.tipoFecha ?? ''} onChange={e => set('tipoFecha', (e.target.value || undefined) as MateriaPrima['tipoFecha'])}><option value="">Sin declarar</option><option value="caducidad">Caducidad</option><option value="consumo_preferente">Consumo preferente</option></select></label>
          {conservacion.map(([k,label]) => <label className="space-y-1 text-sm font-medium" key={k}>{label}<Input className="rounded-xl" type="number" step={k === 'temperaturaConservacion' ? 'any' : 1} value={form[k] ?? ''} onChange={e => set(k,e.target.value === '' ? undefined : e.target.valueAsNumber)} /></label>)}
        </TabsContent>
        <TabsContent value="alergenos" className="space-y-3">
          <p className="text-sm text-muted-foreground">«Sin declarar» no significa que el alérgeno esté ausente. La ausencia solo puede marcarse como <strong>ausencia documentada</strong> indicando la fuente (ficha técnica o declaración del proveedor).</p>
          <div className="grid gap-2 sm:grid-cols-2">{GRUPOS_ALERGENOS.map(g => {
            const estado = estadoGrupo(g.codigo);
            const declaracion = form.declaracionesAlergenos?.find(d => d.grupo === g.codigo);
            return <div key={g.codigo} className="space-y-2 rounded-xl border p-3">
              <div className="flex items-center gap-2">
                <AlergenoIcono grupo={g.codigo} className="h-9 w-9 shrink-0" />
                <div className="min-w-0"><p className="text-sm font-medium">{g.nombre}</p><p className="truncate text-xs text-muted-foreground">{g.detalle}</p></div>
              </div>
              <label className="block space-y-1 text-sm font-medium">Estado<select className={SELECT} value={estado} onChange={e => fijarGrupo(g.codigo, (e.target.value || '') as DeclaracionAlergeno['estado'] | '')}><option value="">Sin declarar</option><option value="ingrediente">Presente como ingrediente</option><option value="trazas">Posibles trazas</option><option value="ausencia_documentada">Ausencia documentada</option></select></label>
              {estado === 'ausencia_documentada' && <label className="block space-y-1 text-sm font-medium">Fuente documental *<Input className="rounded-xl" value={declaracion?.fuente ?? ''} onChange={e => setForm(prev => ({ ...prev, declaracionesAlergenos: (prev.declaracionesAlergenos ?? []).map(d => d.grupo === g.codigo ? { ...d, fuente: e.target.value } : d) }))} placeholder="Ej.: Ficha técnica del proveedor, rev. 2026-01" /></label>}
            </div>;
          })}</div>
        </TabsContent>
        <TabsContent value="adjuntos" className="space-y-4">
          {([['fichaTecnica','Ficha técnica'],['fotografia','Fotografía']] as const).map(([k,label]) => <div key={k} className="space-y-2 rounded-xl border p-3"><label className="block space-y-1 text-sm font-medium">{label} · hasta 5 MB<Input className="rounded-xl" type="file" disabled={ocupado} accept={k === 'fotografia' ? 'image/jpeg,image/png,image/webp' : undefined} onChange={e => { void adjuntar(k,e.target.files?.[0]); e.target.value = ''; }} /></label>{form[k] && <div className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{form[k]?.nombre}</span><Button variant="ghost" type="button" size="icon" aria-label={`Descargar ${label}`} onClick={() => { try { descargar(form[k]!); } catch { setError('No se pudo abrir el archivo guardado.'); } }}><Download className="size-4" /></Button><Button variant="ghost" type="button" size="icon" aria-label={`Quitar ${label}`} onClick={() => set(k,undefined)}><X className="size-4" /></Button></div>}</div>)}
          {foto && tipoFoto && <img src={`data:image/${tipoFoto};base64,${foto}`} alt="Fotografía de la materia prima" className="max-h-40 rounded-xl border object-contain" />}
          {materia && (
            <div className="border-t pt-4">
              <h3 className="mb-2 text-sm font-semibold">Almacén documental</h3>
              <DocumentosRelacionados tipo="materiaPrima" id={materia.id} preseleccion={{ materiaPrimaIds: [materia.id], origen: 'materia_prima', origenId: materia.id }} />
            </div>
          )}
        </TabsContent>
      </Tabs>
      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" className="rounded-xl" onClick={onCerrar} disabled={ocupado}>Cancelar</Button><Button type="submit" className="rounded-xl" disabled={ocupado}>{ocupado ? 'Procesando…' : 'Guardar ficha'}</Button></DialogFooter>
    </form>
  </DialogContent>;
}
