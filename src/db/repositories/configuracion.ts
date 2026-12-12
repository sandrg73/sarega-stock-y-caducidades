import { EmpresaScopedRepository } from './base';
import { CONFIG_KEYS } from '../schema';
import type { Configuracion } from '../schema';

export class ConfiguracionRepository extends EmpresaScopedRepository<'configuracion'> {
  constructor() {
    super('configuracion');
  }

  /** Obtiene un valor de configuración por clave */
  async get(empresaId: string, clave: string): Promise<string | undefined> {
    const cfg = await this.findOneByIndex('by-empresa-clave', [empresaId, clave]);
    return cfg?.valor;
  }

  /** Obtiene valor parseado como JSON */
  async getJSON<T>(empresaId: string, clave: string): Promise<T | undefined> {
    const valor = await this.get(empresaId, clave);
    if (!valor) return undefined;
    try {
      return JSON.parse(valor) as T;
    } catch {
      return undefined;
    }
  }

  /** Establece un valor de configuración */
  async set(empresaId: string, clave: string, valor: unknown, descripcion?: string): Promise<Configuracion> {
    const existing = await this.findOneByIndex('by-empresa-clave', [empresaId, clave]);
    const valorStr = typeof valor === 'string' ? valor : JSON.stringify(valor);

    if (existing) {
      const updated = await this.update(existing.id, { valor: valorStr, descripcion, updatedAt: new Date().toISOString() });
      return updated!;
    }

    return this.createForEmpresa(empresaId, {
      clave,
      valor: valorStr,
      descripcion,
    } as any);
  }

  /** Obtiene todas las configuraciones de una empresa */
  async getAll(empresaId: string): Promise<Configuracion[]> {
    return this.findByEmpresa(empresaId);
  }

  /** Elimina una configuración */
  async delete(empresaId: string, clave: string): Promise<boolean> {
    const existing = await this.findOneByIndex('by-empresa-clave', [empresaId, clave]);
    if (!existing) return false;
    return this.hardDelete(existing.id);
  }

  /** Helpers para claves conocidas */
  async getEmpresaDefault(): Promise<string | undefined> {
    // Esta se guarda sin empresaId específica (global)
    const db = await this.getDB();
    const all = await db.getAllFromIndex('configuracion', 'by-clave', CONFIG_KEYS.EMPRESA_DEFAULT);
    return all[0]?.valor;
  }

  async setEmpresaDefault(empresaId: string): Promise<void> {
    await this.set(empresaId, CONFIG_KEYS.EMPRESA_DEFAULT, empresaId);
  }

  async getEstablecimientoDefault(): Promise<string | undefined> {
    const db = await this.getDB();
    const all = await db.getAllFromIndex('configuracion', 'by-clave', CONFIG_KEYS.ESTABLECIMIENTO_DEFAULT);
    return all[0]?.valor;
  }

  async setEstablecimientoDefault(empresaId: string, establecimientoId: string): Promise<void> {
    await this.set(empresaId, CONFIG_KEYS.ESTABLECIMIENTO_DEFAULT, establecimientoId);
  }

  async getDiasAlertaGlobal(): Promise<number> {
    const val = await this.getJSON<number>('', CONFIG_KEYS.DIAS_ALERTA_GLOBAL);
    return val ?? 7;
  }

  async setDiasAlertaGlobal(dias: number): Promise<void> {
    // Guardar global (empresaId vacío string)
    const db = await this.getDB();
    const existing = await db.getAllFromIndex('configuracion', 'by-clave', CONFIG_KEYS.DIAS_ALERTA_GLOBAL);
    if (existing[0]) {
      await this.update(existing[0].id, { valor: String(dias), updatedAt: new Date().toISOString() });
    } else {
      await db.put('configuracion', {
        id: `cfg_${CONFIG_KEYS.DIAS_ALERTA_GLOBAL}`,
        empresaId: '',
        clave: CONFIG_KEYS.DIAS_ALERTA_GLOBAL,
        valor: String(dias),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }
}

export const configuracionRepository = new ConfiguracionRepository();