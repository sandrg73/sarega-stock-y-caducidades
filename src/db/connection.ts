import { openDB, unwrap } from 'idb';
import type { StoreNames } from 'idb';
import { DB_NAME, DB_VERSION } from './schema';
import type { SaregaDBSchema, SaregaDB } from './schema';

let dbInstance: SaregaDB | null = null;
let initPromise: Promise<SaregaDB> | null = null;

/**
 * Inicializa y abre la base de datos IndexedDB.
 * Singleton pattern para evitar múltiples conexiones.
 */
export async function getDB(): Promise<SaregaDB> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    let db = await openConnection();
    // La versión por sí sola no garantiza que el esquema físico esté completo.
    if (db.version < DB_VERSION || !hasCompleteSchema(db)) {
      const repairVersion = Math.max(DB_VERSION, db.version + 1);
      db.close();
      db = await openConnection(repairVersion);
    }

    if (!hasCompleteSchema(db)) {
      db.close();
      throw new Error('No se pudo completar la estructura de IndexedDB.');
    }

    dbInstance = db;
    return db;
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

async function openConnection(version?: number): Promise<SaregaDB> {
  const db = await openDB<SaregaDBSchema>(DB_NAME, version, {
    upgrade(db, _oldVersion, _newVersion, transaction) {
      const nativeDb = unwrap(db);
      const nativeTx = unwrap(transaction);
      for (const [name, indexes] of Object.entries(STORE_INDEXES)) {
        const store = nativeDb.objectStoreNames.contains(name)
          ? nativeTx.objectStore(name)
          : nativeDb.createObjectStore(name, { keyPath: 'id' });

        for (const [index, keyPath] of Object.entries(indexes)) {
          if (!store.indexNames.contains(index)) {
            store.createIndex(index, keyPath);
          }
        }
      }
    },
    blocked(currentVersion, requestedVersion) {
      console.warn(`[DB] Otra pestaña bloquea la actualización de v${currentVersion} a v${requestedVersion}.`);
    },
    blocking(_currentVersion, _requestedVersion, event) {
      (event.target as IDBDatabase).close();
      if (dbInstance === db) dbInstance = null;
    },
    terminated() {
      if (dbInstance === db) dbInstance = null;
    },
  });
  return db;
}

function hasCompleteSchema(db: SaregaDB): boolean {
  const nativeDb = unwrap(db);
  const stores = Object.keys(STORE_INDEXES);
  if (stores.some(store => !nativeDb.objectStoreNames.contains(store))) return false;

  const tx = nativeDb.transaction(stores, 'readonly');
  return stores.every(name => {
    const indexes = tx.objectStore(name).indexNames;
    return Object.keys(STORE_INDEXES[name as StoreNames<SaregaDBSchema>]).every(index => indexes.contains(index));
  });
}

