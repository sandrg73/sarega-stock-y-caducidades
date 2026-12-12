import { getDB } from '@/db/connection';
import { entradasRepository, lotesRepository, proveedoresRepository, materiasPrimasRepository, establecimientosRepository } from '@/db/repositories';
import type { Documento, Entrada, EstadoEntrada, Lote } from '@/db/schema';
import { stockService, type EntradaRequest } from '@/services/stockService';
import { ambitoInventario } from './empresaHelper';
import { nowISO } from '@/db/schema';

type DatosEntrada = Omit<Entrada, 'id' | 'empresaId' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'loteId'>;

function siguienteLoteInterno(entradas: Entrada[]) {
  return 1 + entradas.reduce((max, e) => Math.max(max, Number(e.loteInterno?.match(/^LI-(\d+)$/)?.[1] ?? 0)), 0);
}
const loteInterno = (n: number) => `LI-${String(n).padStart(4, '0')}`;

export class EntradaService {
  private async getEmpresaId() {
    const { empresa } = await ambitoInventario();
    if (!empresa) throw new Error('Crea o selecciona una empresa en Empresas y establecimientos.');
    return empresa;
  }

  async getAll() {
    const empresa = await this.getEmpresaId();
    const db = await getDB();
    const tx = db.transaction('entradas', 'readwrite');
    const consulta = (async () => {
      const registros = await tx.store.index('by-empresa').getAll(empresa.id);
      let numero = siguienteLoteInterno(registros);
      const visibles = registros.filter(e => !e.deletedAt);
      for (const entrada of visibles) {
        if (!entrada.loteInterno) {
          entrada.loteInterno = loteInterno(numero++);
          await tx.store.put(entrada);
        }
      }
      return visibles;
    })();
    const [visibles] = await Promise.all([consulta, tx.done]);
    return visibles.sort((a, b) => b.fechaEntrada.localeCompare(a.fechaEntrada));
  }

  async getById(id: string) {
    const empresa = await this.getEmpresaId();
    const entrada = await entradasRepository.findById(id);
    if (!entrada || entrada.deletedAt || entrada.empresaId !== empresa.id) return undefined;
    return entrada;
  }

