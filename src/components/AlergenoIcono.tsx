import type { GrupoAlergeno } from '@/db/schema';
import { GRUPO_POR_CODIGO } from '@/lib/alergenos';

/**
 * Pictogramas identificativos de los 14 grupos de alérgenos (UE).
 * Dibujos SVG propios en trazo, sin depender de fuentes externas.
 */
const TRAZOS: Record<GrupoAlergeno, React.ReactNode> = {
  // Espiga de cereal
  gluten: (<><path d="M12 21v-8" /><path d="M12 13c-2.5 0-4.5-2-4.5-4.5C10 8.5 12 10.5 12 13Z" /><path d="M12 13c2.5 0 4.5-2 4.5-4.5C14 8.5 12 10.5 12 13Z" /><path d="M12 9c-2.5 0-4.5-2-4.5-4.5C10 4.5 12 6.5 12 9Z" /><path d="M12 9c2.5 0 4.5-2 4.5-4.5C14 4.5 12 6.5 12 9Z" /><path d="M12 5V3" /></>),
  // Gamba / crustáceo
  crustaceos: (<><path d="M5 15c4 3.5 9 4 13 1.5" /><path d="M18 16.5c1.8.4 3-.6 3.4-2.4" /><path d="M6.5 12.5C8 8 12 5.5 16 6.5c1.2-1.6 3-2 4.5-1.5-.3 1.6-1.2 2.8-2.6 3.4.4 2.6-.8 5.2-3 6.6" /><path d="M9 10.5c1.5-1.8 3.8-2.6 6-2.2" /><circle cx="17.5" cy="8" r="0.6" fill="currentColor" /></>),
  // Huevo
  huevos: (<><path d="M12 3c3.2 3.4 5.5 7.2 5.5 10.6A5.5 5.5 0 0 1 12 19a5.5 5.5 0 0 1-5.5-5.4C6.5 10.2 8.8 6.4 12 3Z" /><circle cx="12" cy="13.5" r="2.2" /></>),
  // Pez
  pescado: (<><path d="M3 12c3-3.6 6.5-5.4 10-5.4 2.8 0 5.4 1.2 8 5.4-2.6 4.2-5.2 5.4-8 5.4-3.5 0-7-1.8-10-5.4Z" /><path d="M3 12l-1.2-3.4M3 12l-1.2 3.4" /><circle cx="16.5" cy="10.8" r="0.7" fill="currentColor" /></>),
  // Cacahuete (vaina)
  cacahuetes: (<><path d="M12 3c2.8 0 4.5 2.2 4.5 4.6 0 1.2-.5 2.2-1.2 3 .7.8 1.2 1.8 1.2 3 0 2.4-1.7 4.4-4.5 4.4s-4.5-2-4.5-4.4c0-1.2.5-2.2 1.2-3-.7-.8-1.2-1.8-1.2-3C7.5 5.2 9.2 3 12 3Z" /><path d="M9.5 6.5c.8.6 1.2 1.4 1.2 2.4M13 15.5c-.8-.6-1.2-1.4-1.2-2.4" /></>),
  // Soja (vaina con habas)
  soja: (<><path d="M4 5c5 1 9 4 11 9 1 2.6.4 5-1.6 6.4C11 22 7.6 21.4 5.4 19 3.4 16.8 3 12.6 4 5Z" /><circle cx="9" cy="10" r="1.7" /><circle cx="12.5" cy="14.5" r="1.7" /><path d="M5 4c1.5-1 3.5-1.2 5-.4" /></>),
  // Botella de leche
  leche: (<><path d="M10 3h4M10.5 3v3.2c0 .8-.4 1.4-1 2C8.6 9.4 8 10.6 8 12.2V19a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-6.8c0-1.6-.6-2.8-1.5-4-.6-.6-1-1.2-1-2V3" /><path d="M8 13h8" /></>),
  // Avellana / fruto de cáscara
  frutos_cascara: (<><path d="M12 8c3.6 0 6 2.6 6 6a6 6 0 0 1-12 0c0-3.4 2.4-6 6-6Z" /><path d="M12 8c0-2 1-3.6 3-4.5" /><path d="M8.5 12.5c1 1.8 2.2 3 3.5 3.8" /></>),
  // Apio (tallos y hojas)
  apio: (<><path d="M9 21c0-5 .8-9 2.5-12.5" /><path d="M13.5 21c-.3-4.5.3-8.5 2-11.5" /><path d="M11.5 8.5C10 6 10 4 11 2.5c1.8 1 2.6 3 2.3 5.2" /><path d="M15.5 9.5c-.8-2.4-.4-4.4 1-6 1.6 1.4 2 3.4 1.3 5.6" /><path d="M7 21h11" /></>),
  // Mostaza (planta con flores)
  mostaza: (<><path d="M12 21v-7" /><path d="M12 14c-2.8.3-5-1.2-5.8-3.8 2.8-.3 5 1.2 5.8 3.8Z" /><path d="M12 12c2.8.3 5-1.2 5.8-3.8-2.8-.3-5 1.2-5.8 3.8Z" /><circle cx="12" cy="7" r="2.4" /><circle cx="7.5" cy="5" r="1.6" /><circle cx="16.5" cy="5" r="1.6" /></>),
  // Sésamo (cápsula con semillas)
  sesamo: (<><path d="M12 3c2.6 2.4 4 5.4 4 9a4 4 0 0 1-8 0c0-3.6 1.4-6.6 4-9Z" /><path d="M12 12v9" /><ellipse cx="9.8" cy="15.5" rx="1.1" ry="1.7" transform="rotate(-18 9.8 15.5)" /><ellipse cx="14.2" cy="15.5" rx="1.1" ry="1.7" transform="rotate(18 14.2 15.5)" /></>),
  // Uva / sulfitos
  sulfitos: (<><circle cx="9" cy="9" r="2.4" /><circle cx="15" cy="9" r="2.4" /><circle cx="12" cy="12.5" r="2.4" /><circle cx="9" cy="15.5" r="2.4" /><circle cx="15" cy="15.5" r="2.4" /><circle cx="12" cy="19" r="2.4" /><path d="M12 7c0-2 1-3.4 3-4" /></>),
  // Altramuz (lupino)
  altramuces: (<><path d="M12 21V10" /><path d="M12 10c-2.2-1.6-3-4-2.4-6.6C11.8 4.6 12 7 12 10Z" /><path d="M12 10c2.2-1.6 3-4 2.4-6.6C12.2 4.6 12 7 12 10Z" /><path d="M12 14c-2.6.2-4.8-1-6-3.2 2.6-.2 4.8 1 6 3.2Z" /><path d="M12 14c2.6.2 4.8-1 6-3.2-2.6-.2-4.8 1-6 3.2Z" /></>),
  // Molusco (concha)
  moluscos: (<><path d="M4 15a8 8 0 0 1 16 0c0 1.8-1.2 3-3 3H7c-1.8 0-3-1.2-3-3Z" /><path d="M7 18c.6 1.6 2.4 2.6 5 2.6s4.4-1 5-2.6" /><path d="M8 15c.8-3.4 2.2-5.4 4-6.4 1.8 1 3.2 3 4 6.4" /></>),
};

export function AlergenoIcono({ grupo, className = 'h-6 w-6' }: { grupo: GrupoAlergeno; className?: string }) {
  const info = GRUPO_POR_CODIGO[grupo];
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} role="img" aria-label={info?.nombre ?? grupo}>
      {TRAZOS[grupo]}
    </svg>
  );
}
