import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BookOpen, FileDown, Printer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NOMBRE_APP, VERSION_APP } from '@/lib/version';

/**
 * Dossier explicativo del programa (documento imprimible).
 * Explica qué es SAREGA, cómo está organizado, cómo se trabaja con él,
 * qué reglas de integridad aplica y cuáles son sus límites.
 * Se puede imprimir (PDF) o descargar como documento Word (.doc).
 */

const MODULOS: [string, string, string, string][] = [
  ['Operaciones', 'Panel de control', '/', 'Indicadores del ámbito: inventario, caducidades, stock mínimo, valor, órdenes pendientes, recetas con datos incompletos, menús próximos y aviso de copia atrasada. Incluye el ejemplo guiado «Bizcocho», que crea el flujo completo de demostración (proveedor → compras → receta → elaboración → venta) reutilizando los registros ya creados.'],
  ['Operaciones', 'Entradas de mercancías', '/entradas', 'Recepción de mercancías con control de temperatura, envase y transporte. Solo las entradas aceptadas incorporan el lote al inventario.'],
  ['Operaciones', 'Movimientos de almacén', '/movimientos', 'Historial completo de entradas y salidas de stock con cantidad anterior y posterior, motivo y responsable.'],
  ['Operaciones', 'Ventas', '/ventas', 'Ciclo comercial del producto terminado: clientes, pedidos (borrador → confirmado → enviado → facturado), albaranes de entrega (desde el pedido confirmado o con el botón «Nuevo albarán») con descuento automático de stock y facturas con base imponible, IVA y total, todo enlazado con la trazabilidad.'],
  ['Inventario', 'Lotes y caducidades', '/lotes', 'Existencias por lote con semáforo de vencimiento, ubicación y movimientos. Nunca se permite stock negativo.'],
  ['Inventario', 'Materias primas', '/materias-primas', 'Catálogo de productos con unidad, stock mínimo/máximo, precio, conservación, vida útil, nutrición y alérgenos documentados. Admite importación masiva desde Excel/CSV con vista previa: rellena solo los campos con valor (las celdas vacías conservan el valor actual) y crea las materias primas nuevas que no existan.'],
  ['Inventario', 'Proveedores', '/proveedores', 'Fichas de proveedores con datos fiscales, registro sanitario, homologación e incidencias con medidas correctivas.'],
  ['Inventario', 'Etiquetas y códigos QR', '/etiquetas', 'Etiquetas con QR único por lote o producto terminado para identificar y localizar existencias escaneando.'],
  ['Sanidad y producción', 'Trazabilidad sanitaria', '/trazabilidad', 'Cadena completa proveedor → entrada → lote → elaboración → producto terminado → pedido/albarán/factura de venta → cliente, con cascada desde cada documento de venta y simulación y ejecución guiada de retiradas.'],
  ['Sanidad y producción', 'Valoración nutricional', '/nutricion', 'Composición nutricional documentada por materia prima y cálculo automático en recetas y elaboraciones.'],
  ['Sanidad y producción', 'Recetas maestras', '/recetas', 'Fórmula oficial de cada producto, con subrecetas recursivas, escalado de cantidades e historial de versiones.'],
  ['Sanidad y producción', 'Escandallos económicos', '/recetas?seccion=escandallo', 'Coste completo de cada receta: materias primas, mermas, mano de obra, energía, envases, precio, IVA, beneficio y rentabilidad.'],
  ['Sanidad y producción', 'Órdenes de elaboración', '/ordenes', 'Órdenes de trabajo vinculadas a una versión exacta de receta, con aviso de disponibilidad de stock y ejecución con consumo automático FEFO/FIFO o elección manual de lotes por ingrediente (con cantidad disponible y fecha de caducidad o consumo preferente). El lote del producto terminado se genera automáticamente desde la fecha de elaboración (DDMMAA).'],
  ['Sanidad y producción', 'Fichas técnicas', '/fichas-tecnicas', 'Ficha técnica profesional en PDF y Word de cada producto elaborado, distinguiendo datos manuales y calculados.'],
  ['Sanidad y producción', 'Etiquetado alimentario', '/etiquetado', 'Generador de etiquetas según el Reglamento (UE) 1169/2011, con tabla nutricional del Anexo XV y vista previa antes de imprimir.'],
  ['Sanidad y producción', 'Menús de colectividades', '/menus', 'Planificación y valoración nutricional de menús (escolares, residencias, dietas especiales…) y generación de órdenes desde el menú.'],
  ['Sanidad y producción', 'Control de alérgenos', '/alergenos', 'Declaración documentada de los 14 grupos de alérgenos y herencia automática a recetas, con matriz exportable.'],
  ['Sanidad y producción', 'Alertas', '/alertas', 'Avisos de caducidad próxima, stock mínimo y consumo preferente superado, configurables por empresa.'],
  ['Sanidad y producción', 'Gestión documental', '/documentos', 'Archivo de documentos (facturas, certificados, fichas técnicas) vinculado a proveedores, materias primas y lotes.'],
  ['Administración', 'Informes y exportaciones', '/informes', 'Informes de inventario, caducidades, trazabilidad, alérgenos, escandallos, órdenes, fichas, etiquetas y menús en CSV, Excel y PDF.'],
  ['Administración', 'Empresas y establecimientos', '/empresas', 'Organización del trabajo por empresa y establecimiento (ámbito), con selector global en la barra superior.'],
  ['Administración', 'Seguridad y copias de respaldo', '/seguridad', 'Copia de seguridad completa de los datos locales y restauración controlada con confirmación.'],
  ['Administración', 'Registro de auditoría', '/auditoria', 'Historial de altas, modificaciones, bajas, cambios de stock, fechas, lotes, incidencias y retiradas, con motivo y responsable.'],
  ['Administración', 'Pruebas y validaciones', '/pruebas', 'Batería automática de comprobaciones sobre una empresa ficticia aislada, sin tocar los datos reales.'],
  ['Administración', 'Migración', '/migracion', 'Importación segura de los datos de la versión anterior (localStorage) a la base de datos actual (IndexedDB).'],
  ['Administración', 'Manual de usuario', '/ayuda', 'Manual completo de uso, organizado por grupos y con buscador interno.'],
  ['Administración', 'Dossier del programa', '/dossier', 'Este documento: explicación completa del programa, imprimible y descargable en Word.'],
];

