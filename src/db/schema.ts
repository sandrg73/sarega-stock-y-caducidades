import { DBSchema, IDBPDatabase } from 'idb';
import type { ValoracionNutricional } from '@/lib/nutricion';

/** Tipos base compartidos */
export interface BaseEntity {
  id: string;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
  deletedAt?: string; // Soft delete
}

export interface Empresa extends BaseEntity {
  nombre: string;
  razonSocial?: string;
  nombreComercial?: string;
  cif: string;
  direccion?: string;
  telefono?: string;
  email?: string;
  registroSanitario?: string;
  responsable?: string;
  logo?: string; // base64 o URL
  activa: boolean;
}

export interface Almacen {
  id: string;
  nombre: string;
  zonas: { id: string; nombre: string }[];
}

export interface Establecimiento extends BaseEntity {
  empresaId: string;
  nombre: string;
  direccion?: string;
  telefono?: string;
  email?: string;
  responsable?: string;
  registroSanitario?: string;
  almacenes?: Almacen[];
  activo: boolean;
}

export interface AdjuntoProveedor {
  id: string;
  nombre: string;
  contenidoBase64: string;
}

export interface IncidenciaProveedor {
  id: string;
  fecha: string;
  descripcion: string;
  medidaCorrectiva: string;
  cerrada: boolean;
}

export interface HomologacionProveedor {
  estado: 'pendiente' | 'homologado' | 'no_homologado';
  fecha: string;
  evaluacion: string;
}

export interface Proveedor extends BaseEntity {
  empresaId: string;
  nombre: string;
  codigo?: string;
  razonSocial?: string;
  nombreComercial?: string;
  cif?: string;
  direccion?: string;
  telefono?: string;
  email?: string;
  contacto?: string;
  notas?: string;
  activo: boolean;
  registroSanitario?: string;
  productosSuministrados?: string[];
  adjuntos?: AdjuntoProveedor[];
  homologacion?: HomologacionProveedor;
  incidencias?: IncidenciaProveedor[];
  declaracionesAlergenos?: DeclaracionAlergeno[]; // declaración del proveedor (ficha técnica / declaración de alérgenos)
}

export interface ArchivoMateriaPrima {
  nombre: string;
  datos: string;
}

/** Categorías documentales del módulo 13 (gestión documental). */
export type CategoriaDocumentoArchivo =
  | 'factura'
  | 'albaran'
  | 'ficha_tecnica'
  | 'certificado'
  | 'documentacion_proveedor'
  | 'fotografia'
  | 'informe_analitico'
  | 'incidencia'
  | 'documento_retirada'
  | 'otro';

/**
 * Archivo almacenado en IndexedDB (módulo 13). El contenido viaja en base64
 * (sin prefijo data:) para reutilizar la copia de seguridad existente.
 * Las relaciones son opcionales y múltiples: un documento puede vincularse
 * a varios proveedores, productos (materias primas o terminados) y lotes.
 */
export interface DocumentoArchivo extends BaseEntity {
  empresaId: string;
  establecimientoId?: string;
  categoria: CategoriaDocumentoArchivo;
  nombre: string;
  tipoMime: string;
  tamanoBytes: number;
  contenidoBase64: string;
  descripcion?: string;
  fechaDocumento?: string; // fecha del documento (factura, certificado…)
  proveedorIds: string[];
  materiaPrimaIds: string[];
  productoTerminadoIds: string[];
  loteIds: string[];
  entradaId?: string;
  documentoId?: string; // Documento (factura/albarán) del módulo de documentos
  origen: 'subida' | 'proveedor' | 'materia_prima' | 'entrada';
  origenId?: string; // id de la entidad de origen cuando procede de una migración
  subidoPor?: string;
}

/** Los 14 grupos de alérgenos de declaración obligatoria (Reglamento (UE) 1169/2011, Anexo II). */
export type GrupoAlergeno =
  | 'gluten'
  | 'crustaceos'
  | 'huevos'
  | 'pescado'
  | 'cacahuetes'
  | 'soja'
  | 'leche'
  | 'frutos_cascara'
  | 'apio'
  | 'mostaza'
  | 'sesamo'
  | 'sulfitos'
  | 'altramuces'
  | 'moluscos';

/**
 * Estado de declaración de un grupo de alérgenos (módulo 24).
 * - `ingrediente`: presente como ingrediente.
 * - `trazas`: posibles trazas declaradas en la ficha técnica.
 * - `contaminacion_cruzada`: riesgo de contaminación cruzada identificado.
 * - `ausencia_documentada`: ausencia declarada documentalmente (exige fuente).
 * - `sin_declarar`: información desconocida; nunca equivale a ausencia.
 */
