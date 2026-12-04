/* =====================================================================
   AVATARES DIBUJADOS para el tablero de Tareas (originales, SVG).
   Cada uno trae su propio fondo. Se eligen en «Mi avatar» → Personajes.
   ===================================================================== */
(function (raiz) {
  "use strict";
  const S = (inner, fondo) => `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="${fondo}"/>${inner}</svg>`;
  const DIBUJOS = {
    // Piloto espacial: casco blanco, visor oscuro con reflejo, antena y luces
    piloto: { t: "Piloto espacial", svg: S(`
      <path d="M10 64c2-12 11-18 22-18s20 6 22 18z" fill="#E4572E"/>
      <path d="M24 46h16v6H24z" fill="#C43D1B"/>
      <circle cx="32" cy="29" r="19" fill="#F4F4F2"/>
      <path d="M13 29a19 19 0 0 1 38 0v4H13z" fill="#FFFFFF"/>
      <rect x="15" y="25" width="34" height="14" rx="7" fill="#1E2A3A"/>
      <path d="M19 28c5-2 12-2 16 0" stroke="#7FB7FF" stroke-width="2.4" stroke-linecap="round" fill="none" opacity=".8"/>
      <circle cx="44" cy="33" r="1.6" fill="#7FB7FF" opacity=".7"/>
      <path d="M32 10v-5" stroke="#9AA3AD" stroke-width="2"/><circle cx="32" cy="4.5" r="2.3" fill="#FFC033"/>
      <rect x="10" y="26" width="5" height="10" rx="2" fill="#E4572E"/><rect x="49" y="26" width="5" height="10" rx="2" fill="#E4572E"/>
      <circle cx="21" cy="50" r="1.6" fill="#FFC033"/><circle cx="26" cy="50" r="1.6" fill="#6BD46B"/>`, "#2B3A67") },
    // Vikingo: casco con cuernos, barba trenzada
    vikingo: { t: "Vikingo", svg: S(`
      <path d="M8 64c3-11 12-16 24-16s21 5 24 16z" fill="#7A4A2A"/>
      <circle cx="32" cy="32" r="13" fill="#F2C9A0"/>
      <path d="M19 33c0 14 6 21 13 21s13-7 13-21c-3 4-7 5-13 5s-10-1-13-5z" fill="#D9822B"/>
      <path d="M29 46l3 10 3-10z" fill="#B8651B"/>
      <path d="M26 38c3 1.6 9 1.6 12 0" stroke="#B8651B" stroke-width="2" fill="none" stroke-linecap="round"/>
      <circle cx="27" cy="31" r="1.8" fill="#2A1A10"/><circle cx="37" cy="31" r="1.8" fill="#2A1A10"/>
      <path d="M17 27a15 15 0 0 1 30 0z" fill="#9AA3AD"/>
      <rect x="16" y="25" width="32" height="4" rx="2" fill="#6E7680"/>
      <circle cx="22" cy="27" r="1" fill="#D4D8DC"/><circle cx="32" cy="27" r="1" fill="#D4D8DC"/><circle cx="42" cy="27" r="1" fill="#D4D8DC"/>
      <path d="M17 22c-6-1-9-6-9-12 3 4 7 5 11 5z" fill="#F3EBD6"/><path d="M47 22c6-1 9-6 9-12-3 4-7 5-11 5z" fill="#F3EBD6"/>`, "#3E6E8E") },
    // Princesa: corona, pelo largo, mejillas
    princesa: { t: "Princesa", svg: S(`
      <path d="M12 64c2-11 10-17 20-17s18 6 20 17z" fill="#B565C9"/>
      <path d="M16 34c0-12 7-20 16-20s16 8 16 20v15c0 4-3 7-7 7c-2 0-3-2-5-2h-8c-2 0-3 2-5 2c-4 0-7-3-7-7z" fill="#F0B43C"/>
      <circle cx="32" cy="33" r="12.5" fill="#F7D3B5"/>
      <path d="M20 30c3-7 8-10 12-10s9 3 12 10c-5-2-8-5-12-5s-7 3-12 5z" fill="#F0B43C"/>
      <circle cx="27.5" cy="33" r="1.9" fill="#3A2416"/><circle cx="36.5" cy="33" r="1.9" fill="#3A2416"/>
      <circle cx="24.5" cy="37.5" r="2.2" fill="#F29BB0" opacity=".7"/><circle cx="39.5" cy="37.5" r="2.2" fill="#F29BB0" opacity=".7"/>
      <path d="M29 39.5c2 1.6 4 1.6 6 0" stroke="#C4566E" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <path d="M22 17l4 5 6-8 6 8 4-5 1 7H21z" fill="#FFC933" stroke="#E0A800" stroke-width="1" stroke-linejoin="round"/>
      <circle cx="32" cy="18.5" r="1.7" fill="#E84D8A"/><circle cx="25.5" cy="21" r="1.2" fill="#4FB3E8"/><circle cx="38.5" cy="21" r="1.2" fill="#4FB3E8"/>`, "#F7C6DD") },
    // Monstruo: peludo, violeta, un cuerno de cada lado, dientes
    monstruo: { t: "Monstruo", svg: S(`
      <path d="M10 64c1-9 6-14 10-16h24c4 2 9 7 10 16z" fill="#6B3FA0"/>
      <path d="M14 38c0-15 8-24 18-24s18 9 18 24c0 9-8 14-18 14s-18-5-18-14z" fill="#8A57C9"/>
      <path d="M14 38l-3 3 4 1-2 4 4-1M50 38l3 3-4 1 2 4-4-1" stroke="#8A57C9" stroke-width="3" stroke-linecap="round" fill="none"/>
      <path d="M20 18l-4-9 9 6zM44 18l4-9-9 6z" fill="#F3EBD6"/>
      <circle cx="25" cy="31" r="6" fill="#FFFFFF"/><circle cx="39" cy="31" r="6" fill="#FFFFFF"/>
      <circle cx="26.5" cy="32" r="2.8" fill="#1B1230"/><circle cx="37.5" cy="32" r="2.8" fill="#1B1230"/>
      <circle cx="27.4" cy="31" r=".9" fill="#FFFFFF"/><circle cx="38.4" cy="31" r=".9" fill="#FFFFFF"/>
      <path d="M22 41c6 6 14 6 20 0z" fill="#3A1F5C"/>
      <path d="M25 41l2 3 2-3M35 41l2 3 2-3" fill="#FFFFFF"/>`, "#9BE07A") },
    // Robot: cabeza cuadrada, antena, ojos de luz, boca de rejilla
    robot: { t: "Robot", svg: S(`
      <path d="M12 64c1-9 8-14 20-14s19 5 20 14z" fill="#5C7A8A"/>
      <rect x="26" y="45" width="12" height="6" fill="#4A6472"/>
      <path d="M32 13V7" stroke="#6E7680" stroke-width="2.4"/><circle cx="32" cy="6" r="3" fill="#FF5A4E"/>
      <rect x="15" y="13" width="34" height="32" rx="7" fill="#B9C6CF"/>
      <rect x="15" y="13" width="34" height="8" rx="4" fill="#CFD9E0"/>
      <rect x="11" y="24" width="4" height="12" rx="2" fill="#8A9AA5"/><rect x="49" y="24" width="4" height="12" rx="2" fill="#8A9AA5"/>
      <rect x="20" y="22" width="24" height="12" rx="6" fill="#1E2A3A"/>
      <circle cx="26.5" cy="28" r="3.2" fill="#4FE3E3"/><circle cx="37.5" cy="28" r="3.2" fill="#4FE3E3"/>
      <circle cx="27.5" cy="27" r="1" fill="#FFFFFF"/><circle cx="38.5" cy="27" r="1" fill="#FFFFFF"/>
      <rect x="23" y="37" width="18" height="5" rx="2" fill="#5C7A8A"/>
      <path d="M27 37v5M31 37v5M35 37v5M39 37v5" stroke="#B9C6CF" stroke-width="1.2"/>
      <circle cx="19" cy="17" r="1.2" fill="#8A9AA5"/><circle cx="45" cy="17" r="1.2" fill="#8A9AA5"/>`, "#FFC033") },
    // Técnico de SAT: casco amarillo, chaleco reflectivo
    tecnico: { t: "Técnico", svg: S(`
      <path d="M9 64c2-11 11-17 23-17s21 6 23 17z" fill="#FF8A1E"/>
      <path d="M22 50l4 14M42 50l-4 14" stroke="#F4F4F2" stroke-width="3"/>
      <path d="M14 58h36" stroke="#F4F4F2" stroke-width="3" opacity=".9"/>
      <rect x="27" y="44" width="10" height="6" fill="#EBC09A"/>
      <circle cx="32" cy="33" r="12.5" fill="#F2C9A0"/>
      <circle cx="27.5" cy="33" r="1.8" fill="#2A1A10"/><circle cx="36.5" cy="33" r="1.8" fill="#2A1A10"/>
      <path d="M27.5 38.5c3 2.4 6 2.4 9 0" stroke="#8A4B2A" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <path d="M17 28a15 14 0 0 1 30 0z" fill="#FFC033"/>
      <rect x="13" y="26" width="38" height="4.5" rx="2.2" fill="#E0A800"/>
      <path d="M30 14h4v12h-4z" fill="#E0A800"/>
      <text x="32" y="24.5" font-family="Arial Black,Arial" font-weight="900" font-size="5.6" fill="#191816" text-anchor="middle">SAT</text>`, "#2E86DE") },
    // Bombero: casco rojo con escudo, bigote
    bombero: { t: "Bombero", svg: S(`
      <path d="M9 64c2-11 11-17 23-17s21 6 23 17z" fill="#2B2B2B"/>
      <path d="M12 58h40" stroke="#FFC933" stroke-width="3"/>
      <circle cx="32" cy="34" r="12.5" fill="#F2C9A0"/>
      <circle cx="27.5" cy="34" r="1.8" fill="#2A1A10"/><circle cx="36.5" cy="34" r="1.8" fill="#2A1A10"/>
      <path d="M25 39.5c3-2 5-1 7 0c2-1 4-2 7 0c-2 2-5 2.5-7 1c-2 1.5-5 1-7-1z" fill="#6B3A1F"/>
      <path d="M12 30c0-2 2-3 4-3h32c2 0 4 1 4 3s-2 2-4 2H16c-2 0-4 0-4-2z" fill="#B71C1C"/>
      <path d="M17 28c0-10 7-16 15-16s15 6 15 16z" fill="#D32F2F"/>
      <path d="M32 12v16" stroke="#B71C1C" stroke-width="2"/>
      <path d="M27 17h10v7l-5 3-5-3z" fill="#FFC933" stroke="#C99700" stroke-width=".8"/>`, "#FFB74D") },
    // Gaucho: boina negra, pañuelo celeste, bigote
    gaucho: { t: "Gaucho", svg: S(`
      <path d="M9 64c2-11 11-17 23-17s21 6 23 17z" fill="#F3EBD6"/>
      <path d="M22 47l10 9 10-9-3 0-7 5-7-5z" fill="#6EC1E4"/>
      <circle cx="32" cy="33" r="12.5" fill="#E8B98F"/>
      <circle cx="27.5" cy="33" r="1.8" fill="#2A1A10"/><circle cx="36.5" cy="33" r="1.8" fill="#2A1A10"/>
      <path d="M23.5 39c3-2.6 6-2.6 8.5-1c2.5-1.6 5.5-1.6 8.5 1c-3 1-6 1.5-8.5.4c-2.5 1.1-5.5.6-8.5-.4z" fill="#3A2416"/>
      <path d="M17 26c0-6 7-10 15-10s15 4 15 10c0 2-6 3-15 3s-15-1-15-3z" fill="#1B1B1B"/>
      <circle cx="32" cy="15" r="1.6" fill="#1B1B1B"/>
      <path d="M19 26c4 1 22 1 26 0" stroke="#333" stroke-width="1"/>`, "#8FB996") },
    // Pirata: pañuelo rojo, parche, aro
    pirata: { t: "Pirata", svg: S(`
      <path d="M9 64c2-11 11-17 23-17s21 6 23 17z" fill="#1F3A5F"/>
      <path d="M14 52h36M12 58h40" stroke="#F4F4F2" stroke-width="2.5"/>
      <circle cx="32" cy="33" r="12.5" fill="#E8B98F"/>
      <circle cx="36.5" cy="33" r="1.8" fill="#2A1A10"/>
      <path d="M24 30h8v6.5c0 1-1 2-4 2s-4-1-4-2z" fill="#191816"/>
      <path d="M20 31l24-6" stroke="#191816" stroke-width="1.3"/>
      <path d="M27.5 39.5c3 2 6 2 9 0" stroke="#8A4B2A" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <circle cx="44.6" cy="38" r="2" fill="none" stroke="#FFC033" stroke-width="1.4"/>
      <path d="M18 28c1-9 7-13 14-13s13 4 14 13z" fill="#D32F2F"/>
      <circle cx="24" cy="21" r="1.3" fill="#F4F4F2"/><circle cx="31" cy="19" r="1.3" fill="#F4F4F2"/><circle cx="38" cy="21" r="1.3" fill="#F4F4F2"/>
      <path d="M45 24l6 3-3 2 3 3-6-2z" fill="#B71C1C"/>`, "#F2D7A6") },
    // Mago: sombrero con estrellas, barba blanca larga
    mago: { t: "Mago", svg: S(`
      <path d="M9 64c2-11 11-17 23-17s21 6 23 17z" fill="#3949AB"/>
      <circle cx="32" cy="32" r="11.5" fill="#F2C9A0"/>
      <path d="M21 34c0 13 5 22 11 22s11-9 11-22c-3 3-6 4-11 4s-8-1-11-4z" fill="#F4F4F2"/>
      <path d="M27 38c3 1.6 7 1.6 10 0" stroke="#D0D0D0" stroke-width="1.6" fill="none" stroke-linecap="round"/>
      <circle cx="27.5" cy="31" r="1.7" fill="#2A1A10"/><circle cx="36.5" cy="31" r="1.7" fill="#2A1A10"/>
      <path d="M24 27h6M34 27h6" stroke="#E6E6E6" stroke-width="2" stroke-linecap="round"/>
      <path d="M14 26c4-1 32-1 36 0c1 1-1 3-3 3H17c-2 0-4-2-3-3z" fill="#283593"/>
      <path d="M18 26L30 3c3 6 6 8 4 12l12 11z" fill="#3949AB"/>
      <path d="M30 3c2 2 6 2 7 5" stroke="#3949AB" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M27 17l1 2 2 .3-1.5 1.4.4 2.1-1.9-1-1.9 1 .4-2.1L24 19.3l2-.3z" fill="#FFC933"/>
      <circle cx="35" cy="22" r="1.1" fill="#FFC933"/><circle cx="22" cy="23" r=".9" fill="#FFC933"/>`, "#B39DDB") },
  };
  const api = { DIBUJOS, ids: Object.keys(DIBUJOS) };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.TareasAvatares = api;
})(typeof window !== "undefined" ? window : this);
