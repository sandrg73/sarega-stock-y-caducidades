'use client';

import { useState, useEffect, useMemo } from 'react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import {
  AlertTriangle, CheckCircle, AlertCircle, Clock, Download, RefreshCw,
  Box, Calendar, Package, Truck, Plus, Info, Settings2, ClipboardCheck
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { alertaService, exportToCSV } from '@/lib/services';
import type { AlertaDeLote as AlertaLote, TabAlerta as TabType } from '@/lib/services/alertaService';
import { CONFIG_SEMAFORO_DEFECTO, SEMAFORO_LABEL, motivoCaducidadTexto } from '@/lib/semaforoCaducidades';
import type { ConfigSemaforo, NivelSemaforo } from '@/lib/semaforoCaducidades';

const TABS: { id: TabType; label: string; icon: React.ReactNode; color: string }[] = [
  { id: 'all', label: 'Todas', icon: <AlertTriangle className="h-4 w-4" />, color: 'text-primary' },
  { id: 'rojo', label: 'Rojo', icon: <AlertCircle className="h-4 w-4" />, color: 'text-red-500' },
  { id: 'naranja', label: 'Naranja', icon: <Clock className="h-4 w-4" />, color: 'text-orange-500' },
  { id: 'amarillo', label: 'Amarillo', icon: <Clock className="h-4 w-4" />, color: 'text-yellow-500' },
  { id: 'verde', label: 'Verde', icon: <CheckCircle className="h-4 w-4" />, color: 'text-green-500' },
  { id: 'gris', label: 'Gris', icon: <Box className="h-4 w-4" />, color: 'text-gray-500' },
  { id: 'caducados', label: 'Caducados', icon: <AlertCircle className="h-4 w-4" />, color: 'text-red-700' },
];

const NIVEL_BADGE: Record<NivelSemaforo, string> = {
  rojo: 'bg-red-100 text-red-700',
  naranja: 'bg-orange-100 text-orange-700',
  amarillo: 'bg-yellow-100 text-yellow-700',
  verde: 'bg-green-100 text-green-700',
  gris: 'bg-gray-100 text-gray-700',
};

const NIVEL_TEXTO: Record<NivelSemaforo, string> = {
  rojo: 'bg-red-600',
  naranja: 'text-orange-600',
  amarillo: 'text-yellow-600',
  verde: 'text-green-600',
  gris: 'text-gray-500',
};

const NIVEL_FONDO: Record<NivelSemaforo, string> = {
  rojo: 'bg-red-50 border-red-200',
  naranja: 'bg-orange-50 border-orange-200',
  amarillo: 'bg-yellow-50 border-yellow-200',
  verde: 'bg-green-50 border-green-200',
  gris: 'bg-gray-50 border-gray-200',
};

const NIVEL_ICONO_BG: Record<NivelSemaforo, string> = {
  rojo: 'bg-red-100 text-red-600',
  naranja: 'bg-orange-100 text-orange-600',
  amarillo: 'bg-yellow-100 text-yellow-600',
  verde: 'bg-green-100 text-green-600',
  gris: 'bg-gray-100 text-gray-500',
};