export type EstadoAlergeno = 'ingrediente' | 'trazas' | 'contaminacion_cruzada' | 'ausencia_documentada' | 'sin_declarar';

/** Declaración documental de un grupo de alérgenos (fuente, fecha y responsable). */
export interface DeclaracionAlergeno {
  grupo: GrupoAlergeno;
  estado: Exclude<EstadoAlergeno, 'sin_declarar'>;
  fuente?: string; // documento/ficha técnica que lo respalda
  fecha?: string; // ISO date de la declaración
  responsable?: string;
  notas?: string;
}

export interface MateriaPrima extends BaseEntity {
  empresaId: string;
  nombre: string;
  codigo?: string;
  ean?: string;
  descripcion?: string;
  marca?: string;
  unidad: string;
  categoria?: string;
  formatoComercial?: string;
  pesoNetoGramos?: number;
  precioUnitario?: number;
  iva?: number;
  condicionesConservacion?: string;
  temperaturaConservacion?: number;
  tipoFecha?: 'caducidad' | 'consumo_preferente';
  vidaUtilDias?: number;
  vidaUtilTrasAperturaDias?: number;
  alergenos?: string[]; // legado: nombres de grupo presentes como ingrediente
  trazas?: string[]; // legado: nombres de grupo con posibles trazas
  declaracionesAlergenos?: DeclaracionAlergeno[]; // declaración vigente (ingrediente/trazas/contaminación cruzada/ausencia documentada)
  nutricion?: ValoracionNutricional;
  fichaTecnica?: ArchivoMateriaPrima;
  fotografia?: ArchivoMateriaPrima;
  notas?: string;
  proveedorPreferidoId?: string;
  stockMinimo?: number;
  stockMaximo?: number;
  diasAlertaCaducidad: number;
  activa: boolean;
}

export type EstadoSanitarioLote = 'apto' | 'bloqueado' | 'retirado';

export interface Lote extends BaseEntity {
  empresaId: string;
  establecimientoId: string;
  materiaPrimaId: string;
  proveedorId?: string;
  numeroLote: string; // número de lote del proveedor
  codigoInterno?: string; // código QR/barras interno único (SG-LT-…) para etiquetas y lectura
  fechaEntrada: string; // ISO date
  fechaCaducidad: string; // ISO date (caducidad o consumo preferente según tipoFecha)
  tipoFecha?: MateriaPrima['tipoFecha'];
  fechaApertura?: string; // ISO date en que se abrió el envase
  fechaLimiteTrasApertura?: string; // ISO date límite de utilización tras la apertura
  evaluacionConsumoPreferente?: {
    fecha: string; // ISO date de la evaluación
    responsable: string;
    resultado: 'autorizado' | 'no_autorizado';
    motivo: string;
  };
  cantidadInicial: number;
  cantidadActual: number;
  cantidadConsumida?: number; // acumulado de salidas (consumo)
  cantidadRetirada?: number; // acumulado de mermas/retiradas
  unidad: string; // redundante para consultas rápidas
  almacenId?: string;
  zonaId?: string;
  ubicacion?: string; // detalle libre, incluida la ubicación anterior a la vinculación
  temperatura?: number; // °C
  observaciones?: string;
  estado: 'disponible' | 'reservado' | 'consumido' | 'caducado' | 'merma';
  estadoSanitario?: EstadoSanitarioLote; // apto = utilizable; bloqueado/retirado = no consumible
  costeUnitario?: number;
  documentoEntradaId?: string; // trazabilidad: documento (factura/albarán) de la recepción
  entradaId?: string; // trazabilidad: recepción (Entrada) que originó el lote
  loteOrigenId?: string; // trazabilidad: lote del que procede (traslado entre establecimientos)
}

export type TipoMovimiento = 'entrada' | 'salida' | 'merma' | 'ajuste' | 'transferencia' | 'devolucion';

/** Detalle operativo de la salida (módulo 9). Los movimientos antiguos no lo tienen. */
export type SubtipoMovimiento =
  | 'consumo'
  | 'venta'
  | 'traslado'
  | 'devolucion_proveedor'
  | 'rotura'
  | 'merma'
  | 'retirada'
  | 'destruccion'
  | 'caducado'
  | 'ajuste';

