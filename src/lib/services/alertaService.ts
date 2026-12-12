import { lotesRepository, materiasPrimasRepository, proveedoresRepository } from '@/db/repositories';
import type { Establecimiento, Lote } from '@/db/schema';
import { conUbicacionVisible } from '@/lib/ubicacionLote';
import { ambitoInventario } from './empresaHelper';
import { evaluarCaducidad, guardarConfigSemaforo, obtenerConfigSemaforo } from '@/lib/semaforoCaducidades';
import type { ConfigSemaforo, EvaluacionCaducidad, NivelSemaforo } from '@/lib/semaforoCaducidades';

export type TabAlerta = 'all' | 'rojo' | 'naranja' | 'amarillo' | 'verde' | 'gris' | 'caducados';
type TabType = TabAlerta;

export interface AlertaDeLote extends Lote {
  diasRestantes: number;
  diasTrasApertura?: number;
  nivelAlerta: NivelSemaforo;
  evaluacion: EvaluacionCaducidad;
  materiaPrimaNombre: string;
  proveedorNombre: string;
  cantidad: number;
  ubicacionVisible: string;
  notas?: string;
}

type AlertaLote = AlertaDeLote;

export class AlertaService {
  private async enrichLote(lote: Lote, config: ConfigSemaforo, sede?: Establecimiento): Promise<AlertaLote> {
    const [materia, proveedor] = await Promise.all([
      materiasPrimasRepository.findById(lote.materiaPrimaId),
      lote.proveedorId ? proveedoresRepository.findById(lote.proveedorId) : undefined,
    ]);

    const evaluacion = evaluarCaducidad(lote, config);

    return {
      ...conUbicacionVisible(lote, sede),
      cantidad: lote.cantidadActual,
      notas: lote.observaciones,
      diasRestantes: evaluacion.diasRestantes,
      diasTrasApertura: evaluacion.diasTrasApertura,
      nivelAlerta: evaluacion.nivel,
      evaluacion,
      materiaPrimaNombre: materia?.empresaId === lote.empresaId && !materia.deletedAt ? materia.nombre : 'Desconocida',
      proveedorNombre: proveedor?.empresaId === lote.empresaId && !proveedor.deletedAt ? proveedor.nombre : 'Desconocido',
    };
  }

  async getConfigSemaforo(): Promise<ConfigSemaforo> {
    const { empresa } = await ambitoInventario();
    if (!empresa) return { diasRojo: 2, diasNaranja: 5, diasAmarillo: 7 };
    return obtenerConfigSemaforo(empresa.id);
  }

  async guardarConfigSemaforo(config: ConfigSemaforo): Promise<ConfigSemaforo> {
    const { empresa } = await ambitoInventario();
    if (!empresa) throw new Error('Crea o selecciona una empresa para guardar la configuración.');
    return guardarConfigSemaforo(empresa.id, config);
  }

  async getAllAlertas(): Promise<AlertaLote[]> {
    const { empresa, incluye, establecimientos } = await ambitoInventario();
    if (!empresa) return [];
    const [lotes, config] = await Promise.all([
      lotesRepository.findByEmpresa(empresa.id),
      obtenerConfigSemaforo(empresa.id),
    ]);
    const activeLotes = lotes.filter(l => !l.deletedAt && incluye(l));
    const sedes = new Map(establecimientos.map(s => [s.id, s]));
    const enriched = await Promise.all(activeLotes.map(l => this.enrichLote(l, config, sedes.get(l.establecimientoId))));
    return enriched.sort((a, b) => a.diasRestantes - b.diasRestantes);
  }

  async getAlertasByTab(tab: TabType): Promise<AlertaLote[]> {
    const all = await this.getAllAlertas();

    switch (tab) {
      case 'rojo':
        return all.filter(a => a.nivelAlerta === 'rojo' && !a.evaluacion.caducidadSuperada && !a.evaluacion.limiteAperturaSuperado && !a.evaluacion.consumoPreferentePendienteEvaluacion);
      case 'naranja':
        return all.filter(a => a.nivelAlerta === 'naranja');
      case 'amarillo':
        return all.filter(a => a.nivelAlerta === 'amarillo');
      case 'verde':
        return all.filter(a => a.nivelAlerta === 'verde');
      case 'gris':
        return all.filter(a => a.nivelAlerta === 'gris');
      case 'caducados':
        return all.filter(a => a.evaluacion.caducidadSuperada || a.evaluacion.limiteAperturaSuperado || a.evaluacion.consumoPreferentePendienteEvaluacion);
      default:
        return all;
    }
  }

  async getTabCounts(): Promise<Record<TabType, number>> {
    const all = await this.getAllAlertas();
    return {
      all: all.length,
      rojo: all.filter(a => a.nivelAlerta === 'rojo' && !a.evaluacion.caducidadSuperada && !a.evaluacion.limiteAperturaSuperado && !a.evaluacion.consumoPreferentePendienteEvaluacion).length,
      naranja: all.filter(a => a.nivelAlerta === 'naranja').length,
      amarillo: all.filter(a => a.nivelAlerta === 'amarillo').length,
      verde: all.filter(a => a.nivelAlerta === 'verde').length,
      gris: all.filter(a => a.nivelAlerta === 'gris').length,
      caducados: all.filter(a => a.evaluacion.caducidadSuperada || a.evaluacion.limiteAperturaSuperado || a.evaluacion.consumoPreferentePendienteEvaluacion).length,
    };
  }

  async refresh(): Promise<AlertaLote[]> {
    return this.getAllAlertas();
  }
}

export const alertaService = new AlertaService();
