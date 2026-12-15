import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  BookOpen,
  Box,
  CalendarDays,
  ChefHat,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Database,
  FileBarChart,
  FlaskConical,
  FolderOpen,
  History,
  LayoutDashboard,
  Link2,
  Package,
  ReceiptText,
  Salad,
  ScanBarcode,
  Search,
  ShieldAlert,
  Tag,
  Truck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NOMBRE_APP, VERSION_APP } from '@/lib/version';

interface SeccionAyuda {
  id: string;
  titulo: string;
  icono: typeof Truck;
  ruta?: string;
  resumen: string;
  pasos: string[];
  nota?: string;
  /** Grupo del manual (para el índice). */
  grupo?: string;
}

const GRUPOS_MANUAL = [
  'Empezar a trabajar',
  'Operaciones',
  'Inventario y almacén',
  'Producción: recetas, órdenes y menús',
  'Sanidad, nutrición y trazabilidad',
  'Documentos, informes y administración',
] as const;

const SECCIONES: SeccionAyuda[] = [
  {
    id: 'vision-general',
    titulo: 'Visión general del programa',
    icono: LayoutDashboard,
    grupo: 'Empezar a trabajar',
    resumen: 'SAREGA STOCKS Y CADUCIDADES es una aplicación local (PWA) para gestionar inventario, caducidades, proveedores, producción, nutrición, alérgenos, escandallos, fichas técnicas, etiquetado, menús, ventas y trazabilidad de una empresa alimentaria. Todo se guarda en este navegador (IndexedDB): no hay servidor ni sincronización automática.',
    pasos: [
      'El menú lateral se organiza en cuatro bloques: Operaciones (panel, entradas, movimientos y ventas), Inventario (lotes, materias primas, proveedores y etiquetas QR), Sanidad y trazabilidad (trazabilidad, nutrición, recetas, escandallos, órdenes, fichas técnicas, etiquetado, menús, alérgenos, alertas y documentos) y Administración (informes, empresas, seguridad, auditoría, pruebas, migración y este manual).',
      'Trabajas siempre dentro de un ámbito: la empresa y el establecimiento seleccionados en la barra superior. Cambiar de ámbito filtra listados, buscador y panel.',
      'El flujo habitual es: crear empresa y establecimiento → proveedores y materias primas → entradas aceptadas (crean lotes) → movimientos y consumo → recetas y órdenes → producto terminado → venta (pedido, albarán y factura) → trazabilidad, informes y copias de seguridad.',
      'La aplicación es instalable (PWA) y funciona sin conexión una vez instalada. Las actualizaciones nunca borran los datos locales.',
      'Usa el buscador rápido (Ctrl+K) para saltar a cualquier ficha y el botón «Escanear código» para leer QR de etiquetas.',
    ],
    nota: 'Los datos viven solo en este navegador. Si borras los datos del sitio se pierden: haz copias de seguridad periódicas desde «Seguridad y copias de respaldo». El panel avisa cuando la copia está atrasada (más de 7 días).',
  },
  {
    id: 'panel',
    titulo: 'Panel de control',
    icono: LayoutDashboard,
    ruta: '/',
    grupo: 'Empezar a trabajar',
    resumen: 'Resumen del ámbito seleccionado: inventario, caducidades, stock mínimo, valor, movimientos recientes y alertas operativas de producción, nutrición, alérgenos, escandallos y menús.',
    pasos: [
      'Pulsa cualquier tarjeta para ver su detalle con enlaces directos a las fichas.',
      'Las tarjetas de inventario muestran proveedores activos, materias primas, lotes disponibles, caducados, próximos a caducar, consumo preferente superado, stock mínimo, agotados, valor del inventario, últimas entradas/salidas y alertas vigentes.',
      'Las tarjetas operativas muestran órdenes planificadas y en curso, recetas con nutrición incompleta, recetas con grupos de alérgenos sin declarar, escandallos incompletos y menús próximos.',
      'Si la copia de seguridad está atrasada (más de 7 días o sin registrar), aparece un aviso destacado con enlace a Seguridad.',
      'Usa «Actualizar» para recalcular los indicadores tras registrar movimientos.',
      'En «Acciones rápidas» encontrarás accesos directos a los módulos principales y el botón «Ejemplo: Bizcocho», que crea automáticamente un flujo completo de ejemplo (proveedor, compras, receta, orden de elaboración, cliente, pedido, albarán y factura) para ver cómo se relacionan todos los módulos. Puedes ejecutarlo las veces que quieras: reutiliza los registros ya creados en lugar de duplicarlos.',
    ],
  },
  {
    id: 'primeros-pasos',
    titulo: 'Primeros pasos: empresas y establecimientos',
    icono: BookOpen,
    ruta: '/empresas',
    resumen: 'SAREGA trabaja por empresa y establecimiento. Antes de registrar inventario, crea tu empresa y al menos un establecimiento.',
    pasos: [
      'Abre «Empresas y establecimientos» y crea tu empresa (razón social y CIF/NIF).',
      'Añade uno o más establecimientos (cocina, almacén, obrador…).',
      'En la barra superior, selecciona la empresa y el establecimiento con los que vas a trabajar; o «Todos los establecimientos» para consultar el inventario completo.',
      'Todo lo que registres (proveedores, lotes, entradas…) queda asociado a la empresa seleccionada.',
    ],
    nota: 'Si vienes de la versión anterior, abre «Migración» para importar tus datos existentes sin perderlos.',
  },
  {
    id: 'proveedores',
    titulo: 'Proveedores',
    grupo: 'Inventario y almacén',
    icono: Truck,
    ruta: '/proveedores',
    resumen: 'Fichas completas de cada proveedor: datos fiscales, registro sanitario, homologación, incidencias y productos que suministra.',
    pasos: [
      'Pulsa «Nuevo proveedor» y completa razón social, CIF/NIF y registro sanitario si lo tiene.',
      'Marca los productos que suministra y su estado de homologación (pendiente, homologado o no homologado).',
      'Registra incidencias con fecha, descripción y medida correctiva; ciérralas cuando se resuelvan.',
      'Usa el buscador y el filtro de estado para localizar proveedores rápidamente.',
    ],
  },
  {
    id: 'materias-primas',
    titulo: 'Materias primas (catálogo)',
    grupo: 'Inventario y almacén',
    icono: Package,
    ruta: '/materias-primas',
    resumen: 'Catálogo de productos con unidad de medida, stock mínimo/máximo, precio, conservación, vida útil y alérgenos.',
    pasos: [
      'Crea cada materia prima con su denominación, categoría y unidad (kg, litros, unidades…).',
      'Define el stock mínimo para recibir avisos cuando baje de ese nivel.',
      'Indica el tipo de fecha (caducidad o consumo preferente) y la vida útil en días: se usará para calcular vencimientos.',
      'Declara alérgenos y trazas solo cuando dispongas de información documental; la ausencia de datos nunca se interpreta como «sin alérgenos».',
      'Importación desde Excel/CSV: pulsa «Importar Excel/CSV» y elige tu archivo (.xlsx, .xls o .csv). Cada fila se identifica por código interno (MP-…), EAN o nombre exacto. Si la materia prima ya existe, solo se rellenan los campos con valor en el archivo: las celdas vacías conservan el valor actual, así que puedes completar poco a poco los datos que te falten sin tocar el resto. Si no existe, se crea una nueva (necesita denominación, categoría y unidad). Antes de aplicar verás una vista previa con lo que se creará, lo que se actualizará y los errores de cada fila; solo se aplican las filas válidas. Descarga la «Plantilla CSV» para ver las columnas admitidas (también sirve tu propio Excel si las cabeceras coinciden: nombre, categoría, unidad, precio, stock mínimo/máximo, conservación, tipo de fecha, vida útil, alérgenos, proveedores…). Los proveedores se indican por nombre y deben existir ya en el catálogo de proveedores.',
    ],
  },
  {
    id: 'entradas',
    titulo: 'Entradas de mercancías',
    grupo: 'Inventario y almacén',
    icono: ClipboardCheck,
    ruta: '/entradas',
    resumen: 'Control de recepción: cada entrada queda pendiente hasta que se acepta, rechaza o bloquea. Solo las aceptadas entran en el inventario.',
    pasos: [
      'Pulsa «Nueva entrada» e indica establecimiento, proveedor, producto, factura/albarán y lote del fabricante.',
      'Completa fecha de entrada, fecha de caducidad o consumo preferente, cantidad y unidad.',
      'Registra temperatura, estado del envase, condiciones del transporte y responsable de recepción.',
      'Al aceptar una entrada pendiente, el lote se incorpora automáticamente al stock disponible. Las rechazadas o bloqueadas nunca suman existencias.',
    ],
    nota: 'Aceptar, rechazar o bloquear pide siempre el responsable o el motivo, y queda registrado en la auditoría.',
  },
  {
    id: 'lotes',
    titulo: 'Lotes y caducidades',
    grupo: 'Inventario y almacén',
    icono: Box,
    ruta: '/lotes',
    resumen: 'Existencias por lote con semáforo de vencimiento, ubicación visible y movimientos de almacén.',
    pasos: [
      'Consulta los lotes ordenados por vencimiento; el semáforo indica días restantes hasta la fecha límite.',
      'Abre la ficha de un lote para ver su historial completo de movimientos.',
      'Registra movimientos (consumo, merma, ajuste, devolución, transferencia) desde la ficha del lote: nunca se permite consumir por encima de lo disponible ni dejar el stock negativo.',
      'Los lotes bloqueados o retirados no cuentan como disponibles ni consumibles.',
      'Imprime la etiqueta con código QR desde el botón de etiqueta de cada lote.',
    ],
  },
  {
    id: 'movimientos',
    titulo: 'Movimientos de almacén',
    grupo: 'Inventario y almacén',
    icono: ArrowRightLeft,
    ruta: '/movimientos',
    resumen: 'Historial completo de entradas y salidas de stock, con cantidad anterior y posterior, motivo y responsable.',
    pasos: [
      'Filtra por tipo de movimiento, lote, producto o fechas.',
      'Cada movimiento conserva el antes/después para poder reconstruir el inventario en cualquier momento.',
    ],
  },
  {
    id: 'trazabilidad',
    titulo: 'Trazabilidad sanitaria',
    grupo: 'Sanidad, nutrición y trazabilidad',
    icono: Link2,
    ruta: '/trazabilidad',
    resumen: 'Cadena completa proveedor → entrada → lote → movimiento → producto terminado → pedido/albarán/factura de venta, lista para inspecciones.',
    pasos: [
      'Busca por lote, producto, proveedor, factura, albarán, fecha, cliente o establecimiento para ver toda la cadena hacia adelante y hacia atrás. También puedes buscar por el número de un pedido (PV-…), albarán (ALB-…) o factura (FAC-…) de venta.',
      'Abre la cadena de un lote para ver proveedor → documento → recepción → materia prima → lote → movimientos → elaboraciones → productos terminados → documentos de venta y destinos, con las relaciones rotas señaladas.',
      'Desde cualquier pedido, albarán o factura de venta, el botón «Trazabilidad» muestra la cascada completa de ese documento: producto terminado → elaboración → lotes de materia prima consumidos → proveedor, señalando los eslabones rotos (huérfanos) cuando falte algún vínculo.',
      'Simula una retirada para calcular, sin modificar nada, lotes derivados, elaboraciones, productos terminados, clientes alcanzados, stock y valor en riesgo.',
      'Ejecuta la retirada guiada desde la simulación: bloquea sanitariamente los lotes afectados, retira el stock en riesgo y los productos terminados, y lo registra todo con motivo y responsable en movimientos y auditoría. Los clientes alcanzados deben notificarse fuera del sistema.',
      'Exporta el informe de trazabilidad cuando lo necesites para una auditoría o inspección.',
    ],
    nota: 'La retirada ejecutada no borra el histórico: los movimientos de baja y el registro de auditoría conservan el alcance completo, incluidos los clientes alcanzados.',
  },
  {
    id: 'alergenos',
    titulo: 'Control de alérgenos',
    grupo: 'Sanidad, nutrición y trazabilidad',
    icono: ShieldAlert,
    ruta: '/alergenos',
    resumen: 'Declaración de alérgenos y trazas por materia prima y producto terminado, siempre con fuente documental.',
    pasos: [
      'Declara cada alérgeno como presente, posible traza o ausencia documentada.',
      'La ausencia solo puede marcarse con una fuente documental (ficha técnica, declaración del proveedor…).',
      'Si no hay información, el producto aparece como «sin declarar»: nunca se afirma que está libre de alérgenos sin evidencia.',
    ],
  },
  {
    id: 'alergenos_recetas',
    titulo: 'Alérgenos automáticos en recetas',
    grupo: 'Sanidad, nutrición y trazabilidad',
    icono: ShieldAlert,
    ruta: '/alergenos',
    resumen: 'Herencia automática de los 14 grupos de alérgenos desde ingredientes y subrecetas, con matriz por receta y foto histórica en cada elaboración.',
    pasos: [
      'En la ficha de cada materia prima (pestaña «Alérgenos») declara cada grupo como presente como ingrediente, posibles trazas, riesgo de contaminación cruzada identificado, ausencia documentada (con fuente obligatoria) o sin declarar.',
      'La ficha de la receta muestra el mapa heredado automáticamente desde todas las materias primas finales, incluidas las subrecetas, con el detalle de qué materia aporta cada estado, su fuente documental y la ruta de subrecetas.',
      'La ausencia solo se afirma si todas las materias primas finales la declaran documentalmente. Si alguna no declara el grupo, la receta lo muestra como «sin declarar» (desconocido): nunca se infiere la ausencia.',
      'Al cambiar la ficha técnica de una materia prima, todas las recetas afectadas (directas o a través de subrecetas) se actualizan automáticamente. Las elaboraciones ya registradas conservan su foto histórica de alérgenos sin modificar.',
      'En «Control de alérgenos» encontrarás la matriz de alérgenos por receta y podrás exportarla en CSV. El informe «Alérgenos» de Informes y exportaciones incluye la matriz, el detalle por grupo y la sección histórica de elaboraciones.',
      'Cada grupo muestra su particularidad del Anexo II (excepciones, umbral de sulfitos >10 mg/kg o mg/l, frutos de cáscara identificados por tipo…).',
    ],
    nota: 'Los cinco estados se distinguen por color: ingrediente (rojo), trazas (ámbar), contaminación cruzada (naranja), ausencia documentada (verde) y sin declarar (gris).',
  },
  {
    id: 'nutricion',
    titulo: 'Valoración nutricional',
    grupo: 'Sanidad, nutrición y trazabilidad',
    icono: Salad,
    ruta: '/nutricion',
    resumen: 'Composición nutricional por 100 g o 100 ml de cada materia prima, con procedencia documentada, y cálculo automático de recetas y elaboraciones.',
    pasos: [
      'En la ficha de cada materia prima (pestaña «Nutrición») registra energía, grasas, ácidos grasos, hidratos, azúcares, polialcoholes, almidón, fibra, proteínas, sal, sodio, vitaminas y minerales.',
      'Indica la procedencia (ficha técnica del proveedor, etiquetado, análisis, base de datos, manual o calculado), la fuente, la fecha, la versión y el responsable de la revisión.',
      'Deja en blanco lo desconocido: nunca se inventan valores. Escribe 0 solo cuando la fuente lo declara expresamente.',
      'Importa composiciones desde CSV o Excel (descarga la plantilla) identificando cada fila por código interno, EAN o nombre; revisa la vista previa antes de aplicar.',
      'Crea recetas con cantidades, parte comestible, rendimiento, pérdidas/ganancias de agua, raciones y envase; el resultado se muestra por 100 g, por 100 ml (solo con densidad), por ración, por unidad, por envase y completo.',
      'La validación definitiva se bloquea si faltan datos esenciales o hay incoherencias (azúcares > hidratos, saturadas > grasas…).',
    ],
    nota: 'Sin densidad documentada no se convierte entre gramos y mililitros. La energía se calcula con los factores del Anexo XIV del Reglamento (UE) 1169/2011 y la sal desde el sodio (× 2,5) cuando procede.',
  },
  {
    id: 'recetas',
    titulo: 'Recetas maestras y subrecetas',
    grupo: 'Producción: recetas, órdenes y menús',
    icono: ChefHat,
    ruta: '/recetas',
    resumen: 'Fórmula oficial de cada producto elaborado, con composición recursiva de subrecetas, escalado automático e historial de versiones.',
    pasos: [
      'Crea una receta maestra con su código automático (REC-…), denominación, categoría, ingredientes y cantidades con sus unidades.',
      'Añade subrecetas referenciando otras recetas maestras por su código: la nutrición, el coste y los alérgenos se derivan de las materias primas finales y no se duplican en la receta padre.',
      'Completa peso inicial y final, rendimiento, mermas, número de raciones y gramaje de la ración, procedimiento, equipos, tiempo y temperatura, conservación, vida útil, envasado, instrucciones de utilización, fotografía y observaciones.',
      'Las referencias circulares (una receta que se contiene a sí misma, directa o indirectamente) se detectan y bloquean al guardar.',
      'Recalcula las cantidades para otro peso final o para otro número de raciones con el escalado automático, sin modificar la receta guardada.',
      'Cada guardado crea una nueva versión con la composición exacta y su fecha de revisión; el historial permite consultar cualquier versión anterior.',
      'Elabora directamente desde la receta: se descuentan las materias primas finales de lotes aptos (FEFO/FIFO) y la elaboración guarda una copia inmutable de la fórmula aplicada. El lote del producto terminado se genera automáticamente desde la fecha de elaboración en formato DDMMAA (p. ej., 151226 para el 15/12/2026).',
    ],
    nota: 'Una receta que es subreceta de otra no puede archivarse hasta retirarla de las recetas que la usan. La validación definitiva se bloquea si falta información esencial en alguna materia prima final.',
  },
  {
    id: 'escandallos',
    titulo: 'Escandallos económicos',
    grupo: 'Producción: recetas, órdenes y menús',
    icono: ReceiptText,
    ruta: '/recetas?seccion=escandallo',
    resumen: 'Coste completo y automático de cada receta: materias primas, mermas, mano de obra, energía, envases, otros costes, precio de venta, IVA, beneficio y rentabilidad. La entrada «Escandallos económicos» del menú lateral lleva directamente a este bloque.',
    pasos: [
      'En la ficha de cada receta maestra verás el escandallo económico vigente, calculado automáticamente con los precios actuales de las materias primas.',
      'Elige el método de precio en la edición de la receta: precio de compra real por lote (FEFO), último precio de compra, coste medio ponderado de las recepciones aprobadas o precio de ficha. Puedes fijar un método distinto por materia prima; el método y la fuente usados se identifican en cada línea del escandallo.',
      'Completa los costes de elaboración de la receta: mano de obra, coste energético, envases, otros costes directos e indirectos, precio de venta sin IVA, tipo de IVA y unidades vendibles.',
      'El escandallo muestra el coste por ingrediente y de las subrecetas (sin duplicar), el coste de materias primas, el coste imputable a mermas (parte del anterior, no se suma de nuevo), el coste total de elaboración y el coste por kilogramo, por unidad y por ración.',
      'Con precio de venta se calculan el precio con IVA, el importe del IVA, el beneficio estimado, el margen sobre ventas (beneficio ÷ ingreso sin IVA), el recargo sobre costes (beneficio ÷ coste total) y la rentabilidad. Margen y recargo son porcentajes distintos.',
      'Si una materia prima no tiene precio por el método elegido ni precio de ficha, su coste queda sin calcular y el escandallo se marca incompleto: nunca se inventan precios.',
      'El escandallo vigente se actualiza solo cuando cambian los precios. Al elaborar desde una receta se guarda una copia histórica inmutable con los costes del momento, que no se recalcula nunca.',
      'El informe «Escandallos económicos» (Informes y exportaciones) recoge el escandallo vigente de todas las recetas y el histórico conservado en las elaboraciones.',
    ],
    nota: 'Sin densidad documentada no se convierte entre gramos y mililitros al valorar cantidades. El IVA no forma parte del beneficio estimado.',
  },
  {
    id: 'ordenes',
    titulo: 'Órdenes de elaboración',
    grupo: 'Producción: recetas, órdenes y menús',
    icono: ClipboardCheck,
    ruta: '/ordenes',
    resumen: 'Órdenes de trabajo vinculadas a las recetas maestras y sus versiones, con cantidades previstas y reales, lotes consumidos, mermas, incidencias y controles.',
    pasos: [
      'Crea una orden desde una receta maestra: se escala a la cantidad prevista y se guarda la copia inmutable de la versión utilizada, con fecha y hora, responsable y estrategia FEFO/FIFO.',
      'Consulta el aviso de disponibilidad de stock: muestra la cantidad apta, la reservada por otras órdenes planificadas o en curso y la libre para cada ingrediente. Es una reserva orientativa de planificación; la comprobación definitiva se hace al ejecutar.',
      'Al ejecutar la orden registra la cantidad realmente elaborada, las mermas reales, las incidencias y los controles de elaboración (temperatura, tiempo, pH…). El número de lote del producto terminado se genera automáticamente a partir de la fecha real de elaboración en formato DDMMAA (por ejemplo, el 15/12/2026 genera el lote 151226) y se muestra en el formulario: no hay que escribirlo a mano. Si elaboras varias veces el mismo día, comparten ese lote de fecha, pero cada elaboración conserva su propio registro y su trazabilidad.',
      'Consumo automático (por defecto): si no marcas nada, se descuentan las cantidades previstas de los lotes aptos siguiendo la estrategia elegida (FEFO: primero los que caducan antes; FIFO: primero los que entraron antes).',
      'Consumo manual de lotes: marca «Elegir los lotes manualmente» para escoger tú, ingrediente a ingrediente, de qué lote sale cada materia prima. Cada lote muestra su número, la cantidad disponible y su fecha límite (caducidad o consumo preferente, según el tipo de fecha del lote), además del aviso si el lote no es utilizable (caducado, bloqueado, retirado o sin stock). La selección viene precargada con la propuesta automática FEFO/FIFO, así que solo tienes que cambiar lo que necesites. También puedes escanear el QR de un lote con «Escanear lote» (cámara, escáner USB o búsqueda manual): si pertenece a los ingredientes de la orden, se asigna a ese ingrediente. Si el lote elegido no cubre toda la cantidad prevista, el resto se completa automáticamente con los siguientes lotes aptos; si aun así no hay stock apto suficiente, la ejecución se detiene con un error y no se registra nada.',
      'Los lotes caducados, rechazados o bloqueados nunca se utilizan, ni en modo automático ni en manual.',
      'El producto terminado se incorpora automáticamente al inventario, con la composición nutricional, el coste y los alérgenos de esa elaboración concreta como copias inmutables.',
      'La fecha de caducidad o consumo preferente solo se fija si aportas la justificación y la fuente documentadas: nunca se asigna una vida útil sin criterios.',
      'Las órdenes también se generan desde un menú de colectividades (ver «Valoración nutricional de menús»): quedan enlazadas al día y la comida de origen.',
    ],
    nota: 'Las órdenes planificadas pueden iniciarse o cancelarse (con motivo). Una orden completada no puede cancelarse porque la elaboración ya está registrada.',
  },
  {
    id: 'fichas',
    titulo: 'Fichas técnicas automáticas',
    grupo: 'Producción: recetas, órdenes y menús',
    icono: FileBarChart,
    ruta: '/fichas-tecnicas',
    resumen: 'Ficha técnica profesional en PDF y Word de cada producto elaborado, con logotipo, ingredientes, alérgenos, nutrición, proceso, conservación y responsable técnico.',
    pasos: [
      'Selecciona una receta maestra y consulta la vista previa: cada bloque indica si es [MANUAL] o [CALCULADO].',
      'Los datos calculados (ingredientes con porcentajes, alérgenos, nutrición, escandallo) se derivan de las materias primas finales; los manuales (denominación legal, características, criterios documentados, transporte, población destinataria, responsable técnico y firma) los introduce el responsable técnico en «Datos manuales» o en la propia receta.',
      'Descarga la ficha en PDF (con el logotipo de la empresa) o en Word (.doc).',
      'Desde la ficha se accede a la receta, el escandallo, las materias primas, los documentos vinculados y la trazabilidad.',
    ],
    nota: 'Nunca se inventan criterios microbiológicos, límites legales ni resultados analíticos: si no están documentados, la ficha lo indica expresamente. Los criterios microbiológicos exigen fuente documental.',
  },
  {
    id: 'etiquetado',
    titulo: 'Etiquetado alimentario',
    grupo: 'Producción: recetas, órdenes y menús',
    icono: Tag,
    ruta: '/etiquetado',
    resumen: 'Generador de etiquetas alimentarias desde la información disponible, con declaración nutricional según el Reglamento (UE) 1169/2011 y vista previa antes de imprimir.',
    pasos: [
      'Elige el producto terminado (prioritario, con su foto histórica de elaboración) o la receta maestra, y completa cantidad neta, origen y EAN si proceden.',
      'La etiqueta incluye denominación, ingredientes ordenados por peso con alérgenos destacados, declaración cuantitativa, cantidad neta, fecha, lote, conservación, instrucciones, operador, origen cuando es obligatorio, tabla nutricional, código de barras y QR.',
      'La tabla nutricional respeta el orden, las unidades y el formato del Anexo XV; la información obligatoria se distingue de la voluntaria y se identifican las excepciones aplicables según el producto.',
      'Elige el tamaño de etiqueta (grande, mediana o pequeña) y revisa la vista previa antes de imprimir.',
    ],
    nota: 'Una etiqueta generada nunca se presenta como legalmente validada sin revisión técnica: la vista previa muestra los datos a revisar y las excepciones identificadas.',
  },
  {
    id: 'menus',
    titulo: 'Valoración nutricional de menús',
    grupo: 'Producción: recetas, órdenes y menús',
    icono: Salad,
    ruta: '/menus',
    resumen: 'Planificación y valoración de menús para colectividades (diarios, semanales, mensuales, escolares, escuelas infantiles, residencias y dietas especiales) desde las recetas maestras.',
    pasos: [
      'Crea un menú con días, comidas y platos (recetas maestras con sus raciones por comensal), indicando colectivo, grupo de edad y comensales previstos.',
      'La valoración calcula la composición por plato, comida, día y periodo, la media diaria por comensal y por grupo de edad, la distribución porcentual de la energía, la fibra, la sal, las vitaminas y minerales disponibles, la frecuencia de grupos de alimentos y la matriz de alérgenos.',
      'Configura los objetivos nutricionales del colectivo identificando la fuente y la versión utilizadas: las desviaciones se muestran frente a esos objetivos. Sin fuente no hay objetivos.',
      'Genera el menú imprimible, la matriz de alérgenos y el listado de compras para los comensales previstos. Los menús se relacionan con las recetas maestras, las órdenes de elaboración y el inventario.',
      'Genera las órdenes de elaboración desde el menú: «Generar órdenes» crea una orden por plato de todo el periodo y «Órdenes del día» solo las del día indicado, escaladas a raciones por comensal × comensales previstos (la receta necesita gramaje de ración). Cada orden conserva la versión exacta de la receta y el enlace al menú (día y comida).',
      'En la ficha de la orden verás el aviso de disponibilidad de stock (apto, reservado por otras órdenes y libre) antes de ejecutarla.',
    ],
    nota: 'Este módulo no inventa recomendaciones nutricionales ni requisitos legales: los objetivos los configura el usuario con su fuente y versión. Los nutrientes desconocidos se señalan como tales.',
  },
  {
    id: 'etiquetas',
    titulo: 'Etiquetas y códigos QR',
    grupo: 'Inventario y almacén',
    icono: Tag,
    ruta: '/etiquetas',
    resumen: 'Genera e imprime etiquetas con código QR único por lote o producto terminado.',
    pasos: [
      'Selecciona los lotes o productos terminados a etiquetar.',
      'Imprime las etiquetas y colócalas en el envase o la ubicación del lote.',
      'Al escanear el QR con la cámara o un escáner USB se abre directamente la ficha correspondiente.',
    ],
  },
  {
    id: 'ventas',
    titulo: 'Ventas: clientes, pedidos, albaranes y facturas',
    icono: CreditCard,
    ruta: '/ventas',
    grupo: 'Operaciones',
    resumen: 'Ciclo comercial completo del producto terminado: clientes, pedidos de venta, albaranes de entrega (con descuento automático de stock) y facturas con IVA, todo enlazado con la trazabilidad.',
    pasos: [
      'En la pestaña «Clientes» registra cada cliente (nombre, razón social, CIF/NIF, dirección, contacto…). Los clientes pertenecen a la empresa, no a un establecimiento, y se buscan con el buscador de la pestaña.',
      'Crea un pedido con «Nuevo pedido»: elige el cliente, las fechas y añade las líneas con «Añadir línea» (puedes quitar líneas con el botón de papelera). Al seleccionar un producto terminado disponible se rellenan automáticamente su nombre, lote y unidad; indica cantidad, precio unitario, IVA y descuento por línea.',
      'El pedido nace en «borrador». Mientras esté en borrador puedes editarlo con «Editar» (cliente, fechas, notas y líneas). Con «Confirmar» pasa a confirmado y ya puede generar albaranes. En un pedido en borrador el botón «Crear albarán» aparece deshabilitado: primero hay que confirmarlo.',
      'Para crear un albarán tienes dos caminos: el botón «Crear albarán» de un pedido confirmado, o el botón «Nuevo albarán» de la cabecera de Ventas (siempre visible), que abre el formulario vacío para elegir el pedido y las líneas. Desde un pedido confirmado, el albarán se abre con las líneas pendientes precargadas (y su cantidad pendiente indicada): ajusta las cantidades si la entrega es parcial. Al crear el albarán se descuenta automáticamente el stock del producto terminado y queda registrado el movimiento de salida por venta. Si algo falla al crear el albarán (por ejemplo, una cantidad superior a lo pendiente o sin stock suficiente), el error se muestra dentro del propio formulario y no se crea nada.',
      'Si un pedido confirmado ya no tiene nada pendiente de entregar, su botón muestra «Sin pendiente de entregar» en lugar de «Crear albarán».',
      'El pedido muestra la cantidad pendiente de entregar. Solo pasa a «enviado» cuando se ha entregado todo; las entregas parciales lo mantienen en «confirmado» con el pendiente visible. Puedes cancelar un pedido en borrador o confirmado con motivo.',
      'Un albarán emitido puede entregarse («Entregar») o cancelarse con motivo: al cancelarlo, el stock descontado se devuelve automáticamente al producto terminado (con movimiento compensatorio) y el pedido recupera lo pendiente. Un albarán ya entregado no puede cancelarse.',
      'Desde un albarán emitido, «Facturar» crea la factura con sus líneas precargadas: indica precio, IVA y descuento por línea y el programa calcula la base imponible, la cuota de IVA y el total. También puedes crear facturas directamente con «Nueva factura».',
      'Las facturas emitidas pueden pagarse («Pagar») o anularse con motivo («Anular»); una factura pagada no puede anularse. Cuando todo el pedido está entregado y facturado, el pedido pasa a «facturado».',
      'Cada pestaña (Clientes, Pedidos, Albaranes y Facturas) tiene su propio buscador por número o cliente, y la pestaña «Resumen» muestra los totales por estado y la facturación.',
      'El botón «Trazabilidad» de cualquier pedido, albarán o factura muestra la cascada completa hasta los lotes de materia prima y el proveedor (ver «Trazabilidad sanitaria»).',
    ],
    nota: 'Los documentos de venta se guardan en este navegador junto al resto de datos: haz copias de seguridad periódicas desde «Seguridad y copias de respaldo». El módulo es un apoyo de gestión interna y no sustituye un programa de facturación certificado ni la contabilidad oficial.',
  },
  {
    id: 'documentos',
    titulo: 'Gestión documental',
    grupo: 'Documentos, informes y administración',
    icono: FolderOpen,
    ruta: '/documentos',
    resumen: 'Archivo de documentos (facturas, certificados, fichas técnicas…) vinculado a proveedores, materias primas y lotes.',
    pasos: [
      'Sube documentos indicando tipo, número y fecha; se guardan en el propio navegador.',
      'Vincula cada documento a los registros relacionados para encontrarlo desde su ficha.',
    ],
  },
  {
    id: 'informes',
    titulo: 'Informes y exportaciones',
    grupo: 'Documentos, informes y administración',
    icono: FileBarChart,
    ruta: '/informes',
    resumen: 'Informes de inventario, caducidades, trazabilidad y alérgenos, con exportación a CSV, Excel y PDF.',
    pasos: [
      'Elige el informe y el ámbito (empresa/establecimiento) y genera la vista previa.',
      'Descarga el resultado en el formato que necesites.',
      'Los informes describen los datos registrados; no certifican por sí solos el cumplimiento legal.',
    ],
  },
  {
    id: 'alertas',
    titulo: 'Alertas',
    grupo: 'Documentos, informes y administración',
    icono: AlertTriangle,
    ruta: '/alertas',
    resumen: 'Avisos de caducidad próxima, stock mínimo, consumo preferente superado y otras condiciones configurables.',
    pasos: [
      'Configura los umbrales de aviso por empresa (días hasta caducidad, stock mínimo…).',
      'Las alertas vigentes se muestran también en el panel de control y en el menú lateral.',
    ],
  },
  {
    id: 'escanear',
    titulo: 'Escanear códigos',
    grupo: 'Inventario y almacén',
    icono: ScanBarcode,
    resumen: 'Lee códigos QR de etiquetas con la cámara, con escáner USB/Bluetooth o mediante búsqueda manual.',
    pasos: [
      'Pulsa «Escanear código» en el menú lateral (o el icono de la barra superior en móvil).',
      'Con la cámara: concede el permiso y apunta al QR de la etiqueta.',
      'Con escáner USB: escanea en cualquier pantalla; la ficha se abre automáticamente.',
      'Manual: escribe el código interno (SG-LT-…), el EAN o el número de lote.',
      'En la ejecución de una orden, «Escanear lote» lee el QR del lote dentro del propio formulario: si pertenece a los ingredientes de la orden, se asigna a ese ingrediente en el modo manual (o se añade como consumo real con la cantidad prevista, ajustable).',
    ],
    nota: 'La cámara requiere conexión segura (HTTPS). El escáner USB funciona como teclado y no necesita permisos.',
  },
  {
    id: 'buscador',
    titulo: 'Buscador rápido (Ctrl+K)',
    grupo: 'Empezar a trabajar',
    icono: Search,
    resumen: 'Localiza proveedores, materias primas, lotes, entradas, recetas maestras, órdenes de elaboración, menús, productos terminados, documentos y documentos de venta sin navegar por los menús.',
    pasos: [
      'Pulsa Ctrl+K (o ⌘K en Mac) o el campo «Buscar…» de la barra superior.',
      'Escribe al menos 2 caracteres: nombre, código, CIF/NIF, EAN, número de lote, código de orden (ORD-…), código de receta (REC-…), número de pedido (PV-…), albarán (ALB-…) o factura (FAC-…) de venta, o nombre de documento.',
      'Cada resultado abre directamente su ficha en la sección correspondiente.',
      'Si escribes un código completo (QR interno, EAN o número de lote exacto), se abre directamente su ficha.',
    ],
  },
  {
    id: 'seguridad',
    titulo: 'Seguridad y copias de respaldo',
    grupo: 'Documentos, informes y administración',
    icono: Database,
    ruta: '/seguridad',
    resumen: 'Copia de seguridad completa de los datos locales y restauración controlada.',
    pasos: [
      'Genera una copia de seguridad periódicamente y guárdala en un lugar seguro.',
      'Para restaurar, selecciona el archivo y escribe RESTAURAR para confirmar.',
      'La exportación/importación es manual: no hay sincronización automática entre dispositivos.',
    ],
    nota: 'Los datos se guardan en este navegador (IndexedDB). Si borras los datos del sitio, se pierden: haz copias con regularidad.',
  },
  {
    id: 'auditoria',
    titulo: 'Registro de auditoría',
    grupo: 'Documentos, informes y administración',
    icono: History,
    ruta: '/auditoria',
    resumen: 'Historial local de altas, modificaciones, bajas, cambios de stock, fechas, lotes, restauraciones, incidencias y retiradas.',
    pasos: [
      'Filtra por empresa, entidad, acción, responsable y rango de fechas.',
      'Cada registro muestra el valor anterior y el nuevo, el motivo y el responsable declarado.',
      'Los registros no se pueden eliminar individualmente.',
    ],
    nota: 'Este registro local no es un sistema de auditoría inalterable ni una autenticación segura multiusuario.',
  },
  {
    id: 'pruebas',
    titulo: 'Pruebas y validaciones',
    icono: FlaskConical,
    ruta: '/pruebas',
    grupo: 'Documentos, informes y administración',
    resumen: 'Batería automática de comprobaciones de todos los módulos (inventario, caducidades, stock, trazabilidad, informes, copias, nutrición, recetas, escandallos, alérgenos, órdenes, fichas/etiquetas y menús) sobre una empresa ficticia aislada.',
    pasos: [
      'Ejecuta la batería completa o solo las pruebas que necesites desde «Pruebas y validaciones».',
      'Todas las comprobaciones trabajan sobre la empresa ficticia «PRUEBA-FICTICIA» (CIF B00000000), creada solo para las pruebas y eliminada por completo al finalizar.',
      'Nunca se escriben datos ficticios en tus registros reales: al terminar se restaura el ámbito de trabajo anterior.',
      'Si una prueba falla, revisa el detalle del error y repite la ejecución tras corregir los datos afectados.',
    ],
    nota: 'Las pruebas no sustituyen la revisión técnica de fichas, etiquetas o criterios: verifican el funcionamiento del programa con datos ficticios claramente identificados.',
  },
  {
    id: 'migracion',
    titulo: 'Migración desde la versión anterior',
    icono: Database,
    ruta: '/migracion',
    grupo: 'Documentos, informes y administración',
    resumen: 'Importación segura de los datos guardados en la versión anterior (localStorage) a la base de datos actual (IndexedDB), con copia previa descargable y verificación de conteos.',
    pasos: [
      'Abre «Migración» y pulsa «Iniciar migración»: primero se descarga una copia JSON de los datos legados.',
      'El proceso valida la integridad, migra los registros y verifica que los conteos coinciden.',
      'Revisa el registro de ejecución: si hay diferencias, no limpies el origen hasta resolverlas.',
      'Solo cuando la migración sea correcta, usa «Limpiar localStorage» (con confirmación) para eliminar las claves legadas.',
    ],
    nota: 'La migración es idempotente: ejecutarla dos veces no duplica los datos ya migrados.',
  },
  {
    id: 'flujo-completo',
    titulo: 'Flujo completo de trabajo (de la compra al cliente)',
    icono: ClipboardList,
    grupo: 'Empezar a trabajar',
    resumen: 'Recorrido integral del programa: de la recepción de mercancías al producto terminado, la etiqueta y el cliente, con la trazabilidad completa en cada paso.',
    pasos: [
      '1. Configura empresa y establecimientos, proveedores homologados y el catálogo de materias primas (con alérgenos y nutrición documentados).',
      '2. Registra las entradas de mercancías; al aceptarlas, los lotes entran en inventario con su semáforo de caducidad.',
      '3. Crea las recetas maestras (con subrecetas si procede) y sus escandallos económicos; valida las fichas técnicas manuales con el responsable técnico.',
      '4. Planifica menús de colectividades si procede y genera desde ellos las órdenes de elaboración, o crea las órdenes directamente desde las recetas.',
      '5. Ejecuta las órdenes: el consumo puede ser automático (FEFO/FIFO) o manual, eligiendo los lotes de cada ingrediente con su cantidad disponible y su fecha de caducidad o consumo preferente. El lote del producto terminado se genera solo desde la fecha de elaboración (DDMMAA). Se descuentan las materias primas y el producto terminado entra en inventario con sus fotos históricas de nutrición, coste y alérgenos.',
      '6. Genera la ficha técnica (PDF/Word) y la etiqueta alimentaria del producto; imprime las etiquetas QR de lotes y productos.',
      '7. Vende el producto terminado desde «Ventas»: crea el cliente, el pedido (borrador → confirmado), el albarán de entrega (que descuenta el stock) y la factura con su IVA. La cadena completa queda disponible en Trazabilidad, también desde el botón «Trazabilidad» de cada documento de venta.',
      '8. Ante una incidencia, simula la retirada y ejecútala de forma guiada (bloqueo, retirada de stock y productos, registro con motivo y responsable).',
      '9. Cierra el ciclo con informes, alertas revisadas, auditoría consultada y copia de seguridad actualizada.',
    ],
    nota: 'Ningún paso inventa datos: lo desconocido se muestra como tal (nutrientes sin declarar, alérgenos sin declarar, precios ausentes) y bloquea las validaciones que lo requieren.',
  },
  {
    id: 'reglas-datos',
    titulo: 'Reglas de integridad de los datos',
    icono: ShieldAlert,
    grupo: 'Empezar a trabajar',
    resumen: 'Principios que el programa aplica siempre para que el inventario y la documentación sean fiables.',
    pasos: [
      'El stock nunca es negativo: los consumos y bajas que superan lo disponible se rechazan sin modificar nada.',
      'Solo las entradas aceptadas suman existencias; las rechazadas o bloqueadas nunca entran en el inventario.',
      'Los lotes caducados, bloqueados o retirados nunca se consumen ni se elaboran; el consumo preferente superado exige evaluación documentada.',
      'Todo cambio de stock, fecha, lote o estado sanitario exige motivo y responsable, y queda en movimientos y auditoría.',
      'La ausencia de alérgenos solo se afirma con fuente documental y solo si todas las materias primas finales la declaran; «sin declarar» significa desconocido.',
      'En nutrición, lo desconocido queda en blanco (nunca se inventa); el 0 solo se escribe cuando la fuente lo declara. Sin densidad documentada no se convierte entre gramos y mililitros.',
      'Nunca se inventan precios: si falta el precio por el método elegido y el de ficha, el escandallo queda incompleto y así se muestra.',
      'Nunca se asigna una vida útil sin justificación y fuente documentadas; los criterios microbiológicos exigen fuente; las etiquetas generadas no se presentan como legalmente validadas sin revisión técnica.',
      'Las elaboraciones conservan copias inmutables (receta, nutrición, coste y alérgenos del momento): los cambios posteriores de fichas nunca reescriben el histórico.',
      'En ventas, el albarán descuenta el stock del producto terminado y cancelar un albarán lo devuelve automáticamente (con movimiento compensatorio); el pedido solo pasa a «enviado» cuando no queda nada pendiente de entregar. Un albarán solo puede crearse desde un pedido confirmado (o con «Nuevo albarán») y nunca por encima de la cantidad pendiente de entregar.',
      'El lote del producto terminado de una elaboración es la fecha de elaboración en formato DDMMAA: se genera automáticamente y no se escribe a mano. En el consumo manual de una orden, los lotes no aptos (caducados, bloqueados o retirados) aparecen deshabilitados con el motivo y nunca se utilizan.',
      'El registro de auditoría no se puede eliminar individualmente.',
    ],
  },
  {
    id: 'atajos',
    titulo: 'Atajos y uso diario',
    icono: Search,
    grupo: 'Empezar a trabajar',
    resumen: 'Accesos rápidos para trabajar con fluidez en ordenador y móvil.',
    pasos: [
      'Ctrl+K (o ⌘K en Mac): abre el buscador rápido global desde cualquier pantalla.',
      'Botón «Escanear código» del menú lateral (o el icono de la barra superior en móvil): lee QR con cámara, escáner USB o búsqueda manual.',
      'En la ejecución de una orden, «Escanear lote» asigna el lote escaneado a su ingrediente sin salir del formulario (modo manual de lotes).',
      'En Ventas, el botón «Nuevo albarán» de la cabecera crea un albarán desde cero; desde un pedido confirmado, «Crear albarán» lo precarga con las líneas pendientes.',
      'El selector de empresa/establecimiento de la barra superior cambia el ámbito de trabajo y filtra listados, buscador y panel.',
      'En móvil, la navegación inferior da acceso directo a las secciones principales; el menú lateral completo se abre con el icono de menú.',
      'La aplicación es instalable (PWA): añádela a la pantalla de inicio para usarla como una app, también sin conexión.',
    ],
    nota: 'La cámara requiere conexión segura (HTTPS) y permiso del navegador. El escáner USB/Bluetooth funciona como teclado y no necesita permisos.',
  },
];

