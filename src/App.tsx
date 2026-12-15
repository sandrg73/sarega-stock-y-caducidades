import { useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { PantallaLicencia } from "@/components/PantallaLicencia";
import { obtenerEstadoLicencia } from "@/lib/services/licenciaService";
import { Layout } from "@/components/layout/Layout";
import Dashboard from "@/pages/Dashboard";
import Proveedores from "@/pages/Proveedores";
import MateriasPrimas from "@/pages/MateriasPrimas";
import Lotes from "@/pages/Lotes";
import Alertas from "@/pages/Alertas";
import Entradas from "@/pages/Entradas";
import Movimientos from "@/pages/Movimientos";
import Trazabilidad from "@/pages/Trazabilidad";
import Alergenos from "@/pages/Alergenos";
import Etiquetas from "@/pages/Etiquetas";
import Documentos from "@/pages/Documentos";
import Informes from "@/pages/Informes";
import MigrationPage from "@/pages/MigrationPage";
import Seguridad from "@/pages/Seguridad";
import Empresas from "@/pages/Empresas";
import Auditoria from "@/pages/Auditoria";
import Pruebas from "@/pages/Pruebas";
import Nutricion from "@/pages/Nutricion";
import Recetas from "@/pages/Recetas";
import Ordenes from "@/pages/Ordenes";
import Ventas from "@/pages/Ventas";
import FichasTecnicas from "@/pages/FichasTecnicas";
import Etiquetado from "@/pages/Etiquetado";
import Menus from "@/pages/Menus";
import Ayuda from "@/pages/Ayuda";
import Dossier from "@/pages/Dossier";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => {
  const [licencia, setLicencia] = useState(() => obtenerEstadoLicencia());

  if (licencia.tipo === 'expirada') {
    return (
      <QueryClientProvider client={queryClient}>
        <PantallaLicencia estado={licencia} onActivada={() => setLicencia(obtenerEstadoLicencia())} />
      </QueryClientProvider>
    );
  }

  return (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/proveedores" element={<Proveedores />} />
            <Route path="/materias-primas" element={<MateriasPrimas />} />
            <Route path="/entradas" element={<Entradas />} />
            <Route path="/lotes" element={<Lotes />} />
            <Route path="/movimientos" element={<Movimientos />} />
            <Route path="/trazabilidad" element={<Trazabilidad />} />
            <Route path="/alergenos" element={<Alergenos />} />
            <Route path="/etiquetas" element={<Etiquetas />} />
            <Route path="/documentos" element={<Documentos />} />
            <Route path="/informes" element={<Informes />} />
            <Route path="/alertas" element={<Alertas />} />
            <Route path="/seguridad" element={<Seguridad />} />
            <Route path="/auditoria" element={<Auditoria />} />
            <Route path="/pruebas" element={<Pruebas />} />
            <Route path="/nutricion" element={<Nutricion />} />
            <Route path="/recetas" element={<Recetas />} />
            <Route path="/ordenes" element={<Ordenes />} />
            <Route path="/ventas" element={<Ventas />} />
            <Route path="/fichas-tecnicas" element={<FichasTecnicas />} />
            <Route path="/etiquetado" element={<Etiquetado />} />
            <Route path="/menus" element={<Menus />} />
            <Route path="/ayuda" element={<Ayuda />} />
            <Route path="/dossier" element={<Dossier />} />
            <Route path="/migracion" element={<MigrationPage />} />
            <Route path="/empresas" element={<Empresas />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
  );
};

export default App;