import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Layout } from "@/components/layout/Layout";
import Dashboard from "@/pages/Dashboard";
import Proveedores from "@/pages/Proveedores";
import MateriasPrimas from "@/pages/MateriasPrimas";
import Lotes from "@/pages/Lotes";
import Alertas from "@/pages/Alertas";
import MigrationPage from "@/pages/MigrationPage";
import Seguridad from "@/pages/Seguridad";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/proveedores" element={<Proveedores />} />
            <Route path="/materias-primas" element={<MateriasPrimas />} />
            <Route path="/lotes" element={<Lotes />} />
            <Route path="/alertas" element={<Alertas />} />
            <Route path="/seguridad" element={<Seguridad />} />
            <Route path="/migracion" element={<MigrationPage />} />
          </Route>
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;