const REGLAS: [string, string][] = [
  ['El stock nunca es negativo', 'Los consumos o bajas que superan lo disponible se rechazan sin modificar nada: el inventario siempre es reconstruible desde los movimientos.'],
  ['Solo las entradas aceptadas suman existencias', 'Las entradas rechazadas o bloqueadas nunca entran en el inventario disponible.'],
  ['Los lotes no aptos nunca se consumen', 'Los lotes caducados, bloqueados o retirados no se utilizan en elaboraciones, ni en consumo automático ni en la elección manual de lotes (aparecen deshabilitados con el motivo); el consumo preferente superado exige evaluación documentada.'],
  ['El lote del producto terminado es la fecha de elaboración', 'Se genera automáticamente en formato DDMMAA (15/12/2026 → 151226) y no se escribe a mano; varias elaboraciones del mismo día comparten el lote de fecha conservando cada una su registro y su trazabilidad.'],
  ['La importación nunca borra por accidente', 'Al importar materias primas desde Excel/CSV, las celdas vacías conservan el valor actual de la ficha: solo se rellenan los campos con valor, y la vista previa muestra antes de aplicar qué se creará, qué se actualizará y qué filas tienen errores.'],
  ['Motivo y responsable en los cambios sensibles', 'Todo cambio de stock, fecha, lote o estado sanitario exige motivo y responsable, y queda en movimientos y en auditoría.'],
  ['La ausencia de alérgenos solo se afirma con evidencia', 'Solo si existe fuente documental y todas las materias primas finales la declaran. «Sin declarar» significa desconocido, nunca «sin alérgenos».'],
  ['En nutrición, lo desconocido queda en blanco', 'Nunca se inventan valores; el 0 solo se escribe cuando la fuente lo declara expresamente.'],
  ['Sin densidad documentada no hay conversión g/ml', 'No se convierte entre gramos y mililitros sin una densidad documentada.'],
  ['Los precios nunca se inventan', 'Si falta el precio por el método elegido y el precio de ficha, el escandallo queda incompleto y así se muestra.'],
  ['La vida útil exige justificación y fuente', 'Nunca se asigna una fecha de caducidad o consumo preferente sin criterios documentados.'],
  ['El histórico es inmutable', 'Cada elaboración conserva copias exactas (receta, nutrición, coste y alérgenos del momento); los cambios posteriores nunca reescriben el pasado.'],
  ['Las ventas descuentan y devuelven stock con registro', 'El albarán descuenta el stock del producto terminado con su movimiento de salida; cancelarlo lo devuelve automáticamente con un movimiento compensatorio y libera lo pendiente del pedido. El pedido solo pasa a «enviado» cuando no queda nada pendiente.'],
  ['La auditoría no se borra', 'Los registros de auditoría no pueden eliminarse individualmente: el historial permanece completo.'],
];

