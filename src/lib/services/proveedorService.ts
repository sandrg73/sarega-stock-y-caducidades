import { getDB } from '@/db/connection';
import { materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import type { Proveedor } from '@/db/schema';
import { ambitoInventario, getCurrentEmpresaId } from './empresaHelper';

export type DatosProveedor = Omit<Proveedor, 'id' | 'empresaId' | 'codigo' | 'createdAt' | 'updatedAt' | 'deletedAt'>;

function siguienteNumero(registros: Proveedor[]) {
  return registros.reduce((max, p) => {
    const numero = p.codigo?.match(/^PROV-(\d+)$/)?.[1];
    return numero ? Math.max(max, Number(numero)) : max;
  }, 0) + 1;
}

function codigoProveedor(numero: number) {
  return `PROV-${String(numero).padStart(4, '0')}`;
}

export class ProveedorService {
  private async getEmpresaId(): Promise<string> {
    const empresaId = await getCurrentEmpresaId();
    if (!empresaId) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return empresaId;
  }

  async getAll(): Promise<Proveedor[]> {
    const empresaId = await this.getEmpresaId();
    const registros = await proveedoresRepository.findByEmpresa(empresaId);
    if (registros.every(p => p.codigo || p.deletedAt)) return registros.filter(p => !p.deletedAt);

    const db = await getDB();
    const tx = db.transaction('proveedores', 'readwrite');
    const actuales = await tx.store.index('by-empresa').getAll(empresaId);
    let numero = siguienteNumero(actuales);
    const visibles = actuales.filter(p => !p.deletedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const p of visibles) {
      if (!p.codigo) {
        p.codigo = codigoProveedor(numero++);
        await tx.store.put(p);
      }
    }
    await tx.done;
    return visibles;
  }

  async getActive(): Promise<Proveedor[]> {
    return (await this.getAll()).filter(p => p.activo);
  }

  async getById(id: string): Promise<Proveedor | null> {
    const empresaId = await this.getEmpresaId();
    const p = await proveedoresRepository.findById(id);
    return p && p.empresaId === empresaId && !p.deletedAt ? p : null;
  }

  async getProductos() {
    const productos = await materiasPrimasRepository.findByEmpresa(await this.getEmpresaId());
    return productos.filter(p => !p.deletedAt).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  async getHistorial(proveedorId: string) {
    const { empresa, incluye, establecimientos } = await ambitoInventario();
    if (!empresa) return [];
    const proveedor = await proveedoresRepository.findById(proveedorId);
    if (!proveedor || proveedor.deletedAt || proveedor.empresaId !== empresa.id) return [];
    const db = await getDB();
    const lotes = await db.getAllFromIndex('lotes', 'by-proveedor', proveedorId);
    const sedes = new Map(establecimientos.map(s => [s.id, s.nombre]));
    return lotes.filter(incluye)
      .sort((a, b) => b.fechaEntrada.localeCompare(a.fechaEntrada))
      .map(lote => ({ ...lote, establecimientoNombre: sedes.get(lote.establecimientoId) }));
  }

  private async guardar(data: DatosProveedor, id?: string): Promise<Proveedor> {
    const empresaId = await this.getEmpresaId();
    const razonSocial = (data.razonSocial ?? data.nombre).trim();
    if (!razonSocial) throw new Error('La razón social es obligatoria.');
    const nombreComercial = data.nombreComercial?.trim() || undefined;
    const cif = data.cif?.trim().toUpperCase() || undefined;
    const productosSuministrados = data.productosSuministrados;
    const db = await getDB();
    const tx = db.transaction(['proveedores', 'materiasPrimas'] as const, 'readwrite');
    const store = tx.objectStore('proveedores');
    const [todos, productos] = await Promise.all([
      store.index('by-empresa').getAll(empresaId),
      Promise.all((productosSuministrados ?? []).map(producto => tx.objectStore('materiasPrimas').get(producto))),
    ]);
    if (productos.some(producto => !producto || producto.deletedAt || producto.empresaId !== empresaId)) {
      await tx.done;
      throw new Error('Algún producto seleccionado no está disponible en esta empresa.');
    }
    const anterior = id ? todos.find(p => p.id === id && !p.deletedAt) : undefined;
    const duplicado = cif && todos.some(p => !p.deletedAt && p.id !== id && p.cif?.trim().toUpperCase() === cif);
    if ((id && !anterior) || duplicado) {
      await tx.done;
      throw new Error(duplicado ? 'Ya existe un proveedor con ese CIF/NIF.' : 'No se encontró el proveedor.');
    }

    const ahora = new Date().toISOString();
    const proveedor: Proveedor = {
      ...anterior, ...data, id: anterior?.id ?? crypto.randomUUID(), empresaId,
      nombre: nombreComercial || razonSocial, razonSocial, nombreComercial, cif,
      codigo: anterior?.codigo ?? codigoProveedor(siguienteNumero(todos)),
      createdAt: anterior?.createdAt ?? ahora, updatedAt: ahora,
    };
    await Promise.all([store.put(proveedor), tx.done]);
    return proveedor;
  }

  create(data: DatosProveedor): Promise<Proveedor> {
    return this.guardar(data);
  }

  update(id: string, data: DatosProveedor): Promise<Proveedor> {
    return this.guardar(data, id);
  }

  async delete(id: string): Promise<boolean> {
    if (!await this.getById(id)) return false;
    return proveedoresRepository.softDelete(id);
  }
}

export const proveedorService = new ProveedorService();
