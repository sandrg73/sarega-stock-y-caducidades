import { getDB } from '@/db/connection';
import { materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import type { MateriaPrima, Proveedor } from '@/db/schema';
import { normalizarNutricion } from '@/lib/nutricion';
import { getCurrentEmpresaId } from './empresaHelper';
import { normalizarDeclaraciones, sincronizarLegado } from './alergenoService';

export type DatosMateriaPrima = Omit<MateriaPrima, 'id' | 'empresaId' | 'codigo' | 'createdAt' | 'updatedAt' | 'deletedAt'> & { proveedoresIds?: string[] };

export function suministra(proveedor: Proveedor, materia: MateriaPrima) {
  return proveedor.productosSuministrados?.includes(materia.id) ?? (materia.proveedorPreferidoId === proveedor.id);
}

function siguienteCodigo(materias: MateriaPrima[]) {
  return 1 + materias.reduce((max, m) => Math.max(max, Number(m.codigo?.match(/^MP-(\d+)$/)?.[1] ?? 0)), 0);
}
const codigo = (n: number) => `MP-${String(n).padStart(4, '0')}`;

export class MateriaPrimaService {
  private async getEmpresaId() {
    const id = await getCurrentEmpresaId();
    if (!id) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return id;
  }

  async getAll() {
    const empresaId = await this.getEmpresaId();
    const db = await getDB();
    const tx = db.transaction('materiasPrimas', 'readwrite');
    const consulta = (async () => {
      const registros = await tx.store.index('by-empresa').getAll(empresaId);
      let numero = siguienteCodigo(registros);
      const visibles = registros.filter(m => !m.deletedAt);
      for (const materia of visibles) {
        if (!materia.codigo) {
          materia.codigo = codigo(numero++);
          await tx.store.put(materia);
        }
      }
      return visibles;
    })();
    const [visibles] = await Promise.all([consulta, tx.done]);
    return visibles;
  }

  async getProveedores() {
    return (await proveedoresRepository.findByEmpresa(await this.getEmpresaId()))
      .filter(p => !p.deletedAt).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  private async guardar(data: DatosMateriaPrima, id?: string): Promise<MateriaPrima> {
    const { proveedoresIds, ...campos } = data;
    if ('nutricion' in campos) campos.nutricion = normalizarNutricion(campos.nutricion);
    const nombre = campos.nombre.trim();
    if (!nombre || !campos.categoria?.trim() || !campos.unidad.trim()) throw new Error('Indica la denominación, la categoría y la unidad de medida.');
    const ean = campos.ean?.trim() || undefined;
    if (ean && !/^(\d{8}|\d{13})$/.test(ean)) throw new Error('El código EAN debe tener 8 o 13 dígitos.');
    if (ean && [...ean].reverse().reduce((suma, digito, i) => suma + Number(digito) * (i % 2 ? 3 : 1), 0) % 10 !== 0) throw new Error('El dígito de control del EAN no es válido.');
    const numeros = [campos.pesoNetoGramos, campos.precioUnitario, campos.iva, campos.stockMinimo, campos.stockMaximo, campos.vidaUtilDias, campos.vidaUtilTrasAperturaDias];
    if (numeros.some(n => n !== undefined && (!Number.isFinite(n) || n < 0)) || (campos.iva ?? 0) > 100) throw new Error('Revisa los valores numéricos. El IVA debe estar entre 0 y 100 %.');
    if (campos.temperaturaConservacion !== undefined && !Number.isFinite(campos.temperaturaConservacion)) throw new Error('La temperatura no es válida.');
    if ([campos.vidaUtilDias, campos.vidaUtilTrasAperturaDias].some(n => n !== undefined && !Number.isInteger(n))) throw new Error('Indica la vida útil en días enteros.');
    if (campos.stockMaximo !== undefined && (campos.stockMinimo ?? 0) > campos.stockMaximo) throw new Error('El stock máximo no puede ser inferior al mínimo.');
    if (campos.alergenos?.some(a => campos.trazas?.includes(a))) throw new Error('Un alérgeno presente como ingrediente no puede figurar también como traza.');
    if (campos.declaracionesAlergenos) {
      campos.declaracionesAlergenos = normalizarDeclaraciones(campos.declaracionesAlergenos);
      Object.assign(campos, sincronizarLegado(campos.declaracionesAlergenos));
    }

    const empresaId = await this.getEmpresaId();
    const db = await getDB();
    const tx = db.transaction(['materiasPrimas', 'proveedores'] as const, 'readwrite');
    const materiasStore = tx.objectStore('materiasPrimas');
    const proveedoresStore = tx.objectStore('proveedores');
    const guardar = (async () => {
      const [materias, proveedores] = await Promise.all([
        materiasStore.index('by-empresa').getAll(empresaId), proveedoresStore.index('by-empresa').getAll(empresaId),
      ]);
      const anterior = id ? materias.find(m => m.id === id && !m.deletedAt) : undefined;
      if (id && !anterior) throw new Error('No se encontró la materia prima.');
      if (ean && materias.some(m => !m.deletedAt && m.id !== id && m.ean === ean)) throw new Error('Ya existe una materia prima con ese EAN.');
      const seleccion = new Set(proveedoresIds ?? (campos.proveedorPreferidoId ? [campos.proveedorPreferidoId] : []));
      const disponibles = proveedores.filter(p => !p.deletedAt);
      if ([...seleccion].some(s => !disponibles.some(p => p.id === s))) throw new Error('Algún proveedor seleccionado no está disponible en esta empresa.');
      const proveedorPreferidoId = campos.proveedorPreferidoId && seleccion.has(campos.proveedorPreferidoId) ? campos.proveedorPreferidoId : [...seleccion][0];
      const ahora = new Date().toISOString();
      const materia: MateriaPrima = { ...anterior, ...campos, nombre, ean, proveedorPreferidoId, empresaId,
        id: anterior?.id ?? crypto.randomUUID(), codigo: anterior?.codigo ?? codigo(siguienteCodigo(materias)),
        createdAt: anterior?.createdAt ?? ahora, updatedAt: ahora };
      await materiasStore.put(materia);
      for (const p of disponibles) {
        const ids = p.productosSuministrados ?? materias.filter(m => m.proveedorPreferidoId === p.id).map(m => m.id);
        const incluir = seleccion.has(p.id);
        if (ids.includes(materia.id) === incluir) continue;
        await proveedoresStore.put({ ...p, productosSuministrados: incluir ? [...ids, materia.id] : ids.filter(i => i !== materia.id), updatedAt: ahora });
      }
      return materia;
    })();
    try {
      const [materia] = await Promise.all([guardar, tx.done]);
      return materia;
    } catch (error) {
      try { tx.abort(); } catch { /* La transacción puede haber abortado ya. */ }
      throw error;
    }
  }

  create(data: DatosMateriaPrima) { return this.guardar(data); }
  update(id: string, data: DatosMateriaPrima) { return this.guardar(data, id); }

  async delete(id: string) {
    const empresaId = await this.getEmpresaId();
    const materia = await materiasPrimasRepository.findById(id);
    return materia?.empresaId === empresaId && !materia.deletedAt ? materiasPrimasRepository.softDelete(id) : false;
  }
}

export const materiaPrimaService = new MateriaPrimaService();