const STORE_INDEXES = {
  empresas: { 'by-cif': 'cif' },
  establecimientos: { 'by-empresa': 'empresaId' },
  proveedores: { 'by-empresa': 'empresaId', 'by-cif': 'cif' },
  materiasPrimas: {
    'by-empresa': 'empresaId',
    'by-categoria': 'categoria',
    'by-proveedor': 'proveedorPreferidoId',
  },
  lotes: {
    'by-empresa': 'empresaId',
    'by-establecimiento': 'establecimientoId',
    'by-materiaPrima': 'materiaPrimaId',
    'by-proveedor': 'proveedorId',
    'by-estado': 'estado',
    'by-caducidad': 'fechaCaducidad',
    'by-fechaEntrada': 'fechaEntrada',
    'by-mp-estado-caducidad': ['materiaPrimaId', 'estado', 'fechaCaducidad'],
    'by-codigoInterno': 'codigoInterno',
  },
  movimientos: {
    'by-empresa': 'empresaId',
    'by-establecimiento': 'establecimientoId',
    'by-lote': 'loteId',
    'by-materiaPrima': 'materiaPrimaId',
    'by-tipo': 'tipo',
    'by-fecha': 'createdAt',
    'by-usuario': 'usuarioId',
    'by-lote-fecha': ['loteId', 'createdAt'],
  },
  documentos: {
    'by-empresa': 'empresaId',
    'by-establecimiento': 'establecimientoId',
    'by-tipo': 'tipo',
    'by-proveedor': 'proveedorId',
    'by-fecha': 'fecha',
    'by-numero': 'numero',
  },
  auditLog: {
    'by-empresa': 'empresaId',
    'by-entidad': 'entidad',
    'by-entidadId': 'entidadId',
    'by-fecha': 'createdAt',
    'by-usuario': 'usuarioId',
  },
  configuracion: {
    'by-empresa': 'empresaId',
    'by-clave': 'clave',
    'by-empresa-clave': ['empresaId', 'clave'],
  },
  alertasConfig: { 'by-empresa': 'empresaId', 'by-tipo': 'tipo' },
  entradas: {
    'by-empresa': 'empresaId',
    'by-establecimiento': 'establecimientoId',
    'by-materiaPrima': 'materiaPrimaId',
    'by-proveedor': 'proveedorId',
    'by-resultado': 'resultadoControl',
    'by-fechaEntrada': 'fechaEntrada',
  },
  productosTerminados: {
    'by-empresa': 'empresaId',
    'by-establecimiento': 'establecimientoId',
    'by-elaboracion': 'elaboracionId',
    'by-estado': 'estado',
    'by-codigoInterno': 'codigoInterno',
  },
  elaboraciones: {
    'by-empresa': 'empresaId',
    'by-establecimiento': 'establecimientoId',
    'by-productoTerminado': 'productoTerminadoId',
    'by-fecha': 'fecha',
  },
  documentosArchivo: {
    'by-empresa': 'empresaId',
    'by-establecimiento': 'establecimientoId',
    'by-categoria': 'categoria',
    'by-proveedor': 'proveedorIds',
    'by-materiaPrima': 'materiaPrimaIds',
    'by-lote': 'loteIds',
    'by-fecha': 'createdAt',
  },
} satisfies {
  [Store in StoreNames<SaregaDBSchema>]: Record<keyof SaregaDBSchema[Store]['indexes'], string | string[]>;
};

/**
 * Cierra la conexión a la base de datos
 */
export function closeDB(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    initPromise = null;
  }
}

/**
 * Elimina completamente la base de datos (útil para testing o reset)
 */
export async function deleteDB(): Promise<void> {
  closeDB();
  await import('idb').then(({ deleteDB: idbDeleteDB }) => idbDeleteDB(DB_NAME));
  console.log('[DB] Database deleted');
}

/**
 * Verifica si la base de datos existe y tiene datos
 */
export async function dbExistsAndHasData(): Promise<boolean> {
  try {
    const db = await getDB();
    const count = await db.count('empresas');
    return count > 0;
  } catch {
    return false;
  }
}

/**
 * Obtiene estadísticas de la base de datos
 */
export async function getDBStats(): Promise<Record<string, number>> {
  const db = await getDB();
  const stores: (keyof SaregaDBSchema)[] = [
    'empresas',
    'establecimientos',
    'proveedores',
    'materiasPrimas',
    'lotes',
    'movimientos',
    'documentos',
    'auditLog',
    'configuracion',
    'alertasConfig',
    'entradas',
    'productosTerminados',
    'elaboraciones',
    'documentosArchivo',
  ];

  const stats: Record<string, number> = {};
  for (const store of stores) {
    stats[store] = await db.count(store);
  }
  return stats;
}

/**
 * Transacción de solo lectura para consultas múltiples
 */
export async function readTransaction<T>(
  stores: (keyof SaregaDBSchema)[],
  callback: (tx: IDBTransaction) => Promise<T>
): Promise<T> {
  const db = await getDB();
  return db.transaction(stores, 'readonly').objectStore(stores[0]).transaction.done.then(() => callback(db.transaction(stores, 'readonly')));
}

/**
 * Transacción de lectura/escritura para operaciones múltiples
 */
export async function writeTransaction<T>(
  stores: (keyof SaregaDBSchema)[],
  callback: (tx: IDBTransaction) => Promise<T>
): Promise<T> {
  const db = await getDB();
  const tx = db.transaction(stores, 'readwrite');
  try {
    const result = await callback(tx);
    await tx.done;
    return result;
  } catch (error) {
    tx.abort();
    throw error;
  }
}