import { openDB, IDBPDatabase } from 'idb';
import { SaregaDBSchema, SaregaDB, DB_NAME, DB_VERSION } from './schema';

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
    dbInstance = await openDB<SaregaDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, newVersion, transaction) {
        console.log(`[DB] Upgrading from v${oldVersion} to v${newVersion}`);
        runMigrations(db, oldVersion, newVersion, transaction);
      },
      blocked(currentVersion, blockedVersion) {
        console.warn(`[DB] Blocked: current v${currentVersion}, blocked v${blockedVersion}`);
        // Podríamos mostrar un toast al usuario para que cierre otras pestañas
      },
      blocking(currentVersion, blockedVersion) {
        console.warn(`[DB] Blocking: current v${currentVersion}, blocking v${blockedVersion}`);
        // Cerrar conexión si es necesario
        if (dbInstance) {
          dbInstance.close();
          dbInstance = null;
        }
      },
      terminated() {
        console.warn('[DB] Connection terminated unexpectedly');
        dbInstance = null;
        initPromise = null;
      },
    });
    console.log('[DB] Database opened successfully');
    return dbInstance;
  })();

  return initPromise;
}

/**
 * Ejecuta migraciones según la versión.
 * Cada versión debe ser idempotente.
 */
function runMigrations(
  db: IDBPDatabase<SaregaDBSchema>,
  oldVersion: number,
  newVersion: number,
  transaction: IDBTransaction
): void {
  // v0 -> v1: Esquema inicial
  if (oldVersion < 1) {
    console.log('[DB] Running migration to v1: Initial schema');
    // Los object stores e índices se crean automáticamente por idb basado en el esquema
    // Pero podemos añadir datos iniciales aquí si hace falta
    seedInitialData(db, transaction);
  }

  // Futuras migraciones irían aquí:
  // if (oldVersion < 2) { ... }
  // if (oldVersion < 3) { ... }
}

/**
 * Datos semilla para nueva instalación
 */
function seedInitialData(db: IDBPDatabase<SaregaDBSchema>, _tx: IDBTransaction): void {
  // No hacemos seed automático; la migración desde localStorage poblará los datos
  // Pero podríamos crear una empresa/establecimiento demo si no existe nada
}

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