export interface Movimiento extends BaseEntity {
  empresaId: string;
  establecimientoId: string;
  loteId: string;
  materiaPrimaId: string;
  tipo: TipoMovimiento;
  subtipo?: SubtipoMovimiento;
  cantidad: number; // positivo para entrada, negativo para salida/merma
  cantidadAnterior: number;
  cantidadPosterior: number;
  unidad: string;
  fecha?: string; // ISO con hora del movimiento (si difiere de createdAt)
  motivo?: string;
  responsable?: string; // nombre de quien registra/ejecuta el movimiento
  destino?: string; // destino libre: cliente, proveedor, otro establecimiento, gestor de residuos…
  establecimientoDestinoId?: string; // solo traslados entre establecimientos
  loteDestinoId?: string; // lote creado en el establecimiento destino (traslado)
  referencia?: string; // nº factura, albarán, parte de trabajo
  usuarioId?: string;
  documentoId?: string;
  elaboracionId?: string; // trazabilidad: elaboración que consumió este lote
  productoTerminadoId?: string; // trazabilidad: producto terminado generado o vendido
  costeUnitario?: number; // coste en el momento del movimiento (para valorar pérdidas)
  costeTotal?: number;
}

/** Producto terminado: resultado de una elaboración, vendible a un cliente. */
export interface ProductoTerminado extends BaseEntity {
  empresaId: string;
  establecimientoId: string;
  nombre: string;
  numeroLote: string; // lote interno del producto terminado
  codigoInterno?: string; // código QR/barras interno único (SG-PT-…) para etiquetas y lectura
  unidad: string;
  cantidadInicial: number;
  cantidadActual: number;
  fechaElaboracion: string; // ISO date
  fechaCaducidad?: string; // ISO date
  elaboracionId?: string; // elaboración que lo generó
  cliente?: string; // destino habitual / último cliente conocido
  declaracionesAlergenos?: DeclaracionAlergeno[]; // alérgenos heredados de la elaboración (ingrediente/trazas/contaminación cruzada)
  /** Condiciones de conservación del lote (de la orden de elaboración o de la receta). */
  condicionesConservacion?: string;
  /** Tipo de fecha del lote: caducidad o consumo preferente. */
  tipoFecha?: 'caducidad' | 'consumo_preferente';
  /** Justificación documentada de la fecha asignada (módulo 25). */
  justificacionVidaUtil?: string;
  /** Fuente/criterio documentado de la vida útil. */
  fuenteVidaUtil?: string;
  estado: 'disponible' | 'vendido' | 'retirado';
  observaciones?: string;
}

/** Elaboración: transforma materias primas (lotes) en un producto terminado. */
export interface IngredienteElaboracion {
  loteId: string;
  materiaPrimaId: string;
  cantidad: number;
  unidad: string;
  costeUnitario?: number;
}

export interface Elaboracion extends BaseEntity {
  empresaId: string;
  establecimientoId: string;
  productoTerminadoId: string;
  numeroLoteProducto: string;
  fecha: string; // ISO con hora
  responsable: string;
  ingredientes: IngredienteElaboracion[];
  cantidadProducida: number;
  unidadProducto: string;
  costeTotal?: number;
  observaciones?: string;
  /** Receta maestra utilizada (módulo 22), si la elaboración procede de una. */
  recetaId?: string;
  /** Código automático de la receta maestra en el momento de elaborar. */
  recetaCodigo?: string;
  /** Versión de la receta maestra aplicada en esta elaboración. */
  recetaVersion?: number;
  /** Fecha de revisión de la receta maestra aplicada. */
  recetaFechaRevision?: string;
  /** Composición exacta aplicada (copia inmutable de la receta en esta elaboración). */
  recetaSnapshot?: unknown;
  /** Escandallo económico histórico de esta elaboración (módulo 23): copia inmutable con precios y costes del momento de elaborar. */
  escandalloSnapshot?: unknown;
  /**
   * Foto histórica de alérgenos de esta elaboración (módulo 24): mapa de los
   * 14 grupos con su estado y el detalle por materia prima final (fuente y
   * ruta de subrecetas) en el momento de elaborar. Copia inmutable: nunca se
   * recalcula ni se modifica retrospectivamente cuando cambia la ficha
   * técnica de una materia prima.
   */
  alergenosSnapshot?: unknown;
  /**
   * Foto histórica nutricional de esta elaboración (módulo 25): composición
   * calculada con las cantidades REALES consumidas y el peso real producido.
   * Copia inmutable: nunca se recalcula cuando cambian las fichas técnicas.
   */
  nutricionSnapshot?: unknown;
  /** Orden de elaboración (módulo 25) que originó esta elaboración, si procede. */
  ordenElaboracionId?: string;
  /** Código de la orden de elaboración (ORD-…) en el momento de elaborar. */
  ordenCodigo?: string;
  /** Condiciones de conservación aplicadas a este lote (de la orden o de la receta). */
  condicionesConservacion?: string;
  /** Tipo de fecha del producto terminado: caducidad o consumo preferente. */
  tipoFechaProducto?: 'caducidad' | 'consumo_preferente';
  /** Justificación documentada de la fecha de caducidad/consumo preferente (módulo 25). */
  justificacionVidaUtil?: string;
  /** Fuente/criterio documentado de la vida útil (estudio, ficha, criterio interno…). */
  fuenteVidaUtil?: string;
}