export default function Alertas() {
  const [alertasLotes, setAlertasLotes] = useState<AlertaLote[]>([]);
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' }>({ key: 'fechaCaducidad', direction: 'asc' });
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<ConfigSemaforo>(CONFIG_SEMAFORO_DEFECTO);
  const [mostrarConfig, setMostrarConfig] = useState(false);
  const [guardandoConfig, setGuardandoConfig] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [data, cfg] = await Promise.all([alertaService.getAllAlertas(), alertaService.getConfigSemaforo()]);
      setAlertasLotes(data);
      setConfig(cfg);
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudieron cargar las alertas.',
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  };

  const guardarConfig = async () => {
    setGuardandoConfig(true);
    try {
      const guardada = await alertaService.guardarConfigSemaforo(config);
      setConfig(guardada);
      setMostrarConfig(false);
      toast({ title: 'Configuración guardada', description: 'Los días de anticipación del semáforo se han actualizado.' });
      await loadData();
    } catch (e) {
      toast({ title: 'No se pudo guardar', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally {
      setGuardandoConfig(false);
    }
  };

  const filteredAlertas = useMemo(() => {
    switch (activeTab) {
      case 'rojo':
        return alertasLotes.filter(a => a.nivelAlerta === 'rojo' && !a.evaluacion.caducidadSuperada && !a.evaluacion.limiteAperturaSuperado && !a.evaluacion.consumoPreferentePendienteEvaluacion);
      case 'naranja':
        return alertasLotes.filter(a => a.nivelAlerta === 'naranja');
      case 'amarillo':
        return alertasLotes.filter(a => a.nivelAlerta === 'amarillo');
      case 'verde':
        return alertasLotes.filter(a => a.nivelAlerta === 'verde');
      case 'gris':
        return alertasLotes.filter(a => a.nivelAlerta === 'gris');
      case 'caducados':
        return alertasLotes.filter(a => a.evaluacion.caducidadSuperada || a.evaluacion.limiteAperturaSuperado || a.evaluacion.consumoPreferentePendienteEvaluacion);
      default:
        return alertasLotes;
    }
  }, [alertasLotes, activeTab]);

  const sortedAlertas = useMemo(() => {
    const valor = (alerta: AlertaLote) => {
      if (sortConfig.key === 'materiaPrimaId') return alerta.materiaPrimaNombre;
      if (sortConfig.key === 'proveedorId') return alerta.proveedorNombre;
      return alerta[sortConfig.key as keyof AlertaLote];
    };
    return [...filteredAlertas].sort((a, b) => {
      const x = valor(a), y = valor(b);
      const orden = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'es');
      return sortConfig.direction === 'asc' ? orden : -orden;
    });
  }, [filteredAlertas, sortConfig]);

  const tabCounts = useMemo(() => {
    return {
      all: alertasLotes.length,
      rojo: alertasLotes.filter(a => a.nivelAlerta === 'rojo' && !a.evaluacion.caducidadSuperada && !a.evaluacion.limiteAperturaSuperado && !a.evaluacion.consumoPreferentePendienteEvaluacion).length,
      naranja: alertasLotes.filter(a => a.nivelAlerta === 'naranja').length,
      amarillo: alertasLotes.filter(a => a.nivelAlerta === 'amarillo').length,
      verde: alertasLotes.filter(a => a.nivelAlerta === 'verde').length,
      gris: alertasLotes.filter(a => a.nivelAlerta === 'gris').length,
      caducados: alertasLotes.filter(a => a.evaluacion.caducidadSuperada || a.evaluacion.limiteAperturaSuperado || a.evaluacion.consumoPreferentePendienteEvaluacion).length,
    };
  }, [alertasLotes]);

  const handleExportCSV = () => {
    const dataToExport = sortedAlertas.map(a => ({
      'Nº Lote': a.numeroLote,
      'Materia Prima': a.materiaPrimaNombre,
      Proveedor: a.proveedorNombre,
      Entrada: format(parseISO(a.fechaEntrada), 'dd/MM/yyyy', { locale: es }),
      Caducidad: format(parseISO(a.fechaCaducidad), 'dd/MM/yyyy', { locale: es }),
      'Tipo de fecha': a.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Caducidad',
      Apertura: a.fechaApertura ? format(parseISO(a.fechaApertura), 'dd/MM/yyyy', { locale: es }) : '',
      'Límite tras apertura': a.fechaLimiteTrasApertura ? format(parseISO(a.fechaLimiteTrasApertura), 'dd/MM/yyyy', { locale: es }) : '',
      'Días Restantes': a.diasRestantes < 0 ? `Vencido hace ${Math.abs(a.diasRestantes)} días` : a.diasRestantes === 0 ? 'Hoy' : `${a.diasRestantes} días`,
      'Días tras apertura': a.diasTrasApertura === undefined ? '' : a.diasTrasApertura < 0 ? `Superado hace ${Math.abs(a.diasTrasApertura)} días` : `${a.diasTrasApertura} días`,
      'Nivel Semáforo': SEMAFORO_LABEL[a.nivelAlerta],
      Motivo: motivoCaducidadTexto(a.evaluacion),
      'Evaluación consumo preferente': a.evaluacionConsumoPreferente ? `${a.evaluacionConsumoPreferente.resultado} · ${a.evaluacionConsumoPreferente.responsable} · ${a.evaluacionConsumoPreferente.motivo}` : '',
      Estado: a.estado,
      Cantidad: `${a.cantidad} ${a.unidad || ''}`,
      Ubicación: /^\s*[=+@-]|^[\t\n\r]/.test(a.ubicacionVisible) ? `'${a.ubicacionVisible}` : a.ubicacionVisible,
      Notas: a.notas || '',
    }));
    exportToCSV(dataToExport, `alertas_${activeTab}`);
    toast({ title: 'Exportado', description: 'CSV descargado correctamente.' });
  };

  const renderAlertaCard = (alerta: AlertaLote) => {
    const ev = alerta.evaluacion;
    const nivel = alerta.nivelAlerta;
    const diasAbs = Math.abs(alerta.diasRestantes);
    const esPreferentePendiente = ev.consumoPreferentePendienteEvaluacion;

    return (
      <Card
        key={alerta.id}
        className={cn('hover:shadow-md transition-shadow', NIVEL_FONDO[nivel])}
      >
        <CardContent className="p-4">
          <div className="flex items-start gap-4">
            <div className={cn(
              'flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center',
              NIVEL_ICONO_BG[nivel]
            )}>
              {nivel === 'rojo' ? (
                <AlertCircle className="h-6 w-6" />
              ) : nivel === 'naranja' || nivel === 'amarillo' ? (
                <Clock className="h-6 w-6" />
              ) : nivel === 'verde' ? (
                <CheckCircle className="h-6 w-6" />
              ) : (
                <Box className="h-6 w-6" />
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-foreground truncate">{alerta.materiaPrimaNombre}</h3>
                <Badge className={cn('gap-1 font-medium', NIVEL_BADGE[nivel])}>
                  {motivoCaducidadTexto(ev).toUpperCase()}
                </Badge>
                <Badge variant="secondary" className="gap-1">
                  <Box className="h-3 w-3" />
                  {alerta.numeroLote}
                </Badge>
                {alerta.tipoFecha === 'consumo_preferente' && (
                  <Badge variant="outline" className="gap-1">
                    <ClipboardCheck className="h-3 w-3" />
                    Consumo preferente
                  </Badge>
                )}
              </div>

              <div className="mt-2 flex flex-wrap gap-4 text-sm text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Truck className="h-3.5 w-3.5" />
                  {alerta.proveedorNombre}
                </span>
                <span className="flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  {alerta.tipoFecha === 'consumo_preferente' ? 'Consumo preferente' : 'Caduca'}: {format(parseISO(alerta.fechaCaducidad), 'dd/MM/yyyy', { locale: es })}
                </span>
                {alerta.fechaApertura && (
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    Apertura: {format(parseISO(alerta.fechaApertura), 'dd/MM/yyyy', { locale: es })}
                    {alerta.fechaLimiteTrasApertura && ` · Límite: ${format(parseISO(alerta.fechaLimiteTrasApertura), 'dd/MM/yyyy', { locale: es })}`}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Package className="h-3.5 w-3.5" />
                  {alerta.cantidad} {alerta.unidad || ''}
                </span>
                {alerta.ubicacionVisible && (
                  <span className="flex items-center gap-1">
                    <Box className="h-3.5 w-3.5" />
                    {alerta.ubicacionVisible}
                  </span>
                )}
              </div>

              {esPreferentePendiente && (
                <p className="mt-2 rounded-lg bg-yellow-100 p-2 text-sm text-yellow-900">
                  Consumo preferente superado: se requiere una evaluación documentada antes de autorizar su utilización. Regístrala en la ficha del lote.
                </p>
              )}
              {ev.caducidadSuperada && (
                <p className="mt-2 rounded-lg bg-red-100 p-2 text-sm text-red-800">
                  Producto caducado: su utilización está bloqueada automáticamente. Retíralo del almacén.
                </p>
              )}
              {ev.limiteAperturaSuperado && (
                <p className="mt-2 rounded-lg bg-red-100 p-2 text-sm text-red-800">
                  Límite de utilización tras apertura superado: su utilización está bloqueada automáticamente.
                </p>
              )}

              {alerta.notas && (
                <p className="mt-2 text-sm text-muted-foreground italic">{alerta.notas}</p>
              )}
            </div>

            <div className="flex-shrink-0 w-48 text-right">
              <div className={cn('text-2xl font-bold', NIVEL_TEXTO[nivel])}>
                {alerta.diasRestantes < 0 ? (
                  <>
                    +{diasAbs}d
                    <span className="block text-xs font-normal mt-1">vencido</span>
                  </>
                ) : alerta.diasRestantes === 0 ? (
                  <>
                    HOY
                    <span className="block text-xs font-normal mt-1">vence</span>
                  </>
                ) : (
                  <>
                    {alerta.diasRestantes}d
                    <span className="block text-xs font-normal mt-1">restantes</span>
                  </>
                )}
              </div>

              {alerta.diasTrasApertura !== undefined && (
                <p className={cn('mt-1 text-xs', alerta.diasTrasApertura < 0 ? 'text-red-600 font-medium' : 'text-muted-foreground')}>
                  Tras apertura: {alerta.diasTrasApertura < 0 ? `superado hace ${Math.abs(alerta.diasTrasApertura)}d` : `${alerta.diasTrasApertura}d`}
                </p>
              )}

              {!ev.caducidadSuperada && alerta.diasRestantes >= 0 && alerta.diasRestantes <= 30 && (
                <div className="mt-2">
                  <Progress
                    value={Math.max(0, Math.min(100, 100 - (alerta.diasRestantes / 30) * 100))}
                    className={cn('h-1.5',
                      nivel === 'rojo' && 'bg-red-500',
                      nivel === 'naranja' && 'bg-orange-500',
                      nivel === 'amarillo' && 'bg-yellow-500',
                      nivel === 'verde' && 'bg-green-500'
                    )}
                  />
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    );
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <Card><CardContent className="h-24 bg-muted/50" /></Card>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1,2,3,4,5,6].map(i => (
            <Card key={i}><CardContent className="h-48 bg-muted/50" /></Card>
          ))}
        </div>
      </div>
    );
  }

  if (alertasLotes.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <AlertTriangle className="h-6 w-6 text-primary" />
              SAREGA STOCKS Y CADUCIDADES
            </h1>
            <p className="text-muted-foreground mt-1">
              Semáforo inteligente de control de caducidades
            </p>
          </div>
        </div>
        <Card className="text-center py-12">
          <CardContent>
            <div className="flex flex-col items-center gap-4">
              <CheckCircle className="h-16 w-16 text-green-400" />
              <h3 className="text-lg font-medium text-foreground">¡Todo bajo control!</h3>
              <p className="text-muted-foreground">
                No hay lotes registrados. Empieza añadiendo tus primeros lotes.
              </p>
              <Button asChild className="mt-4">
                <a href="/lotes">
                  <Plus className="h-4 w-4 mr-2" /> Ir a Lotes
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <AlertTriangle className="h-6 w-6 text-primary" />
            SAREGA STOCKS Y CADUCIDADES
          </h1>
          <p className="text-muted-foreground mt-1">
            Semáforo de control: 🔴 Urgente (≤{config.diasRojo}d) · 🟠 Próximo a vencer (≤{config.diasNaranja}d) · 🟡 Seguimiento (≤{config.diasAmarillo}d) · 🟢 Dentro de plazo · ⚪ Agotado/retirado
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setMostrarConfig(v => !v)}>
            <Settings2 className="h-4 w-4 mr-2" /> Anticipación
          </Button>
          <Button variant="outline" onClick={loadData}>
            <RefreshCw className="h-4 w-4 mr-2" /> Actualizar
          </Button>
          <Button variant="outline" onClick={handleExportCSV} disabled={sortedAlertas.length === 0}>
            <Download className="h-4 w-4 mr-2" /> Exportar CSV
          </Button>
        </div>
      </div>

      {mostrarConfig && (
        <Card className="border-primary/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="h-5 w-5" />
              Días de anticipación del semáforo
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="space-y-1 text-sm font-medium">
                <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-red-500" /> Rojo · urgente (días)</span>
                <Input className="rounded-xl" type="number" min="0" step="1" value={config.diasRojo} onChange={e => setConfig(c => ({ ...c, diasRojo: Number(e.target.value) }))} />
              </label>
              <label className="space-y-1 text-sm font-medium">
                <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-orange-500" /> Naranja · próximo a vencer (días)</span>
                <Input className="rounded-xl" type="number" min="0" step="1" value={config.diasNaranja} onChange={e => setConfig(c => ({ ...c, diasNaranja: Number(e.target.value) }))} />
              </label>
              <label className="space-y-1 text-sm font-medium">
                <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-yellow-500" /> Amarillo · seguimiento (días)</span>
                <Input className="rounded-xl" type="number" min="0" step="1" value={config.diasAmarillo} onChange={e => setConfig(c => ({ ...c, diasAmarillo: Number(e.target.value) }))} />
              </label>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Los umbrales se aplican a los días de calendario restantes hasta la fecha de vencimiento y hasta el límite tras apertura (el más restrictivo manda). La configuración se guarda por empresa.
            </p>
            <div className="mt-4 flex gap-2">
              <Button onClick={guardarConfig} disabled={guardandoConfig}>{guardandoConfig ? 'Guardando…' : 'Guardar configuración'}</Button>
              <Button variant="ghost" onClick={() => setMostrarConfig(false)}>Cancelar</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-4 lg:grid-cols-7">
        {TABS.map(tab => (
          <Card key={tab.id} className={cn(
            'cursor-pointer transition-all hover:shadow-md',
            activeTab === tab.id && 'ring-2 ring-primary'
          )} onClick={() => setActiveTab(tab.id)}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">{tab.label}</p>
                  <p className="text-3xl font-bold text-foreground">{tabCounts[tab.id]}</p>
                </div>
                <div className={cn('p-3 rounded-xl',
                  tab.id === 'rojo' && 'bg-red-100',
                  tab.id === 'naranja' && 'bg-orange-100',
                  tab.id === 'amarillo' && 'bg-yellow-100',
                  tab.id === 'verde' && 'bg-green-100',
                  tab.id === 'gris' && 'bg-gray-100',
                  tab.id === 'caducados' && 'bg-red-100',
                  tab.id === 'all' && 'bg-primary/10'
                )}>
                  <span className={cn('text-2xl', tab.color)}>{tab.icon}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs value={activeTab} onValueChange={value => { const tab = TABS.find(t => t.id === value); if (tab) setActiveTab(tab.id); }} className="w-full">
        <TabsList className="grid w-full grid-cols-7">
          {TABS.map(tab => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              className={cn('gap-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground',
                tab.id === 'rojo' && 'text-red-600',
                tab.id === 'naranja' && 'text-orange-600',
                tab.id === 'amarillo' && 'text-yellow-600',
                tab.id === 'verde' && 'text-green-600',
                tab.id === 'gris' && 'text-gray-600',
                tab.id === 'caducados' && 'text-red-700'
              )}
            >
              {tab.icon}
              <span className="hidden sm:inline">{tab.label}</span>
              <Badge
                variant="secondary"
                className={cn('ml-auto',
                  tab.id === 'rojo' && 'bg-red-100 text-red-700',
                  tab.id === 'naranja' && 'bg-orange-100 text-orange-700',
                  tab.id === 'amarillo' && 'bg-yellow-100 text-yellow-700',
                  tab.id === 'verde' && 'bg-green-100 text-green-700',
                  tab.id === 'gris' && 'bg-gray-100 text-gray-700',
                  tab.id === 'caducados' && 'bg-red-100 text-red-700'
                )}
              >
                {tabCounts[tab.id]}
              </Badge>
            </TabsTrigger>
          ))}
        </TabsList>

        {TABS.map(tab => (
          <TabsContent key={tab.id} value={tab.id} className="mt-4">
            {sortedAlertas.length === 0 ? (
              <Card className="text-center py-12 border-dashed">
                <CardContent>
                  <div className="flex flex-col items-center gap-3">
                    {tab.icon}
                    <h3 className="text-lg font-medium text-foreground">
                      {tab.id === 'all' ? 'No hay lotes registrados' : `No hay alertas ${tab.label.toLowerCase()}`}
                    </h3>
                    <p className="text-muted-foreground">
                      {tab.id === 'all'
                        ? 'Empieza añadiendo tus primeros lotes en la sección Lotes'
                        : '¡Excelente! Todo está en orden en esta categoría.'}
                    </p>
                    {tab.id === 'all' && (
                      <Button asChild className="mt-4">
                        <a href="/lotes">
                          <Plus className="h-4 w-4 mr-2" /> Ir a Lotes
                        </a>
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {sortedAlertas.map(renderAlertaCard)}
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="h-5 w-5" />
            Leyenda del Semáforo
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="p-3 rounded-lg flex items-center gap-3 bg-red-50 border border-red-200">
              <div className="w-4 h-4 rounded-full bg-red-500" />
              <div>
                <p className="font-medium text-red-700">🔴 Rojo · urgente</p>
                <p className="text-sm text-red-600">Caducado, límite tras apertura superado, consumo preferente pendiente de evaluación o ≤{config.diasRojo} días. Actuación inmediata.</p>
              </div>
            </div>
            <div className="p-3 rounded-lg flex items-center gap-3 bg-orange-50 border border-orange-200">
              <div className="w-4 h-4 rounded-full bg-orange-500" />
              <div>
                <p className="font-medium text-orange-700">🟠 Naranja · próximo a vencer</p>
                <p className="text-sm text-orange-600">≤{config.diasNaranja} días restantes. Priorizar su consumo.</p>
              </div>
            </div>
            <div className="p-3 rounded-lg flex items-center gap-3 bg-yellow-50 border border-yellow-200">
              <div className="w-4 h-4 rounded-full bg-yellow-500" />
              <div>
                <p className="font-medium text-yellow-700">🟡 Amarillo · seguimiento</p>
                <p className="text-sm text-yellow-600">≤{config.diasAmarillo} días restantes. Vigilar y planificar.</p>
              </div>
            </div>
            <div className="p-3 rounded-lg flex items-center gap-3 bg-green-50 border border-green-200">
              <div className="w-4 h-4 rounded-full bg-green-500" />
              <div>
                <p className="font-medium text-green-700">🟢 Verde · dentro de plazo</p>
                <p className="text-sm text-green-600">Más de {config.diasAmarillo} días. Sin riesgo inmediato.</p>
              </div>
            </div>
            <div className="p-3 rounded-lg flex items-center gap-3 bg-gray-100 border border-gray-200">
              <div className="w-4 h-4 rounded-full bg-gray-400" />
              <div>
                <p className="font-medium text-gray-700">⚪ Gris · agotado/retirado</p>
                <p className="text-sm text-gray-600">Sin existencias, retirado o inactivo.</p>
              </div>
            </div>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Los días restantes se calculan por fechas de calendario, sin horas ni zonas horarias. La fecha de caducidad superada bloquea automáticamente la utilización; el consumo preferente superado exige una evaluación documentada en la ficha del lote antes de autorizar su uso.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
