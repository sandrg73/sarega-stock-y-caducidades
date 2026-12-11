import { EmpresaScopedRepository } from './base';
import { AlertaConfig, SaregaDBSchema } from '../db/schema';

export class AlertasConfigRepository extends EmpresaScopedRepository<'alertasConfig'> {
  constructor() {
    super('alertasConfig');
  }

  /** Busca configuraciones de alerta de una empresa */
  async findByEmpresa(empresaId: string): Promise<AlertaConfig[]> {
    return this.findByIndex('by-empresa', empresaId);
  }

  /** Busca configuraciones habilitadas de una empresa */
  async findHabilitadasByEmpresa(empresaId: string): Promise<AlertaConfig[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(a => a.habilitada && !a.deletedAt);
  }

  /** Busca por tipo de alerta */
  async findByTipo(empresaId: string, tipo: AlertaConfig['tipo']): Promise<AlertaConfig[]> {
    const all = await this.findByEmpresa(empresaId);
    return all.filter(a => a.tipo === tipo && !a.deletedAt);
  }

  /** Obtiene o crea configuración por defecto para un tipo */
  async getOrCreateDefault(empresaId: string, tipo: AlertaConfig['tipo']): Promise<AlertaConfig> {
    const existing = await this.findByTipo(empresaId, tipo);
    if (existing.length > 0) return existing[0];

    const defaults: Partial<Record<AlertaConfig['tipo'], Partial<AlertaConfig>>> = {
      stock_bajo: { habilitada: true, umbral: 0, frecuencia: 'diaria' },
      caducidad_proxima: { habilitada: true, umbral: 7, frecuencia: 'diaria' },
      caducado: { habilitada: true, frecuencia: 'inmediata' },
      merma_alta: { habilitada: true, umbral: 10, frecuencia: 'semanal' }, // %
      sin_movimiento: { habilitada: false, umbral: 30, frecuencia: 'semanal' }, // días
    };

    return this.createForEmpresa(empresaId, {
      tipo,
      habilitada: defaults[tipo]?.habilitada ?? true,
      umbral: defaults[tipo]?.umbral,
      frecuencia: defaults[tipo]?.frecuencia ?? 'diaria',
      destinatarios: [],
    } as any);
  }

  /** Actualiza configuración de un tipo */
  async updateTipo(
    empresaId: string,
    tipo: AlertaConfig['tipo'],
    changes: Partial<Pick<AlertaConfig, 'habilitada' | 'umbral' | 'destinatarios' | 'frecuencia'>>
  ): Promise<AlertaConfig | undefined> {
    const existing = await this.findByTipo(empresaId, tipo);
    if (existing.length === 0) return undefined;
    return this.update(existing[0].id, { ...changes, updatedAt: new Date().toISOString() });
  }

  /** Registra ejecución de alerta */
  async registrarEjecucion(id: string): Promise<AlertaConfig | undefined> {
    return this.update(id, { ultimaEjecucion: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }
}

export const alertasConfigRepository = new AlertasConfigRepository();