export interface Documento extends BaseEntity {
  empresaId: string;
  establecimientoId: string;
  tipo: 'factura' | 'albaran' | 'parte_trabajo' | 'certificado' | 'otro';
  numero: string;
  fecha: string; // ISO date
  proveedorId?: string;
  importe?: number;
  archivo?: string; // base64 o referencia a storage
  descripcion?: string;
  relacionadoCon?: { tipo: 'lote' | 'movimiento'; id: string }[];
}

/** Acciones registrables en el registro de auditoría local (módulo 16). */
export type AccionAuditoria =
  | 'create'    // Alta
  | 'update'    // Modificación
  | 'delete'    // Baja / archivado
  | 'restore'   // Restauración
  | 'stock'     // Cambio de stock (cantidad)
  | 'fecha'     // Cambio de fecha (caducidad, apertura, límite tras apertura)
  | 'lote'      // Cambio de lote (número de lote, código interno, lote origen)
  | 'incidencia'// Incidencia registrada
  | 'retirada'; // Retirada de stock

export interface AuditLog extends BaseEntity {
  empresaId: string;
  establecimientoId?: string;
  entidad: string; // 'lote', 'materiaPrima', 'movimiento', 'entrada', 'productoTerminado', etc.
  entidadId: string;
  accion: AccionAuditoria;
  motivo?: string; // motivo declarado por el responsable
  responsable?: string; // nombre del responsable declarado
  cambios?: Record<string, { anterior: unknown; posterior: unknown }>; // valor anterior y valor nuevo por campo
  usuarioId?: string;
  ip?: string;
  userAgent?: string;
}

export type EstadoEntrada = 'pendiente' | 'aprobado' | 'rechazado' | 'bloqueado';
export type EstadoEnvase = 'ok' | 'deteriorado' | 'abierto' | 'otro';

export interface Entrada extends BaseEntity {
  empresaId: string;
  establecimientoId: string;
  proveedorId: string;
  materiaPrimaId: string;
  numeroFacturaAlbaran: string;
  numeroLoteFabricante: string;
  loteInterno: string;
  fechaEntrada: string; // ISO con hora
  fechaElaboracion?: string;
  fechaCaducidad: string;
  tipoFecha?: 'caducidad' | 'consumo_preferente';
  cantidadRecibida: number;
  unidad: string;
  precioUnitario?: number;
  temperaturaRecepcion?: number;
  estadoEnvase: EstadoEnvase;
  condicionesTransporte: string;
  resultadoControl: EstadoEntrada;
  responsableRecepcion: string;
  incidencias: string;
  medidasCorrectoras: string;
  adjuntos: ArchivoMateriaPrima[];
  loteId?: string; // trazabilidad al lote creado al aceptar
}

export interface Configuracion extends BaseEntity {
  empresaId: string;
  clave: string;
  valor: string; // JSON stringificado
  descripcion?: string;
}

export interface AlertaConfig extends BaseEntity {
  empresaId: string;
  establecimientoId?: string; // null = global para la empresa
  tipo: 'stock_bajo' | 'caducidad_proxima' | 'caducado' | 'merma_alta' | 'sin_movimiento';
  habilitada: boolean;
  umbral?: number; // días para caducidad, % para merma, etc.
  destinatarios?: string[]; // emails o userIds
  frecuencia: 'inmediata' | 'diaria' | 'semanal';
  ultimaEjecucion?: string;
}

