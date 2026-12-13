import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./globals.css";
import { useRegisterSW } from "virtual:pwa-register/react";
import { PWAUpdate } from "@/components/PWAUpdate";

function AppWithPWA() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedRefresh() {
      // Se dispara cuando se encuentra una nueva versión del service worker
      console.log("[PWA] Nueva versión disponible, lista para actualizar");
    },
    onOfflineReady() {
      // Se dispara cuando la aplicación está lista para funcionar sin conexión
      console.log("[PWA] Aplicación lista para funcionar sin conexión");
    },
    onRegisteredSW(swUrl, registration) {
      console.log("[PWA] Service worker registrado:", swUrl, registration);
    },
    onRegisterError(error) {
      console.error("[PWA] Error al registrar el service worker:", error);
    },
  });

  return (
    <>
      <App />
      {needRefresh && <PWAUpdate onUpdate={updateServiceWorker} />}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<AppWithPWA />);