  async create(data: DatosEntrada) {
    const empresa = await this.getEmpresaId();
    const { incluye } = await ambitoInventario();
    if (!incluye({ empresaId: empresa.id, establecimientoId: data.establecimientoId })) {
      throw new Error('Selecciona un establecimiento del ámbito actual.');
    }

    // Validaciones
    if (!data.numeroFacturaAlbaran.trim()) throw new Error('Indica el número de factura o albarán.');
    if (!data.numeroLoteFabricante.trim()) throw new Error('Indica el lote del fabricante.');
    if (!data.responsableRecepcion.trim()) throw new Error('Indica el responsable de recepción.');
    if (!data.cantidadRecibida || data.cantidadRecibida <= 0) throw new Error('La cantidad recibida debe ser mayor que cero.');
    if (!data.fechaCaducidad || !data.fechaEntrada) throw new Error('Indica las fechas de entrada y caducidad.');
    const entradaDia = new Date(data.fechaEntrada).getTime();
    const caducidadDia = new Date(data.fechaCaducidad).getTime();
    if (!Number.isFinite(entradaDia) || !Number.isFinite(caducidadDia) || caducidadDia < entradaDia) {
      throw new Error('Revisa las fechas de entrada y caducidad.');
    }
    if (data.precioUnitario !== undefined && (!Number.isFinite(data.precioUnitario) || data.precioUnitario < 0)) {
      throw new Error('El precio unitario no puede ser negativo.');
    }
    if (data.temperaturaRecepcion !== undefined && !Number.isFinite(data.temperaturaRecepcion)) {
      throw new Error('La temperatura de recepción no es válida.');
    }

    // Verificar que la materia prima exista y pertenezca a la empresa
    const materia = await materiasPrimasRepository.findById(data.materiaPrimaId);
    if (!materia || materia.deletedAt || materia.empresaId !== empresa.id || !materia.activa) {
      throw new Error('La materia prima seleccionada no es válida para esta empresa.');
    }
    if (materia.unidad !== data.unidad) {
      throw new Error('La unidad de medida no coincide con la de la materia prima.');
    }

    // Verificar proveedor
    const proveedor = await proveedoresRepository.findById(data.proveedorId);
    if (!proveedor || proveedor.deletedAt || proveedor.empresaId !== empresa.id || !proveedor.activo) {
      throw new Error('El proveedor seleccionado no es válido para esta empresa.');
    }

    // Verificar establecimiento
    const establecimiento = await establecimientosRepository.findById(data.establecimientoId);
    if (!establecimiento || establecimiento.deletedAt || establecimiento.empresaId !== empresa.id || !establecimiento.activo) {
      throw new Error('El establecimiento seleccionado no es válido.');
    }

    const db = await getDB();
    const tx = db.transaction(['entradas', 'auditLog'] as const, 'readwrite');
    const ahora = nowISO();
    const entradasStore = tx.objectStore('entradas');
    const auditStore = tx.objectStore('auditLog');

    const entradasExistentes = await entradasStore.index('by-empresa').getAll(empresa.id);
    const li = loteInterno(siguienteLoteInterno(entradasExistentes));

    const entrada: Entrada = {
      ...data,
      id: crypto.randomUUID(),
      empresaId: empresa.id,
      loteInterno: li,
      resultadoControl: 'pendiente',
      adjuntos: data.adjuntos ?? [],
      createdAt: ahora,
      updatedAt: ahora,
    };

    const auditoria = {
      id: crypto.randomUUID(),
      empresaId: empresa.id,
      establecimientoId: data.establecimientoId,
      entidad: 'entrada',
      entidadId: entrada.id,
      accion: 'create' as const,
      cambios: {},
      usuarioId: data.responsableRecepcion,
      createdAt: ahora,
      updatedAt: ahora,
    };

    const tarea = (async () => {
      await Promise.all([entradasStore.add(entrada), auditStore.add(auditoria)]);
      return entrada;
    })();

    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  async aceptar(id: string, responsable: string) {
    const empresa = await this.getEmpresaId();
    const entrada = await this.getById(id);
    if (!entrada) throw new Error('No se encontró la entrada de mercancías.');
    if (entrada.resultadoControl !== 'pendiente') {
      throw new Error('Solo se pueden aceptar entradas pendientes.');
    }
    if (!responsable.trim()) throw new Error('Indica el responsable de la aceptación.');

    const ahora = nowISO();

    // 0. Crear (o reutilizar) el documento factura/albarán de la recepción para
    //    que la cadena Proveedor → Documento → Recepción → Lote quede enlazada.
    const dbPrevia = await getDB();
    const existentes = await dbPrevia.getAllFromIndex('documentos', 'by-empresa', empresa.id);
    let documento = existentes.find(d => !d.deletedAt && d.numero === entrada.numeroFacturaAlbaran && d.proveedorId === entrada.proveedorId && d.establecimientoId === entrada.establecimientoId);
    if (!documento) {
      documento = {
        id: crypto.randomUUID(), empresaId: empresa.id, establecimientoId: entrada.establecimientoId,
        tipo: /factura/i.test(entrada.numeroFacturaAlbaran) ? 'factura' : 'albaran',
        numero: entrada.numeroFacturaAlbaran, fecha: entrada.fechaEntrada.slice(0, 10), proveedorId: entrada.proveedorId,
        descripcion: `Documento de recepción ${entrada.loteInterno} · Lote fabricante ${entrada.numeroLoteFabricante}`,
        relacionadoCon: [{ tipo: 'lote', id: '' }], createdAt: ahora, updatedAt: ahora,
      } as Documento;
      await dbPrevia.put('documentos', documento);
    }

    // 1. Crear el lote a través del servicio de stock (abre su propia transacción)
    const solicitud: EntradaRequest = {
      empresaId: empresa.id,
      establecimientoId: entrada.establecimientoId,
      materiaPrimaId: entrada.materiaPrimaId,
      proveedorId: entrada.proveedorId,
      numeroLote: entrada.loteInterno,
      fechaEntrada: entrada.fechaEntrada,
      fechaCaducidad: entrada.fechaCaducidad,
      tipoFecha: entrada.tipoFecha,
      cantidad: entrada.cantidadRecibida,
      unidad: entrada.unidad,
      temperatura: entrada.temperaturaRecepcion,
      observaciones: [
        `Estado del envase: ${entrada.estadoEnvase}`,
        `Condiciones del transporte: ${entrada.condicionesTransporte}`,
        entrada.incidencias ? `Incidencias: ${entrada.incidencias}` : null,
        entrada.medidasCorrectoras ? `Medidas correctoras: ${entrada.medidasCorrectoras}` : null,
      ].filter(Boolean).join(' · '),
      costeUnitario: entrada.precioUnitario,
      documentoEntradaId: documento.id,
      entradaId: entrada.id,
      usuarioId: entrada.responsableRecepcion,
      motivo: 'Recepción de mercancías',
      referencia: entrada.numeroFacturaAlbaran,
      estado: 'disponible',
    };

    const { lote } = await stockService.registrarEntrada(solicitud);

    // 2. Actualizar la entrada como aprobada y vincular el lote
    const entradaActualizada: Entrada = {
      ...entrada,
      resultadoControl: 'aprobado',
      loteId: lote.id,
      updatedAt: ahora,
    };

    // Completar el enlace inverso documento → lote (sin duplicar relaciones)
    const documentoActualizado: Documento = { ...documento, relacionadoCon: [...(documento.relacionadoCon ?? []).filter(r => r.id && r.id !== lote.id), { tipo: 'lote', id: lote.id }], updatedAt: ahora };

    const db = await getDB();
    const tx = db.transaction(['entradas', 'documentos', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      await tx.objectStore('entradas').put(entradaActualizada);
      await tx.objectStore('documentos').put(documentoActualizado);
      await tx.objectStore('auditLog').add({
        id: crypto.randomUUID(),
        empresaId: empresa.id,
        establecimientoId: entrada.establecimientoId,
        entidad: 'entrada',
        entidadId: entrada.id,
        accion: 'update',
        cambios: {
          resultadoControl: { anterior: 'pendiente', posterior: 'aprobado' },
          loteId: { anterior: null, posterior: lote.id },
        },
        usuarioId: responsable,
        createdAt: ahora,
        updatedAt: ahora,
      });
      return entradaActualizada;
    })();

    const [resultado] = await Promise.all([tarea, tx.done]);
    return { entrada: resultado, lote };
  }

  async rechazar(id: string, motivo: string, responsable: string) {
    const empresa = await this.getEmpresaId();
    const entrada = await this.getById(id);
    if (!entrada) throw new Error('No se encontró la entrada de mercancías.');
    if (entrada.resultadoControl !== 'pendiente') {
      throw new Error('Solo se pueden rechazar entradas pendientes.');
    }
    if (!motivo.trim()) throw new Error('Indica el motivo del rechazo.');

    const ahora = nowISO();
    const entradaActualizada: Entrada = {
      ...entrada,
      resultadoControl: 'rechazado',
      incidencias: entrada.incidencias ? `${entrada.incidencias}\nRechazo: ${motivo}` : `Rechazo: ${motivo}`,
      updatedAt: ahora,
    };

    const db = await getDB();
    const tx = db.transaction(['entradas', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      await tx.objectStore('entradas').put(entradaActualizada);
      await tx.objectStore('auditLog').add({
        id: crypto.randomUUID(),
        empresaId: empresa.id,
        establecimientoId: entrada.establecimientoId,
        entidad: 'entrada',
        entidadId: entrada.id,
        accion: 'update',
        cambios: {
          resultadoControl: { anterior: 'pendiente', posterior: 'rechazado' },
          incidencias: { anterior: entrada.incidencias || null, posterior: entradaActualizada.incidencias },
        },
        usuarioId: responsable,
        createdAt: ahora,
        updatedAt: ahora,
      });
      return entradaActualizada;
    })();

    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  async bloquear(id: string, motivo: string, responsable: string) {
    const empresa = await this.getEmpresaId();
    const entrada = await this.getById(id);
    if (!entrada) throw new Error('No se encontró la entrada de mercancías.');
    if (entrada.resultadoControl !== 'pendiente') {
      throw new Error('Solo se pueden bloquear entradas pendientes.');
    }
    if (!motivo.trim()) throw new Error('Indica el motivo del bloqueo.');

    const ahora = nowISO();
    const entradaActualizada: Entrada = {
      ...entrada,
      resultadoControl: 'bloqueado',
      incidencias: entrada.incidencias ? `${entrada.incidencias}\nBloqueo: ${motivo}` : `Bloqueo: ${motivo}`,
      updatedAt: ahora,
    };

    const db = await getDB();
    const tx = db.transaction(['entradas', 'auditLog'] as const, 'readwrite');
    const tarea = (async () => {
      await tx.objectStore('entradas').put(entradaActualizada);
      await tx.objectStore('auditLog').add({
        id: crypto.randomUUID(),
        empresaId: empresa.id,
        establecimientoId: entrada.establecimientoId,
        entidad: 'entrada',
        entidadId: entrada.id,
        accion: 'update',
        cambios: {
          resultadoControl: { anterior: 'pendiente', posterior: 'bloqueado' },
          incidencias: { anterior: entrada.incidencias || null, posterior: entradaActualizada.incidencias },
        },
        usuarioId: responsable,
        createdAt: ahora,
        updatedAt: ahora,
      });
      return entradaActualizada;
    })();

    const [resultado] = await Promise.all([tarea, tx.done]);
    return resultado;
  }

  async eliminar(id: string) {
    const empresa = await this.getEmpresaId();
    const entrada = await this.getById(id);
    if (!entrada) return false;
    if (entrada.resultadoControl === 'aprobado') {
      throw new Error('No se puede eliminar una entrada ya aceptada. Anula el lote asociado primero.');
    }
    return entradasRepository.softDelete(id);
  }
}

export const entradaService = new EntradaService();