const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export default function Ayuda() {
  const [busqueda, setBusqueda] = useState('');

  const visibles = useMemo(() => {
    const termino = normalizar(busqueda.trim());
    if (!termino) return SECCIONES;
    return SECCIONES.filter(s =>
      normalizar(`${s.titulo} ${s.resumen} ${s.pasos.join(' ')} ${s.nota ?? ''} ${s.grupo ?? ''}`).includes(termino),
    );
  }, [busqueda]);

  const porGrupo = useMemo(() => {
    const mapa = new Map<string, SeccionAyuda[]>();
    for (const s of visibles) {
      const grupo = s.grupo ?? 'Empezar a trabajar';
      const lista = mapa.get(grupo) ?? [];
      lista.push(s);
      mapa.set(grupo, lista);
    }
    return GRUPOS_MANUAL
      .map(grupo => ({ grupo, secciones: mapa.get(grupo) ?? [] }))
      .filter(g => g.secciones.length > 0);
  }, [visibles]);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-start gap-4 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="rounded-2xl bg-primary/10 p-3 text-primary">
          <BookOpen className="size-6" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight">Manual de usuario</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manual completo de {NOMBRE_APP}: visión general, flujo de trabajo, cada módulo paso a paso y las reglas de integridad de los datos. Busca un tema o desplázate por los grupos.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="rounded-full">Versión {VERSION_APP}</Badge>
            <span className="text-xs text-muted-foreground">Aplicación instalable (PWA): funciona sin conexión una vez instalada.</span>
          </div>
        </div>
      </header>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          className="h-11 rounded-xl pl-9"
          aria-label="Buscar en el manual"
          placeholder="Buscar en el manual… (p. ej. «caducidad», «respaldo», «escanear»)"
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
        />
      </div>

      {visibles.length === 0 ? (
        <p role="status" className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">
          No se han encontrado secciones para «{busqueda.trim()}». Prueba con otra palabra.
        </p>
      ) : (
        <div className="space-y-8">
          {porGrupo.map(({ grupo, secciones }) => (
            <section key={grupo} aria-label={grupo} className="space-y-4">
              <h2 className="text-base font-bold tracking-tight text-primary">{grupo}</h2>
              {secciones.map(s => {
                const Icono = s.icono;
                return (
                  <Card key={s.id} id={s.id} className="scroll-mt-24 rounded-2xl">
                    <CardHeader className="pb-2">
                      <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                        <span className="rounded-xl bg-primary/10 p-2 text-primary"><Icono className="size-5" aria-hidden="true" /></span>
                        <span className="min-w-0 flex-1">{s.titulo}</span>
                        {s.ruta && (
                          <Button asChild variant="outline" size="sm" className="rounded-xl">
                            <Link to={s.ruta}>Abrir sección</Link>
                          </Button>
                        )}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <p className="text-sm text-muted-foreground">{s.resumen}</p>
                      <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                        {s.pasos.map((paso, i) => <li key={i}>{paso}</li>)}
                      </ol>
                      {s.nota && (
                        <p className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <span>{s.nota}</span>
                        </p>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </section>
          ))}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {NOMBRE_APP} · Versión {VERSION_APP}. Los datos se almacenan localmente en este navegador; haz copias de respaldo periódicas desde «Seguridad y copias de respaldo».
      </p>
    </div>
  );
}
