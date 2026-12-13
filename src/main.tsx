import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./globals.css";
import { registerSW } from "virtual:pwa-register/react";
import { PWAUpdate } from "@/components/PWAUpdate";

const { needRefresh, offlineReady, updateServiceWorker } = registerSW({
  onNeedRefresh() {
    // Se dispara cuando se encuentra una nueva versión del service worker
    console.log("[PWA] Nueva versión disponible, lista para actualizar");
  },
  onOfflineReady() {
    // Se dispara cuando la aplicación está lista para funcionar sin conexión
    console.log("[PWA] Aplicación lista para funcionar sin conexión");
  },
});

function AppWithPWA() {
  return (
    <>
      <App />
      {needRefresh && <PWAUpdate onUpdate={updateServiceWorker} />}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<AppWithPWA />);
