import { getDB, writeTransaction } from '../connection';
import { generateId, nowISO } from '../schema';
import type { SaregaDBSchema, BaseEntity } from '../schema';

type StoreName = keyof SaregaDBSchema;
type Entity<T extends StoreName> = SaregaDBSchema[T]['value'];
type Key<T extends StoreName> = SaregaDBSchema[T]['key'];

/**
 * Repositorio base genérico para operaciones CRUD
 * Proporciona métodos comunes tipados para cada entity store
 */
export class BaseRepository<T extends StoreName> {
  protected storeName: T;

  constructor(storeName: T) {
    this.storeName = storeName;
  }

  protected async getDB() {
    return getDB();
  }

  /** Obtiene una entidad por ID */
  async findById(id: Key<T>): Promise<Entity<T> | undefined> {
    const db = await this.getDB();
    return db.get(this.storeName, id);
  }

  /** Obtiene todas las entidades (con límite opcional) */
  async findAll(limit?: number): Promise<Entity<T>[]> {
    const db = await this.getDB();
    if (limit) {
      const results: Entity<T>[] = [];
      for await (const cursor of db.iterate(this.storeName)) {
        results.push(cursor.value);
        if (results.length >= limit) break;
      }
      return results;
    }
    return db.getAll(this.storeName);
  }

  /** Obtiene entidades por índice */
  async findByIndex(indexName: string, value: IDBValidKey | IDBKeyRange): Promise<Entity<T>[]> {
    const db = await this.getDB();
    return db.getAllFromIndex(this.storeName, indexName, value);
  }

  /** Obtiene una entidad por índice (primera coincidencia) */
  async findOneByIndex(indexName: string, value: IDBValidKey | IDBKeyRange): Promise<Entity<T> | undefined> {
    const db = await this.getDB();
    return db.getFromIndex(this.storeName, indexName, value);
  }

  /** Cuenta entidades (opcionalmente por índice) */
  async count(indexName?: string, value?: IDBValidKey | IDBKeyRange): Promise<number> {
    const db = await this.getDB();
    if (indexName && value !== undefined) {
      return db.countFromIndex(this.storeName, indexName, value);
    }
    return db.count(this.storeName);
  }

  /** Crea una nueva entidad (genera ID si no tiene) */
  async create(entity: Omit<Entity<T>, keyof BaseEntity> & Partial<BaseEntity>): Promise<Entity<T>> {
    const db = await this.getDB();
    const now = nowISO();
    const newEntity = {
      ...entity,
      id: (entity as any).id || generateId(this.storeName.slice(0, 3)),
      createdAt: (entity as any).createdAt || now,
      updatedAt: now,
    } as Entity<T>;

    await db.put(this.storeName, newEntity);
    return newEntity;
  }

  /** Actualiza una entidad existente */
  async update(id: Key<T>, changes: Partial<Entity<T>>): Promise<Entity<T> | undefined> {
    const db = await this.getDB();
    const existing = await db.get(this.storeName, id);
    if (!existing) return undefined;

    const updated = {
      ...existing,
      ...changes,
      id: existing.id, // ID inmutable
      createdAt: existing.createdAt, // createdAt inmutable
      updatedAt: nowISO(),
    } as Entity<T>;

    await db.put(this.storeName, updated);
    return updated;
  }

  /** Soft delete: marca como eliminada */
  async softDelete(id: Key<T>): Promise<boolean> {
    const db = await this.getDB();
    const existing = await db.get(this.storeName, id);
    if (!existing) return false;

    const deleted = {
      ...existing,
      deletedAt: nowISO(),
      updatedAt: nowISO(),
    } as Entity<T>;

    await db.put(this.storeName, deleted);
    return true;
  }

  /** Hard delete: elimina permanentemente */
  async hardDelete(id: Key<T>): Promise<boolean> {
    const db = await this.getDB();
    const existing = await db.get(this.storeName, id);
    if (!existing) return false;

    await db.delete(this.storeName, id);
    return true;
  }

