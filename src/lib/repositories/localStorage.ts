import type { Proveedor, MateriaPrima, Lote, AlertaNivel } from '../types';
import type { 
  IRepository, 
  IProveedorRepository, 
  IMateriaPrimaRepository, 
  ILoteRepository 
} from './base';

const STORAGE_KEYS = {
  proveedores: 'sarega_proveedores',
  materiasPrimas: 'sarega_materias_primas',
  lotes: 'sarega_lotes',
} as const;

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

function getCurrentISOString(): string {
  return new Date().toISOString();
}

function getFromStorage<T>(key: string): T[] {
  try {
    const data = localStorage.getItem(key);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

function saveToStorage<T>(key: string, data: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    console.error('Error saving to localStorage:', error);
  }
}

class BaseRepository<T extends { id: string }> implements IRepository<T> {
  constructor(private storageKey: string) {}

  async findAll(): Promise<T[]> {
    return getFromStorage<T>(this.storageKey);
  }

  async findById(id: string): Promise<T | null> {
    const items = await this.findAll();
    return items.find(item => item.id === id) || null;
  }

  async create(data: Omit<T, 'id' | 'createdAt' | 'updatedAt'>): Promise<T> {
    const items = await this.findAll();
    const now = getCurrentISOString();
    const newItem: T = {
      ...data,
      id: generateId(),
      createdAt: now,
      updatedAt: now,
    } as T;
    items.push(newItem);
    saveToStorage(this.storageKey, items);
    return newItem;
  }

  async update(id: string, data: Partial<Omit<T, 'id' | 'createdAt'>>): Promise<T | null> {
    const items = await this.findAll();
    const index = items.findIndex(item => item.id === id);
    if (index === -1) return null;

    items[index] = {
      ...items[index],
      ...data,
      updatedAt: getCurrentISOString(),
    };
    saveToStorage(this.storageKey, items);
    return items[index];
  }

  async delete(id: string): Promise<boolean> {
    const items = await this.findAll();
    const filtered = items.filter(item => item.id !== id);
    if (filtered.length === items.length) return false;
    saveToStorage(this.storageKey, filtered);
    return true;
  }
}

class ProveedorRepository extends BaseRepository<Proveedor> implements IProveedorRepository {
  constructor() {
    super(STORAGE_KEYS.proveedores);
  }

  async findByNombre(nombre: string): Promise<Proveedor | null> {
    const proveedores = await this.findAll();
    return proveedores.find(p => p.nombre.toLowerCase() === nombre.toLowerCase()) || null;
  }
}

class MateriaPrimaRepository extends BaseRepository<MateriaPrima> implements IMateriaPrimaRepository {
  constructor() {
    super(STORAGE_KEYS.materiasPrimas);
  }

  async findByProveedorId(proveedorId: string): Promise<MateriaPrima[]> {
    const materias = await this.findAll();
    return materias.filter(m => m.proveedorId === proveedorId);
  }

  async findByCategoria(categoria: string): Promise<MateriaPrima[]> {
    const materias = await this.findAll();
    return materias.filter(m => m.categoria === categoria);
  }
}

class LoteRepository extends BaseRepository<Lote> implements ILoteRepository {
  constructor() {
    super(STORAGE_KEYS.lotes);
  }

  async findByMateriaPrimaId(materiaPrimaId: string): Promise<Lote[]> {
    const lotes = await this.findAll();
    return lotes.filter(l => l.materiaPrimaId === materiaPrimaId);
  }

  async findByProveedorId(proveedorId: string): Promise<Lote[]> {
    const lotes = await this.findAll();
    return lotes.filter(l => l.proveedorId === proveedorId);
  }

  async findByEstado(estado: Lote['estado']): Promise<Lote[]> {
    const lotes = await this.findAll();
    return lotes.filter(l => l.estado === estado);
  }

  async findProximosACaducar(dias: number): Promise<Lote[]> {
    const lotes = await this.findAll();
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const fechaLimite = new Date(hoy);
    fechaLimite.setDate(fechaLimite.getDate() + dias);

    return lotes.filter(lote => {
      const caducidad = new Date(lote.fechaCaducidad);
      caducidad.setHours(0, 0, 0, 0);
      return caducidad <= fechaLimite && caducidad >= hoy && lote.estado !== 'consumido';
    });
  }

  async findCaducados(): Promise<Lote[]> {
    const lotes = await this.findAll();
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);

    return lotes.filter(lote => {
      const caducidad = new Date(lote.fechaCaducidad);
      caducidad.setHours(0, 0, 0, 0);
      return caducidad < hoy || lote.estado === 'caducado';
    });
  }
}

// Singleton instances
export const proveedorRepository = new ProveedorRepository();
export const materiaPrimaRepository = new MateriaPrimaRepository();
export const loteRepository = new LoteRepository();