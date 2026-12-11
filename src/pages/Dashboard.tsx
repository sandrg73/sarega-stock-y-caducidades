'use client';

import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Truck,
  Package,
  Box,
  AlertTriangle,
  CheckCircle,
  AlertCircle,
  Clock,
  ArrowUpRight,
  RefreshCw,
  BarChart2,
  Plus,
  Package2
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  getProveedores,
  getMateriasPrimas,
  getLotes,
  initializeDummyData,
  type Lote,
  type MateriaPrima,
  type DashboardStats,
  DIAS_ALERTA_AMARILLO,
  DIAS_ALERTA_ROJO,
  ALERTA_COLORES,
  type AlertaNivel
} from '@/lib/storage';

function StatCard({ 
  title, 
  value, 
  icon: Icon, 
  color, 
  trend,
  href 
}: { 
  title: string; 
  value: string | number; 
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  trend?: { value: number; label: string };
  href?: string;
}) {
  return (
    <Card className="hover:shadow-md transition-shadow cursor-pointer" onClick={() => { if (href) window.location.href = href; }}>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground flex items-center justify-between">
          <span>{title}</span>
          <Icon className={cn("h-5 w-5", color)} aria-hidden="true" />
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-bold text-foreground">{value}</div>
        {trend && (
          <div className="flex items-center gap-1 mt-2 text-sm">
            <span className={cn(
              'font-medium',
              trend.value >= 0 ? 'text-green-600' : 'text-red-600'
            )}>
              {trend.value >= 0 ? '+' : ''}{trend.value}% 
            </span>
            <span className="text-muted-foreground">{trend.label}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AlertBadge({ nivel, count }: { nivel: AlertaNivel; count: number }) {
  const styles = ALERTA_COLORES[nivel];
  const labels: Record<AlertaNivel, string> = {
    verde: 'Normal (>7 días)',
    amarillo: 'Próximo (2-7 días)',
    rojo: 'Urgente (<2 días)',
  };
  
  return (
    <div className={cn(
      'flex items-center gap-2 p-3 rounded-lg border',
      styles.bg, styles.text, styles.border
    )}>
      <div className={cn('w-3 h-3 rounded-full', 
        nivel === 'verde' && 'bg-green-500',
        nivel === 'amarillo' && 'bg-yellow-500',
        nivel === 'rojo' && 'bg-red-500'
      )} />
      <div className="flex-1 min-w-0">
        <p className="font-medium truncate">{labels[nivel]}</p>
        <p className="text-sm opacity-80">{count} lotes</p>
      </div>
      <Badge className={cn('font-semibold', 
        nivel === 'verde' && 'bg-green-100 text-green-700',
        nivel === 'amarillo' && 'bg-yellow-100 text-yellow-700',
        nivel === 'rojo' && 'bg-red-100 text-red-700'
      )}>
        {count}
      </Badge>
    </div>
  );
}

function RecentLotesTable({ lotes, materiasPrimas }: { lotes: Lote[]; materiasPrimas: MateriaPrima[] }) {
  const getEstadoBadge = (estado: Lote['estado']) => {
    const configs = {
      disponible: { bg: 'bg-green-100', text: 'text-green-700', icon: CheckCircle },
      alerta: { bg: 'bg-yellow-100', text: 'text-yellow-700', icon: AlertTriangle },
      caducado: { bg: 'bg-red-100', text: 'text-red-700', icon: AlertCircle },
      consumido: { bg: 'bg-gray-100', text: 'text-gray-700', icon: Clock },
    };
    const config = configs[estado];
    const Icon = config.icon;
    return (
      <Badge className={cn('gap-1', config.bg, config.text)}>
        <Icon className="h-3 w-3" />
        {estado.charAt(0).toUpperCase() + estado.slice(1)}
      </Badge>
    );
  };

  const getMateriaNombre = (id: string) => materiasPrimas.find(m => m.id === id)?.nombre || 'Desconocida';

  const getDiasRestantes = (fechaCaducidad: string) => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const caducidad = new Date(fechaCaducidad);
    caducidad.setHours(0, 0, 0, 0);
    const diff = Math.ceil((caducidad.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
    return diff;
  };

  const getAlertaNivel = (dias: number): AlertaNivel => {
    if (dias < 0) return 'rojo';
    if (dias <= DIAS_ALERTA_ROJO) return 'rojo';
    if (dias <= DIAS_ALERTA_AMARILLO) return 'amarillo';
    return 'verde';
  };

  return (
    <div className="rounded-lg border border-border overflow-hidden">
      <table className="w-full">
        <thead className="bg-muted/50">
          <tr>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Lote</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Producto</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Caducidad</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Días</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Estado</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Cant.</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {lotes.slice(0, 5).map((lote) => {
            const dias = getDiasRestantes(lote.fechaCaducidad);
            const nivel = getAlertaNivel(dias);
            const styles = ALERTA_COLORES[nivel];
            return (
              <tr key={lote.id} className={cn('hover:bg-muted/30 transition-colors',
                lote.estado === 'caducado' && 'bg-red-50',
                lote.estado === 'alerta' && 'bg-yellow-50'
              )}>
                <td className="px-4 py-3 text-sm font-medium text-foreground">{lote.numeroLote}</td>
                <td className="px-4 py-3 text-sm text-muted-foreground max-w-xs truncate">
                  {getMateriaNombre(lote.materiaPrimaId)}
                </td>
                <td className="px-4 py-3 text-sm text-foreground">
                  {format(new Date(lote.fechaCaducidad), 'dd/MM/yyyy', { locale: es })}
                </td>
                <td className={cn('px-4 py-3 text-sm font-medium', styles.text)}>
                  {dias < 0 ? `${Math.abs(dias)} días vencido` : dias === 0 ? 'Hoy' : `${dias} días`}
                </td>
                <td className="px-4 py-3">{getEstadoBadge(lote.estado)}</td>
                <td className="px-4 py-3 text-sm text-foreground">{lote.cantidad} {lote.unidad}</td>
              </tr>
            );
          })}
          {lotes.length === 0 && (
            <tr>
              <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                No hay lotes registrados
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats>({
    totalProveedores: 0,
    totalMateriasPrimas: 0,
    totalLotes: 0,
    lotesProximosCaducar: 0,
    lotesCaducados: 0,
    valorStockTotal: 0,
  });
  const [alertCounts, setAlertCounts] = useState({ verde: 0, amarillo: 0, rojo: 0 });
  const [recentLotes, setRecentLotes] = useState<Lote[]>([]);
  const [materiasPrimas, setMateriasPrimas] = useState<MateriaPrima[]>([]);
  const [loading, setLoading] = useState(true);

  const calculateStats = () => {
    initializeDummyData();
    
    const proveedores = getProveedores();
    const materiasPrimasData = getMateriasPrimas();
    const lotes = getLotes();
    
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    
    let proximosCaducar = 0;
    let caducados = 0;
    let verde = 0, amarillo = 0, rojo = 0;
    
    // Sort lotes by expiration date
    const sortedLotes = [...lotes].sort((a, b) => 
      new Date(a.fechaCaducidad).getTime() - new Date(b.fechaCaducidad).getTime()
    );
    
    lotes.forEach(lote => {
      const caducidad = new Date(lote.fechaCaducidad);
      caducidad.setHours(0, 0, 0, 0);
      const diff = Math.ceil((caducidad.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
      
      if (lote.estado === 'caducado' || diff < 0) {
        caducados++;
        rojo++;
      } else if (diff <= DIAS_ALERTA_ROJO) {
        proximosCaducar++;
        rojo++;
      } else if (diff <= DIAS_ALERTA_AMARILLO) {
        proximosCaducar++;
        amarillo++;
      } else {
        verde++;
      }
    });
    
    setStats({
      totalProveedores: proveedores.length,
      totalMateriasPrimas: materiasPrimasData.length,
      totalLotes: lotes.length,
      lotesProximosCaducar: proximosCaducar,
      lotesCaducados: caducados,
      valorStockTotal: 0, // Would need price data
    });
    setAlertCounts({ verde, amarillo, rojo });
    setRecentLotes(sortedLotes);
    setMateriasPrimas(materiasPrimasData);
    setLoading(false);
  };

  useEffect(() => {
    calculateStats();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[1,2,3,4].map(i => (
            <Card key={i}><CardContent className="h-24 bg-muted/50" /></Card>
          ))}
        </div>
        <Card><CardContent className="h-64 bg-muted/50" /></Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Panel de Control</h1>
          <p className="text-muted-foreground mt-1">
            Resumen del estado de stock y caducidades
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={calculateStats}>
            <RefreshCw className="h-4 w-4 mr-2" /> Actualizar
          </Button>
          <Button asChild>
            <Link to="/lotes">
              <Plus className="h-4 w-4 mr-2" /> Nuevo Lote
            </Link>
          </Button>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Proveedores"
          value={stats.totalProveedores}
          icon={Truck}
          color="text-blue-500"
          href="/proveedores"
        />
        <StatCard
          title="Materias Primas"
          value={stats.totalMateriasPrimas}
          icon={Package}
          color="text-green-500"
          href="/materias-primas"
        />
        <StatCard
          title="Total Lotes"
          value={stats.totalLotes}
          icon={Box}
          color="text-purple-500"
          href="/lotes"
        />
        <StatCard
          title="En Alerta"
          value={stats.lotesProximosCaducar + stats.lotesCaducados}
          icon={AlertTriangle}
          color="text-orange-500"
          trend={{ value: stats.lotesCaducados, label: 'caducados' }}
          href="/alertas"
        />
      </div>

      {/* Alert Summary Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-orange-500" />
              Semáforo de Caducidades
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <AlertBadge nivel="rojo" count={alertCounts.rojo} />
            <AlertBadge nivel="amarillo" count={alertCounts.amarillo} />
            <AlertBadge nivel="verde" count={alertCounts.verde} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Clock className="h-4 w-4 text-blue-500" />
              Próximos a Caducar
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-foreground">{stats.lotesProximosCaducar}</div>
            <p className="text-sm text-muted-foreground mt-1">
              {stats.lotesCaducados} ya caducados
            </p>
            <Button 
              variant="outline" 
              size="sm" 
              className="mt-3 w-full"
              asChild
            >
              <Link to="/alertas">
                Ver todas las alertas <ArrowUpRight className="h-4 w-4 ml-1" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <BarChart2 className="h-4 w-4 text-green-500" />
              Stock por Categoría
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {['Frutas y Verduras', 'Carnes y Pescados', 'Lácteos y Huevos', 'Otros'].map((cat, i) => (
                <div key={cat} className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{cat}</span>
                  <span className="font-medium">{Math.floor(Math.random() * 50) + 10} lotes</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Lotes */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Package2 className="h-5 w-5" />
            Lotes Próximos a Caducar
          </CardTitle>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/lotes">Ver todos</Link>
          </Button>
        </CardHeader>
        <CardContent>
          <RecentLotesTable lotes={recentLotes} materiasPrimas={materiasPrimas} />
        </CardContent>
      </Card>

      {/* Quick Actions */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-5 w-5" />
            Acciones Rápidas
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Button variant="outline" asChild className="h-auto py-4 flex flex-col items-center gap-2">
              <Link to="/proveedores">
                <Truck className="h-6 w-6" />
                <span>Nuevo Proveedor</span>
              </Link>
            </Button>
            <Button variant="outline" asChild className="h-auto py-4 flex flex-col items-center gap-2">
              <Link to="/materias-primas">
                <Package className="h-6 w-6" />
                <span>Nueva Materia Prima</span>
              </Link>
            </Button>
            <Button variant="outline" asChild className="h-auto py-4 flex flex-col items-center gap-2">
              <Link to="/lotes">
                <Box className="h-6 w-6" />
                <span>Registrar Lote</span>
              </Link>
            </Button>
            <Button variant="outline" asChild className="h-auto py-4 flex flex-col items-center gap-2">
              <Link to="/alertas">
                <AlertTriangle className="h-6 w-6" />
                <span>Revisar Alertas</span>
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}