/** Esquema IndexedDB */
export interface SaregaDBSchema extends DBSchema {
  empresas: {
    key: string;
    value: Empresa;
    indexes: { 'by-cif': string };
  };
  establecimientos: {
    key: string;
    value: Establecimiento;
    indexes: { 'by-empresa': string };
  };
  proveedores: {
    key: string;
    value: Proveedor;
    indexes: { 'by-empresa': string; 'by-cif': string };
  };
  materiasPrimas: {
    key: string;
    value: MateriaPrima;
    indexes: { 'by-empresa': string; 'by-categoria': string; 'by-proveedor': string };
  };
  lotes: {
    key: string;
    value: Lote;
    indexes: {
      'by-empresa': string;
      'by-establecimiento': string;
      'by-materiaPrima': string;
      'by-proveedor': string;
      'by-estado': string;
      'by-caducidad': string; // fechaCaducidad
      'by-fechaEntrada': string;
      'by-mp-estado-caducidad': [string, string, string]; // materiaPrimaId, estado, fechaCaducidad
      'by-codigoInterno': string;
    };
  };
  movimientos: {
    key: string;
    value: Movimiento;
    indexes: {
      'by-empresa': string;
      'by-establecimiento': string;
      'by-lote': string;
      'by-materiaPrima': string;
      'by-tipo': string;
      'by-fecha': string; // createdAt
      'by-usuario': string;
      'by-lote-fecha': [string, string]; // loteId, createdAt
    };
  };
  documentos: {
    key: string;
    value: Documento;
    indexes: {
      'by-empresa': string;
      'by-establecimiento': string;
      'by-tipo': string;
      'by-proveedor': string;
      'by-fecha': string;
      'by-numero': string;
    };
  };
  auditLog: {
    key: string;
    value: AuditLog;
    indexes: {
      'by-empresa': string;
      'by-entidad': string;
      'by-entidadId': string;
      'by-fecha': string;
      'by-usuario': string;
    };
  };
  configuracion: {
    key: string;
    value: Configuracion;
    indexes: { 'by-empresa': string; 'by-clave': string; 'by-empresa-clave': [string, string] };
  };
  alertasConfig: {
    key: string;
    value: AlertaConfig;
    indexes: { 'by-empresa': string; 'by-tipo': string };
  };
  entradas: {
    key: string;
    value: Entrada;
    indexes: {
      'by-empresa': string;
      'by-establecimiento': string;
      'by-materiaPrima': string;
      'by-proveedor': string;
      'by-resultado': string;
      'by-fechaEntrada': string;
    };
  };
  productosTerminados: {
    key: string;
    value: ProductoTerminado;
    indexes: {
      'by-empresa': string;
      'by-establecimiento': string;
      'by-elaboracion': string;
      'by-estado': string;
      'by-codigoInterno': string;
    };
  };
  elaboraciones: {
    key: string;
    value: Elaboracion;
    indexes: {
      'by-empresa': string;
      'by-establecimiento': string;
      'by-productoTerminado': string;
      'by-fecha': string;
    };
  };
  documentosArchivo: {
    key: string;
    value: DocumentoArchivo;
    indexes: {
      'by-empresa': string;
      'by-establecimiento': string;
      'by-categoria': string;
      'by-proveedor': string;
      'by-materiaPrima': string;
      'by-lote': string;
      'by-fecha': string; // createdAt
    };
  };
}

/** Tipo de base de datos tipado */
export type SaregaDB = IDBPDatabase<SaregaDBSchema>;

/** Versión actual del esquema */
export const DB_VERSION = 7;
export const DB_NAME = 'sarega-stock-caducidades';

/** Generador de IDs deterministas (para migración idempotente) */
export function generateId(prefix: string, ...parts: string[]): string {
  const str = `${prefix}:${parts.join(':')}`;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return `${prefix}_${Math.abs(hash).toString(36)}${Date.now().toString(36)}`;
}

/** Timestamp ISO actual */
export function nowISO(): string {
  return new Date().toISOString();
}

/** Claves de configuración conocidas */
export const CONFIG_KEYS = {
  EMPRESA_DEFAULT: 'empresa_default',
  ESTABLECIMIENTO_DEFAULT: 'establecimiento_default',
  DIAS_ALERTA_GLOBAL: 'dias_alerta_global',
  SEMAFORO_CADUCIDADES: 'semaforo_caducidades',
  TEMA: 'tema',
  IDIOMA: 'idioma',
  BACKUP_AUTO: 'backup_automatico',
  BACKUP_FRECUENCIA: 'backup_frecuencia',
} as const;