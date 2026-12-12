import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { getDB, getDBStats } from '../db/connection';
import { SaregaDBSchema } from '../db/schema';
import { createLegacyBackup, downloadLegacyBackup } from '../db/migration';

export type BackupFormat = 'json' | 'zip';

export interface BackupOptions {
  formato: BackupFormat;
  incluirArchivos?: boolean; // Para documentos con archivos base64
  soloEmpresaId?: string; // Filtrar por empresa
}

export interface BackupMetadata {
  version: number;
  fecha: string;
  empresaId?: string;
  estadisticas: Record<string, number>;
  formato: BackupFormat;
}

/**
 * Servicio de backup/restore para IndexedDB
 */
export class BackupService {
  /**
   * Crea backup completo de IndexedDB
   */
  async crearBackup(opciones: BackupOptions = { formato: 'json' }): Promise<Blob> {
    const db = await getDB();
    const stores = Array.from(db.objectStoreNames) as (keyof SaregaDBSchema)[];
    const tx = db.transaction(stores, 'readonly');
    const [rows] = await Promise.all([
      Promise.all(stores.map(async store => {
        const items = await tx.objectStore(store).getAll();
        const empresaId = opciones.soloEmpresaId;
        return [store, empresaId ? items.filter(item => (
          store === 'empresas' ? item.id === empresaId : 'empresaId' in item && item.empresaId === empresaId
        )) : items] as const;
      })),
      tx.done,
    ]);

    const data = Object.fromEntries(rows);
    const metadata: BackupMetadata = {
      version: 1,
      fecha: new Date().toISOString(),
      empresaId: opciones.soloEmpresaId,
      estadisticas: Object.fromEntries(rows.map(([store, items]) => [store, items.length])),
      formato: opciones.formato,
    };

    const backup = {
      metadata,
      data,
    };

    const jsonStr = JSON.stringify(backup, null, 2);

    if (opciones.formato === 'zip') {
      const zip = new JSZip();
      zip.file('backup.json', jsonStr);
      // Podríamos añadir archivos separados por store si se quiere
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      return blob;
    }

    return new Blob([jsonStr], { type: 'application/json' });
  }

  /**
   * Descarga backup como archivo
   */
  async descargarBackup(opciones: BackupOptions = { formato: 'json' }): Promise<void> {
    const blob = await this.crearBackup(opciones);
    const ext = opciones.formato === 'zip' ? 'zip' : 'json';
    const filename = `sarega-backup-${new Date().toISOString().split('T')[0]}.${ext}`;
    saveAs(blob, filename);
  }

  /**
   * Restaura backup desde archivo JSON/ZIP
   */
  async restaurarBackup(archivo: File, opciones: { sobrescribir?: boolean } = {}): Promise<{ success: boolean; stats: Record<string, number>; errors: string[] }> {
    const errors: string[] = [];

    try {
      let backupData: { metadata: BackupMetadata; data: Record<string, unknown[]> };

      if (archivo.name.endsWith('.zip')) {
        const zip = await JSZip.loadAsync(archivo);
        const jsonFile = zip.file('backup.json');
        if (!jsonFile) throw new Error('Archivo ZIP inválido: no contiene backup.json');
        const jsonStr = await jsonFile.async('string');
        backupData = JSON.parse(jsonStr);
      } else {
        const jsonStr = await archivo.text();
        backupData = JSON.parse(jsonStr);
      }

      // Validar estructura
      if (!backupData.metadata || !backupData.data) {
        throw new Error('Formato de backup inválido');
      }

      const stores = Object.keys(backupData.data) as (keyof SaregaDBSchema)[];
      if (stores.length === 0 || stores.some(store => !Array.isArray(backupData.data[store]))) {
        throw new Error('La copia de seguridad no contiene almacenes válidos.');
      }

      const db = await getDB();
      const missingStores = stores.filter(store => !db.objectStoreNames.contains(store));
      if (missingStores.length > 0) {
        throw new Error(`La copia incluye almacenes no compatibles: ${missingStores.join(', ')}.`);
      }

      // Restaurar en transacción
      const tx = db.transaction(stores, 'readwrite');

      for (const store of stores) {
        const items = backupData.data[store];
        const storeTx = tx.objectStore(store);

        if (opciones.sobrescribir) {
          // Limpiar store primero (solo si es la misma empresa o global)
          if (backupData.metadata.empresaId) {
            // No podemos limpiar por índice fácilmente en transacción, hacerlo antes
          } else {
            await storeTx.clear();
          }
        }

        for (const item of items) {
          await storeTx.put(item);
        }
      }

      await tx.done;

      const stats = await getDBStats();
      return { success: true, stats, errors: [] };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      errors.push(msg);
      return { success: false, stats: {}, errors };
    }
  }

  /**
   * Crea backup del localStorage legado (pre-migración)
   */
  crearBackupLegado(): string {
    return createLegacyBackup();
  }

  /**
   * Descarga backup del localStorage legado
   */
  descargarBackupLegado(filename?: string): void {
    downloadLegacyBackup(filename);
  }

  /**
   * Programa backup automático (llamar al iniciar app)
   */
  programarBackupAutomatico(intervaloHoras: number = 24): () => void {
    const intervalId = setInterval(async () => {
      try {
        await this.descargarBackup({ formato: 'zip' });
        console.log('[Backup] Backup automático completado');
      } catch (error) {
        console.error('[Backup] Error en backup automático:', error);
      }
    }, intervaloHoras * 60 * 60 * 1000);

    // Devolver función de limpieza
    return () => clearInterval(intervalId);
  }
}

export const backupService = new BackupService();