const INDICE: [string, string][] = [
  ['d-que-es', '1. Qué es SAREGA y para quién'],
  ['d-principios', '2. Principios de diseño'],
  ['d-mapa', '3. Mapa de módulos'],
  ['d-flujo', '4. Flujo completo de trabajo'],
  ['d-integridad', '5. Reglas de integridad de los datos'],
  ['d-trazabilidad', '6. Trazabilidad y seguridad alimentaria'],
  ['d-nutricion', '7. Nutrición, alérgenos y etiquetado'],
  ['d-economia', '8. Economía: escandallos, rentabilidad y ventas'],
  ['d-datos', '9. Datos, copias de seguridad y continuidad'],
  ['d-limites', '10. Límites y responsabilidades'],
  ['d-puesta', '11. Puesta en marcha (lista de comprobación)'],
  ['d-faq', '12. Preguntas frecuentes'],
];

export default function Dossier() {
  const refDoc = useRef<HTMLElement>(null);
  const hoy = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

  const imprimir = () => window.print();

  const descargarWord = () => {
    const nodo = refDoc.current;
    if (!nodo) return;
    const html = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>SAREGA — Dossier del programa</title><style>body{font-family:Calibri,Arial,sans-serif;color:#1f2937;line-height:1.5}h1{color:#8B1C3A}h2,h3{color:#8B1C3A;border-bottom:2px solid #8B1C3A;padding-bottom:4px;margin-top:28px}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #d1d5db;padding:6px 8px;text-align:left;font-size:13px}th{background:#f3f4f6}ul,ol{margin:8px 0}li{margin:4px 0}</style></head><body>${nodo.innerHTML}</body></html>`;
    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SAREGA-Dossier-del-programa.doc';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <style>{`
        @media print {
          aside, nav, main > *:not(#contenido-principal) { display: none !important; }
          #contenido-principal { padding: 0 !important; }
          .no-print { display: none !important; }
          .dossier-doc, .dossier-doc * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
          .dossier-doc h2, .dossier-doc h3 { break-after: avoid; }
          .dossier-doc tr { break-inside: avoid; }
          .dossier-indice { display: block !important; }
          @page { margin: 12mm; }
        }
      `}</style>

      <header className="no-print flex flex-wrap items-start gap-4 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="rounded-2xl bg-primary/10 p-3 text-primary">
          <BookOpen className="size-6" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight">Dossier del programa</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Documento explicativo completo de {NOMBRE_APP}: qué es, cómo está organizado, cómo se trabaja con él, qué reglas de integridad aplica y cuáles son sus límites. Puedes imprimirlo o descargarlo en Word.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="rounded-full">Versión {VERSION_APP}</Badge>
            <Badge variant="outline" className="rounded-full">{hoy}</Badge>
            <span className="text-xs text-muted-foreground">Aplicación local instalable (PWA): funciona sin conexión una vez instalada.</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-xl" onClick={imprimir}>
            <Printer className="mr-2 size-4" aria-hidden="true" /> Imprimir / PDF
          </Button>
          <Button variant="outline" className="rounded-xl" onClick={descargarWord}>
            <FileDown className="mr-2 size-4" aria-hidden="true" /> Descargar Word
          </Button>
          <Button asChild variant="outline" className="rounded-xl">
            <Link to="/ayuda">Manual de usuario</Link>
          </Button>
        </div>
      </header>

      <article ref={refDoc} className="dossier-doc space-y-8 rounded-2xl border bg-card p-6 text-[15px] leading-relaxed sm:p-10">
        <div className="border-b-4 border-primary pb-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">SAREGA · Stocks y caducidades</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight">Dossier explicativo del programa</h2>
          <p className="mt-2 text-muted-foreground">
            Sistema local de gestión de inventario, caducidades, producción, nutrición, alérgenos, escandallos, fichas técnicas, etiquetado, menús, ventas y trazabilidad para empresas alimentarias. Versión {VERSION_APP} · {hoy}.
          </p>
        </div>

        <nav className="dossier-indice" aria-label="Índice del dossier">
          <h3 className="text-base font-bold text-primary">Índice</h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {INDICE.map(([id, titulo]) => (
              <li key={id}><a className="text-primary underline-offset-2 hover:underline" href={`#${id}`}>{titulo}</a></li>
            ))}
          </ol>
        </nav>

        <section id="d-que-es" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">1. Qué es SAREGA y para quién</h3>
          <p className="mt-3">
            SAREGA STOCKS Y CADUCIDADES es una aplicación web instalable (PWA) que centraliza, en un solo programa y sin necesidad de servidor, todo el ciclo de vida de los alimentos en una empresa alimentaria: la compra a proveedores, la recepción y el control de lotes y caducidades, el almacén, la producción (recetas, órdenes de elaboración y menús), la documentación sanitaria (fichas técnicas, etiquetado, alérgenos y nutrición), la economía de cada producto (escandallos), la venta del producto terminado (clientes, pedidos, albaranes y facturas) y la trazabilidad completa hasta el cliente.
          </p>
          <p className="mt-3">Está pensado para:</p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li><strong>Obradores y empresas de elaboración</strong> que necesitan controlar recetas, costes, fichas técnicas y etiquetas.</li>
            <li><strong>Cocinas de colectividades</strong> (escolares, residencias, escuelas infantiles, comedores de empresa) que planifican menús, valoran su nutrición y generan las órdenes de producción y las listas de compra.</li>
            <li><strong>Almacenes y distribuidores</strong> que deben vigilar caducidades, rotación FEFO/FIFO y trazabilidad de lotes.</li>
            <li><strong>Restauración y catering</strong> que quieren saber el coste real de cada plato y disponer de la documentación de alérgenos y nutrición.</li>
          </ul>
          <p className="mt-3">
            El problema que resuelve es la dispersión: sin un sistema así, la información queda repartida entre hojas de cálculo, papeles de recepción, fichas de proveedor y la memoria del personal. SAREGA la reúne en un único registro coherente, con alertas de caducidad y stock, y con la cadena de trazabilidad lista para una inspección.
          </p>
        </section>

        <section id="d-principios" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">2. Principios de diseño</h3>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li><strong>Local y privado por diseño.</strong> Todos los datos se guardan en el propio navegador (IndexedDB). No hay servidor, ni cuentas de usuario, ni sincronización automática: la información no sale del dispositivo salvo que el usuario exporte una copia.</li>
            <li><strong>Instalable y sin conexión (PWA).</strong> Una vez instalada, la aplicación funciona sin internet y las actualizaciones nunca borran los datos locales.</li>
            <li><strong>Ámbito de trabajo claro.</strong> Se trabaja siempre dentro de una empresa y un establecimiento seleccionados; el panel, los listados y el buscador se filtran por ese ámbito.</li>
            <li><strong>Nunca inventar datos.</strong> Lo que no se conoce se muestra como desconocido (nutrientes en blanco, alérgenos «sin declarar», precios ausentes) y bloquea las validaciones que lo requieren. El programa no asigna vidas útiles, criterios microbiológicos ni límites legales sin fuente documentada.</li>
            <li><strong>Histórico inmutable.</strong> Cada elaboración guarda una copia exacta de la receta, la nutrición, el coste y los alérgenos del momento. Los cambios posteriores de fichas o precios nunca reescriben el pasado.</li>
            <li><strong>Trazabilidad de principio a fin.</strong> Cada movimiento conserva cantidad anterior y posterior, motivo y responsable; la auditoría registra altas, cambios, bajas, incidencias y retiradas.</li>
            <li><strong>Confirmaciones seguras.</strong> Las acciones sensibles piden confirmación con motivo y responsable mediante diálogos propios, nunca con avisos del navegador.</li>
          </ul>
        </section>

        <section id="d-mapa" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">3. Mapa de módulos</h3>
          <p className="mt-3">El menú lateral se organiza en cuatro áreas. La tabla siguiente resume cada módulo y su función:</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-muted text-left">
                  <th className="border p-2">Área</th>
                  <th className="border p-2">Módulo</th>
                  <th className="border p-2">Ruta</th>
                  <th className="border p-2">Qué hace</th>
                </tr>
              </thead>
              <tbody>
                {MODULOS.map(([area, modulo, ruta, funcion]) => (
                  <tr key={ruta + modulo}>
                    <td className="border p-2 font-medium">{area}</td>
                    <td className="border p-2">{modulo}</td>
                    <td className="border p-2 whitespace-nowrap text-primary">{ruta}</td>
                    <td className="border p-2">{funcion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Además, el buscador rápido (Ctrl+K) localiza cualquier proveedor, materia prima, lote, entrada, receta, orden, menú, producto terminado, documento o documento de venta (pedido PV-…, albarán ALB-…, factura FAC-…), y el lector de códigos abre la ficha correspondiente al escanear el QR de una etiqueta.
          </p>
        </section>

        <section id="d-flujo" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">4. Flujo completo de trabajo</h3>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5">
            <li><strong>Configuración.</strong> Se crean la empresa y sus establecimientos, los proveedores (con su homologación) y el catálogo de materias primas, declarando alérgenos y nutrición solo con información documental. El catálogo puede poblarse o completarse importando un Excel/CSV: cada fila se identifica por código, EAN o nombre, solo se rellenan los campos con valor (las celdas vacías conservan lo actual) y las materias nuevas se crean automáticamente, siempre tras revisar la vista previa.</li>
            <li><strong>Recepción.</strong> Cada mercancía se registra como entrada pendiente; al aceptarla, el lote entra automáticamente en el inventario con su fecha límite y su semáforo de caducidad. Las rechazadas o bloqueadas nunca suman existencias.</li>
            <li><strong>Almacén.</strong> Los lotes se consumen, ajustan o transfieren con movimientos registrados (nunca por encima de lo disponible). Las alertas avisan de caducidades próximas y stocks mínimos.</li>
            <li><strong>Recetas y costes.</strong> Se definen las recetas maestras (con subrecetas si procede) y sus escandallos económicos, que se actualizan solos cuando cambian los precios de compra.</li>
            <li><strong>Planificación.</strong> En colectividades, los menús se valoran nutricionalmente y generan las órdenes de elaboración; en producción directa, las órdenes nacen de las recetas. Antes de ejecutar, el programa avisa de la disponibilidad real de stock (apto, reservado por otras órdenes y libre).</li>
            <li><strong>Elaboración.</strong> Al ejecutar una orden se descuentan las materias primas de lotes aptos: por defecto de forma automática (FEFO/FIFO), o eligiendo manualmente el lote de cada ingrediente viendo su cantidad disponible y su fecha de caducidad o consumo preferente (también escaneando el QR del lote). El lote del producto terminado se genera automáticamente desde la fecha real de elaboración en formato DDMMAA, y el producto entra en inventario con sus copias históricas de nutrición, coste y alérgenos.</li>
            <li><strong>Documentación y venta.</strong> Se generan la ficha técnica (PDF/Word) y la etiqueta alimentaria del producto. La venta se gestiona en «Ventas»: se registra el cliente, se crea el pedido (borrador → confirmado, editable mientras está en borrador) y el albarán de entrega, que descuenta automáticamente el stock del producto terminado. El albarán puede crearse desde el pedido confirmado (con las líneas pendientes precargadas) o con el botón «Nuevo albarán» de la cabecera; un pedido en borrador aún no puede generar albaranes y, si ya no queda nada pendiente, se indica «Sin pendiente de entregar». El pedido solo pasa a «enviado» cuando no queda nada pendiente; las entregas parciales mantienen el pendiente visible. Desde el albarán se emite la factura (base imponible, cuota de IVA y total por línea), que puede pagarse o anularse con motivo. Cancelar un albarán devuelve el stock automáticamente y libera lo pendiente del pedido. La cadena completa queda disponible en Trazabilidad, también desde el botón «Trazabilidad» de cada documento de venta.</li>
            <li><strong>Incidencias.</strong> Ante un problema sanitario, la trazabilidad simula la retirada (lotes, elaboraciones, productos y clientes alcanzados, valor en riesgo) y puede ejecutarla de forma guiada, bloqueando y retirando lo afectado con registro completo.</li>
            <li><strong>Cierre y control.</strong> Informes, revisión de alertas, consulta de auditoría y copia de seguridad actualizada (el panel avisa si la copia supera los 7 días).</li>
          </ol>
        </section>

        <section id="d-integridad" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">5. Reglas de integridad de los datos</h3>
          <p className="mt-3">El programa aplica siempre las siguientes reglas, que garantizan que el inventario y la documentación sean fiables:</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-muted text-left">
                  <th className="border p-2">Regla</th>
                  <th className="border p-2">Qué garantiza</th>
                </tr>
              </thead>
              <tbody>
                {REGLAS.map(([regla, garantia]) => (
                  <tr key={regla}>
                    <td className="border p-2 font-medium">{regla}</td>
                    <td className="border p-2">{garantia}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="d-trazabilidad" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">6. Trazabilidad y seguridad alimentaria</h3>
          <p className="mt-3">
            La trazabilidad reconstruye la cadena completa en ambos sentidos: hacia atrás (proveedor, documento de compra, recepción, materia prima y lote) y hacia adelante (movimientos, elaboraciones, productos terminados, documentos de venta —pedido, albarán y factura— y clientes). Las relaciones rotas o incompletas se señalan expresamente, para que ningún eslabón se dé por bueno sin evidencia. Desde cualquier documento de venta, el botón «Trazabilidad» muestra la cascada completa de ese documento (producto terminado → elaboración → lotes de materia prima consumidos → proveedor), y la búsqueda global también encuentra los documentos de venta por su número (PV-…, ALB-…, FAC-…).
          </p>
          <p className="mt-3">
            Cuando se detecta un lote problemático, el programa permite <strong>simular una retirada</strong> sin modificar nada: calcula los lotes derivados, las elaboraciones y productos terminados afectados, los clientes alcanzados, el stock y el valor en riesgo. Si se decide actuar, la <strong>retirada guiada</strong> bloquea sanitariamente los lotes, retira el stock y los productos terminados, y lo registra todo con motivo y responsable en movimientos y auditoría. Los clientes alcanzados deben notificarse fuera del sistema.
          </p>
          <p className="mt-3">
            El control de alérgenos trabaja con los 14 grupos del Anexo II del Reglamento (UE) 1169/2011 y cinco estados diferenciados por color: presente como ingrediente, posibles trazas, riesgo de contaminación cruzada identificado, ausencia documentada y sin declarar. La ausencia solo se afirma si todas las materias primas finales la declaran con fuente documental; en caso contrario el grupo figura como desconocido.
          </p>
        </section>

        <section id="d-nutricion" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">7. Nutrición, alérgenos y etiquetado</h3>
          <p className="mt-3">
            La valoración nutricional se construye desde la composición documentada de cada materia prima (ficha técnica del proveedor, etiquetado, análisis, base de datos o cálculo justificado), con su procedencia, fuente, fecha, versión y responsable de revisión. El cálculo de recetas y elaboraciones aplica los factores de conversión de energía del Anexo XIV y la equivalencia sal = sodio × 2,5 cuando procede, sin convertir entre gramos y mililitros sin densidad documentada y redondeando solo en la presentación.
          </p>
          <p className="mt-3">
            Las recetas maestras admiten <strong>subrecetas</strong> (una salsa dentro de un plato, por ejemplo): la nutrición, el coste y los alérgenos se derivan siempre de las materias primas finales, nunca se duplican en la receta padre, y las referencias circulares se bloquean. Cada guardado crea una nueva versión con su historial.
          </p>
          <p className="mt-3">
            El etiquetado genera la etiqueta alimentaria desde la elaboración histórica (prioritaria) o desde la receta maestra, con los ingredientes ordenados por peso y los alérgenos destacados, la declaración cuantitativa, la cantidad neta, la fecha, el lote, la conservación y la tabla nutricional en el orden y formato del Anexo XV del Reglamento (UE) 1169/2011, distinguiendo la información obligatoria de la voluntaria e identificando los datos que faltan y las excepciones aplicables. La ficha técnica, en PDF y Word, distingue en cada bloque qué datos son manuales y cuáles calculados, y enlaza con la receta, el escandallo, las materias primas, los documentos y la trazabilidad.
          </p>
          <p className="mt-3 flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>Ni las fichas ni las etiquetas generadas se presentan como legalmente validadas: requieren siempre la revisión del responsable técnico antes de su uso.</span>
          </p>
        </section>

        <section id="d-economia" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">8. Economía: escandallos, rentabilidad y ventas</h3>
          <p className="mt-3">
            El escandallo económico calcula automáticamente el coste completo de cada receta: materias primas (incluidas las subrecetas, sin duplicar), la parte imputable a mermas, la mano de obra, la energía, los envases y otros costes directos e indirectos, con el coste por kilogramo, por unidad y por ración.
          </p>
          <p className="mt-3">
            El precio de cada materia prima puede obtenerse por cuatro métodos identificables en cada línea: coste real del lote de compra (FEFO), último precio de compra, coste medio ponderado de las recepciones aprobadas o precio de ficha. Si un ingrediente no tiene precio por el método elegido ni precio de ficha, su coste queda sin calcular y el escandallo se marca incompleto: nunca se inventan precios.
          </p>
          <p className="mt-3">
            Con el precio de venta se calculan el precio con IVA, el importe del impuesto, el beneficio estimado (sin IVA), el margen sobre ventas (beneficio ÷ ingreso sin IVA), el recargo sobre costes (beneficio ÷ coste total) y la rentabilidad. El escandallo vigente se actualiza solo cuando cambian los precios; el de cada elaboración queda guardado como copia histórica inmutable.
          </p>
          <p className="mt-3">
            El módulo de <strong>ventas</strong> cierra el ciclo económico: los clientes se registran una sola vez por empresa y se reutilizan en pedidos, albaranes y facturas. Cada pedido admite varias líneas (producto terminado, cantidad, precio unitario, IVA y descuento), con autocompletado de nombre, lote y unidad desde el producto. El albarán descuenta el stock y genera el movimiento de salida por venta; la factura calcula por línea el importe, la cuota de IVA y el total, y suma la base imponible y la cuota del documento. El resumen de ventas muestra los totales por estado y la facturación emitida y pagada.
          </p>
        </section>

        <section id="d-datos" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">9. Datos, copias de seguridad y continuidad</h3>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li><strong>Almacenamiento local.</strong> Los datos residen en la base de datos del navegador (IndexedDB) del dispositivo. Funcionan sin conexión y no se envían a ningún servidor.</li>
            <li><strong>Copias de seguridad manuales.</strong> Desde «Seguridad y copias de respaldo» se genera una copia completa descargable y se restaura con confirmación reforzada. El panel avisa cuando la copia está atrasada (más de 7 días o sin registrar).</li>
            <li><strong>Actualizaciones seguras.</strong> Las nuevas versiones de la aplicación se instalan sin borrar ni reinicializar los datos locales; la base de datos solo añade lo que falte.</li>
            <li><strong>Migración desde la versión anterior.</strong> Los datos guardados en la versión antigua (localStorage) se importan a IndexedDB con copia previa descargable y verificación de conteos, sin duplicados.</li>
            <li><strong>Pruebas sin riesgo.</strong> La batería de validaciones trabaja sobre una empresa ficticia aislada («PRUEBA-FICTICIA») que se elimina por completo al finalizar; nunca escribe datos ficticios en los registros reales.</li>
          </ul>
          <p className="mt-3 flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>Si se borran los datos del sitio en el navegador, la información local se pierde. Por eso son esenciales las copias de seguridad periódicas guardadas fuera del navegador.</span>
          </p>
        </section>

        <section id="d-limites" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">10. Límites y responsabilidades</h3>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li><strong>Apoyo, no certificación.</strong> SAREGA organiza y calcula la información registrada, pero no certifica por sí solo el cumplimiento legal ni sanitario. Los informes describen los datos; la conformidad la determina el responsable técnico.</li>
            <li><strong>Revisión técnica obligatoria.</strong> Fichas técnicas, etiquetas, criterios microbiológicos, vidas útiles y objetivos nutricionales de menús exigen criterios y fuentes documentados por personas cualificadas. El programa nunca los inventa.</li>
            <li><strong>Un solo dispositivo.</strong> La aplicación es local y monousuario: no hay sincronización entre equipos ni control de acceso por roles. Si un equipo de varias personas necesita trabajar a la vez, haría falta una evolución a la nube, que hoy no forma parte del programa.</li>
            <li><strong>La auditoría es local.</strong> El registro de auditoría conserva el historial con motivo y responsable declarado, pero no es un sistema inalterable ni una autenticación segura de identidad.</li>
            <li><strong>Notificaciones externas.</strong> En una retirada, el aviso a clientes y autoridades se realiza fuera del sistema; el programa aporta el alcance completo y el registro de lo actuado.</li>
            <li><strong>Gestión comercial interna.</strong> El módulo de ventas (clientes, pedidos, albaranes y facturas) es un apoyo de gestión interna: no es un programa de facturación certificado, no genera ficheros para la AEAT ni sustituye la contabilidad oficial. La numeración y los cálculos de IVA son los registrados por el usuario.</li>
          </ul>
        </section>

        <section id="d-puesta" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">11. Puesta en marcha (lista de comprobación)</h3>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5">
            <li>Crear la empresa y al menos un establecimiento en «Empresas y establecimientos».</li>
            <li>Registrar los proveedores y su estado de homologación.</li>
            <li>Crear el catálogo de materias primas con unidades, stocks mínimos y, cuando se disponga de documentación, alérgenos y nutrición. Si ya tienes un Excel, impórtalo con «Importar Excel/CSV» (descarga antes la plantilla) y completa después lo que falte.</li>
            <li>Registrar las entradas de mercancías y aceptar solo las correctas, para que los lotes entren en inventario.</li>
            <li>Definir las recetas maestras y sus escandallos (método de precio y costes de elaboración).</li>
            <li>Completar los datos manuales de las fichas técnicas con el responsable técnico.</li>
            <li>Planificar los menús de colectividades si procede, con sus objetivos nutricionales y su fuente.</li>
            <li>Registrar los clientes de venta en «Ventas» antes de crear el primer pedido.</li>
            <li>Generar una copia de seguridad inicial y guardarla en un lugar seguro.</li>
            <li>Ejecutar la batería de «Pruebas y validaciones» para comprobar el funcionamiento con datos ficticios.</li>
            <li>Revisar el manual de usuario (sección «Ayuda») ante cualquier duda de uso.</li>
          </ol>
        </section>

        <section id="d-faq" className="scroll-mt-24">
          <h3 className="border-b-2 border-primary pb-1 text-xl font-bold text-primary">12. Preguntas frecuentes</h3>
          <dl className="mt-3 space-y-3">
            <div>
              <dt className="font-semibold">¿Necesita conexión a internet?</dt>
              <dd className="text-muted-foreground">No. Una vez instalada como PWA, funciona sin conexión. Solo la primera carga y las actualizaciones requieren red.</dd>
            </div>
            <div>
              <dt className="font-semibold">¿Se sincroniza entre dispositivos?</dt>
              <dd className="text-muted-foreground">No. Los datos viven en un único navegador. Para trasladarlos se usa la copia de seguridad manual de «Seguridad y copias de respaldo».</dd>
            </div>
            <div>
              <dt className="font-semibold">¿Las actualizaciones borran mis datos?</dt>
              <dd className="text-muted-foreground">No. Las actualizaciones conservan intacta la base de datos local; solo añaden lo que falte.</dd>
            </div>
            <div>
              <dt className="font-semibold">¿Puedo trabajar con varias empresas o establecimientos?</dt>
              <dd className="text-muted-foreground">Sí. El selector de la barra superior cambia el ámbito de trabajo y filtra panel, listados y buscador.</dd>
            </div>
            <div>
              <dt className="font-semibold">¿El programa garantiza el cumplimiento legal de etiquetas y fichas?</dt>
              <dd className="text-muted-foreground">No. Genera la documentación desde los datos registrados y señala lo que falta, pero la validación legal y técnica corresponde siempre al responsable cualificado.</dd>
            </div>
            <div>
              <dt className="font-semibold">¿Qué ocurre si borro los datos del navegador?</dt>
              <dd className="text-muted-foreground">La información local se pierde. Por eso deben hacerse copias de seguridad periódicas y conservarlas fuera del navegador.</dd>
            </div>
            <div>
              <dt className="font-semibold">¿El módulo de ventas sustituye a un programa de facturación?</dt>
              <dd className="text-muted-foreground">No. Es un apoyo de gestión interna (clientes, pedidos, albaranes y facturas con sus cálculos de IVA) pensado para cerrar el ciclo del producto terminado y su trazabilidad. No está certificado ni genera ficheros para la AEAT; la facturación oficial y la contabilidad deben llevarse con el programa correspondiente.</dd>
            </div>
            <div>
              <dt className="font-semibold">¿Puedo importar mi Excel de materias primas?</dt>
              <dd className="text-muted-foreground">Sí. En «Materias primas», el botón «Importar Excel/CSV» lee tu archivo (.xlsx, .xls o .csv) y muestra una vista previa antes de aplicar nada. Cada fila se identifica por código interno, EAN o nombre exacto: si la materia prima ya existe, solo se rellenan los campos con valor y las celdas vacías conservan el valor actual; si no existe, se crea una nueva. Descarga la «Plantilla CSV» para ver las columnas admitidas.</dd>
            </div>
            <div>
              <dt className="font-semibold">¿Cómo elijo de qué lote sale cada ingrediente al elaborar?</dt>
              <dd className="text-muted-foreground">Al ejecutar una orden, marca «Elegir los lotes manualmente»: cada ingrediente muestra sus lotes con la cantidad disponible y la fecha de caducidad o consumo preferente, y la selección viene precargada con la propuesta automática FEFO/FIFO. Los lotes no aptos aparecen deshabilitados con el motivo. El lote del producto terminado se genera solo desde la fecha de elaboración (DDMMAA).</dd>
            </div>
            <div>
              <dt className="font-semibold">¿Qué pasa con el stock si cancelo un albarán?</dt>
              <dd className="text-muted-foreground">El stock descontado al emitir el albarán se devuelve automáticamente al producto terminado, con un movimiento compensatorio registrado, y el pedido recupera la cantidad pendiente. Un albarán ya entregado no puede cancelarse.</dd>
            </div>
          </dl>
        </section>

        <footer className="border-t pt-4 text-sm text-muted-foreground">
          <p>
            {NOMBRE_APP} · Versión {VERSION_APP}. Documento generado desde la propia aplicación ({hoy}). Los datos se almacenan localmente en este navegador; haz copias de respaldo periódicas desde «Seguridad y copias de respaldo». Para el uso diario paso a paso, consulta el <Link className="text-primary underline-offset-2 hover:underline" to="/ayuda">Manual de usuario</Link>.
          </p>
        </footer>
      </article>
    </div>
  );
}