  /** Restaura un soft delete */
  async restore(id: Key<T>): Promise<Entity<T> | undefined> {
    const db = await this.getDB();
    const existing = await db.get(this.storeName, id);
    if (!existing || !(existing as any).deletedAt) return undefined;

    const restored = {
      ...existing,
      deletedAt: undefined,
      updatedAt: nowISO(),
    } as Entity<T>;

    await db.put(this.storeName, restored);
    return restored;
  }

  /** Busca entidades no eliminadas (sin deletedAt) */
  async findActive(limit?: number): Promise<Entity<T>[]> {
    const all = await this.findAll(limit);
    return all.filter(e => !(e as any).deletedAt);
  }

  /** Operación en lote: crea múltiples entidades */
  async createMany(entities: (Omit<Entity<T>, keyof BaseEntity> & Partial<BaseEntity>)[]): Promise<Entity<T>[]> {
    return writeTransaction([this.storeName], async (tx) => {
      const db = tx as unknown as Awaited<ReturnType<typeof getDB>>;
      const now = nowISO();
      const results: Entity<T>[] = [];

      for (const entity of entities) {
        const newEntity = {
          ...entity,
          id: (entity as any).id || generateId(this.storeName.slice(0, 3)),
          createdAt: (entity as any).createdAt || now,
          updatedAt: now,
        } as Entity<T>;
        await db.put(this.storeName, newEntity);
        results.push(newEntity);
      }
      return results;
    });
  }

  /** Operación en lote: actualiza múltiples entidades */
  async updateMany(updates: { id: Key<T>; changes: Partial<Entity<T>> }[]): Promise<Entity<T>[]> {
    return writeTransaction([this.storeName], async (tx) => {
      const db = tx as unknown as Awaited<ReturnType<typeof getDB>>;
      const now = nowISO();
      const results: Entity<T>[] = [];

      for (const { id, changes } of updates) {
        const existing = await db.get(this.storeName, id);
        if (!existing) continue;

        const updated = {
          ...existing,
          ...changes,
          id: existing.id,
          createdAt: existing.createdAt,
          updatedAt: now,
        } as Entity<T>;
        await db.put(this.storeName, updated);
        results.push(updated);
      }
      return results;
    });
  }

  /** Operación en lote: soft delete múltiple */
  async softDeleteMany(ids: Key<T>[]): Promise<number> {
    return writeTransaction([this.storeName], async (tx) => {
      const db = tx as unknown as Awaited<ReturnType<typeof getDB>>;
      const now = nowISO();
      let count = 0;

      for (const id of ids) {
        const existing = await db.get(this.storeName, id);
        if (!existing || (existing as any).deletedAt) continue;

        const deleted = {
          ...existing,
          deletedAt: now,
          updatedAt: now,
        } as Entity<T>;
        await db.put(this.storeName, deleted);
        count++;
      }
      return count;
    });
  }

  /** Cursor para iterar grandes cantidades sin cargar todo en memoria */
  async *iterate(cursorOptions?: { index?: string; range?: IDBKeyRange; direction?: IDBCursorDirection }) {
    const db = await this.getDB();
    const store = db.transaction(this.storeName, 'readonly').objectStore(this.storeName);
    const source = cursorOptions?.index ? store.index(cursorOptions.index) : store;
    const range = cursorOptions?.range;
    const direction = cursorOptions?.direction || 'next';

    for await (const cursor of source.iterate(range, direction)) {
      yield cursor.value;
    }
  }
}

/**
 * Mixin para repositorios con empresaId (multi-tenancy)
 */
export interface WithEmpresaId {
  empresaId: string;
}

export class EmpresaScopedRepository<T extends StoreName> extends BaseRepository<T> {
  /** Filtra por empresaId automáticamente */
  async findByEmpresa(empresaId: string, limit?: number): Promise<Entity<T>[]> {
    return this.findByIndex('by-empresa', empresaId).then(results =>
      limit ? results.slice(0, limit) : results
    );
  }

  async countByEmpresa(empresaId: string): Promise<number> {
    return this.count('by-empresa', empresaId);
  }

  /** Crea entidad asegurando empresaId */
  async createForEmpresa(empresaId: string, entity: Omit<Entity<T>, keyof BaseEntity | 'empresaId'> & Partial<BaseEntity>): Promise<Entity<T>> {
    return this.create({ ...entity, empresaId } as any);
  }
}