import { DOCUMENT, Injectable, PLATFORM_ID, afterNextRender, inject, isDevMode, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/**
 * Datos en vivo del club desde la plataforma Dragones (GET /api/v1/publico/club).
 *
 * El HTML prerenderizado (lo que indexa Google) no depende de esto: las secciones muestran su contenido fijo y,
 * si la plataforma responde, lo reemplazan por el actual (equipo, torneos con inscripción, galería).
 * La URL de la API sale de <meta name="dragones-api">, que llena scripts/postbuild.mjs con site.config.json.
 */

export interface Foto { id: string; ancho: number; alto: number; }
export interface Album { id: string; nombre: string; fecha: string | null; fotos: Foto[]; portada: string | null; }
export type Plataforma = 'youtube' | 'tiktok' | 'instagram';
/** `ruta`: lo que identifica al video en su red (el enlace se arma aquí con el dominio fijo de la red). */
export interface Video { id: string; titulo: string; plataforma: Plataforma; ruta: string; }
export interface Integrante { id: string; nombre: string; cargo: string; bio: string | null; foto: string | null; }
export interface Etapa { titulo: string; texto: string; }
/** Un día del torneo para una rama, con sus sedes. */
export interface Jornada { rama: string; fecha: string; sedes: string[]; }
/** Un grupo ya sorteado y confirmado por el club. */
export interface Grupo { letra: string; sede: string | null; equipos: { nombre_club: string; ciudad: string }[]; }
export interface GruposRama { rama: string; grupos: Grupo[]; }
/** `rama`: vacía si el torneo tiene las dos (cada jornada dice la suya). El torneo se muestra hasta que termina:
 * `inscripcion_abierta` dice si aún se inscriben clubes (hasta `inscripcion_hasta`). */
export interface Torneo {
  id: string; nombre: string; rama: string | null; jornadas?: Jornada[]; fecha_inicio: string; fecha_fin: string;
  fecha_limite_inscripcion: string | null; inscripcion_hasta?: string; inscripcion_abierta?: boolean;
  lugar: string | null; valor_inscripcion: number; cupos_libres: number; grupos?: GruposRama[];
  anuncio?: string | null; anuncio_ancho?: number | null; anuncio_alto?: number | null;
}
/** Torneo ya jugado. `anuncio`: versión del afiche (null = sin anuncio); `album_id` solo si el álbum se ve. */
export interface TorneoRealizado {
  id: string; nombre: string; fecha: string; lugar: string | null; resumen: string | null; album_id: string | null;
  anuncio: string | null; anuncio_ancho: number | null; anuncio_alto: number | null;
}
export interface Cifras {
  deportistas_activos: number; femenina: number; masculina: number;
  entrenamientos_semana: number; torneos_anio: number; anios: number | null;
}
export interface Perfil {
  sede: string | null; mision: string | null; vision: string | null; historia: string | null;
  whatsapp: string | null; correo: string | null; instagram: string | null; facebook: string | null; tiktok?: string | null;
  formacion_intro: string | null; formacion: Etapa[] | null;
}
export interface DatosClub {
  perfil: Perfil | null;
  cifras: Cifras | null; albumes: Album[]; videos: Video[]; equipo: Integrante[]; torneos: Torneo[];
  torneosRealizados: TorneoRealizado[];
}

export interface Inscripcion {
  nombre_club: string; rama?: string; ciudad: string; delegado_nombre: string; delegado_telefono: string;
  delegado_email: string | null; acepta_datos: true; sitio_web: string | null;
}

/** Forma válida de cada video y el dominio fijo con que se arma su enlace (nunca se usa un enlace que llegue armado). */
const VIDEOS: Record<Plataforma, { forma: RegExp; base: string }> = {
  youtube: { forma: /^[A-Za-z0-9_-]{11}$/, base: 'https://www.youtube.com/watch?v=' },
  tiktok: { forma: /^@[A-Za-z0-9._]{2,24}\/video\/\d{8,25}$/, base: 'https://www.tiktok.com/' },
  instagram: { forma: /^(p|reel|tv)\/[A-Za-z0-9_-]{5,40}$/, base: 'https://www.instagram.com/' },
};

/** Acepta también el formato anterior de la API (solo YouTube, con `youtube_id`). */
function videoValido(v: Partial<Video> & { youtube_id?: string | null }): Video | null {
  const plataforma = v.plataforma ?? 'youtube';
  const ruta = v.ruta ?? v.youtube_id ?? '';
  const p = VIDEOS[plataforma];
  return p && p.forma.test(ruta) && v.id && v.titulo ? { id: v.id, titulo: v.titulo, plataforma, ruta } : null;
}
const API_DESARROLLO = 'http://localhost:8001';

@Injectable({ providedIn: 'root' })
export class ClubApi {
  private readonly document = inject(DOCUMENT);
  private readonly base = this.leerBase();

  /** null mientras carga o si la plataforma no está disponible: las secciones usan su contenido fijo. */
  readonly datos = signal<DatosClub | null>(null);
  /** Álbum que otra sección pidió abrir (p. ej. «Ver fotos» de un torneo realizado); la galería lo atiende. */
  readonly albumPedido = signal<string | null>(null);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID)) || !this.base) return;
    // Después de hidratar, para no tocar el HTML prerenderizado antes de tiempo.
    afterNextRender(() => void this.cargar());
  }

  private leerBase(): string | null {
    const valor = this.document.querySelector('meta[name="dragones-api"]')?.getAttribute('content')?.trim() ?? '';
    if (/^https:\/\/[^/\s]+$/.test(valor) || /^http:\/\/localhost(:\d+)?$/.test(valor)) return valor;
    // Con "npm start" no corre postbuild: en desarrollo se usa la API local.
    return isDevMode() && valor.startsWith('__') ? API_DESARROLLO : null;
  }

  private async cargar(): Promise<void> {
    try {
      const r = await fetch(`${this.base}/api/v1/publico/club`, { credentials: 'omit' });
      if (!r.ok) return; // sitio aún no publicado en la plataforma, o caída: queda el contenido fijo
      const d = (await r.json()) as Omit<DatosClub, 'torneosRealizados'> & { torneos_realizados?: TorneoRealizado[] };
      this.datos.set({
        perfil: d.perfil ?? null,
        cifras: d.cifras ?? null,
        albumes: (d.albumes ?? []).filter((a) => a.fotos?.length),
        videos: (d.videos ?? []).map(videoValido).filter((v): v is Video => v !== null),
        equipo: d.equipo ?? [],
        torneos: d.torneos ?? [],
        torneosRealizados: d.torneos_realizados ?? [],
      });
    } catch {
      // Sin conexión con la plataforma: no pasa nada, el sitio sigue con su contenido fijo.
    }
  }

  foto(f: Foto, tam: 'mini' | 'grande'): string {
    return `${this.base}/api/v1/publico/fotos/${encodeURIComponent(f.id)}?tam=${tam}`;
  }

  /** Portada del álbum: la propia (si la eligieron en el panel) o, si no, la primera foto. */
  portadaAlbum(a: Album): string {
    if (a.portada && /^[0-9a-f]{8}$/.test(a.portada)) {
      return `${this.base}/api/v1/publico/albumes/${encodeURIComponent(a.id)}/portada?v=${a.portada}`;
    }
    return this.foto(a.fotos[0]!, 'mini');
  }

  /** Portada a tamaño grande (álbum destacado y carrusel de la portada): la propia (1200 px) o la primera foto. */
  portadaGrande(a: Album): string {
    return a.portada && /^[0-9a-f]{8}$/.test(a.portada) ? this.portadaAlbum(a) : this.foto(a.fotos[0]!, 'grande');
  }

  /** Foto de un entrenador; ?v= cambia con cada foto nueva, así la caché del navegador no muestra la vieja. */
  fotoIntegrante(i: Integrante): string | null {
    return i.foto && /^[0-9a-f]{8}$/.test(i.foto)
      ? `${this.base}/api/v1/publico/equipo/${encodeURIComponent(i.id)}/foto?v=${i.foto}`
      : null;
  }

  /** Anuncio (afiche) de un torneo realizado; ?v= cambia con cada anuncio nuevo. */
  anuncio(t: TorneoRealizado, tam: 'mini' | 'grande'): string | null {
    return t.anuncio && /^[0-9a-f]{8}$/.test(t.anuncio)
      ? `${this.base}/api/v1/publico/torneos-realizados/${encodeURIComponent(t.id)}/anuncio?tam=${tam}&v=${t.anuncio}`
      : null;
  }

  /** Flyer de un torneo con inscripciones abiertas; ?v= cambia con cada flyer nuevo. */
  flyer(t: Torneo, tam: 'mini' | 'grande'): string | null {
    return t.anuncio && /^[0-9a-f]{8}$/.test(t.anuncio)
      ? `${this.base}/api/v1/publico/torneos/${encodeURIComponent(t.id)}/anuncio?tam=${tam}&v=${t.anuncio}`
      : null;
  }

  /** Solo YouTube da la portada sin pedir permiso; TikTok e Instagram se muestran con el logo de su red. */
  miniaturaVideo(v: Video): string | null {
    return v.plataforma === 'youtube' ? `https://i.ytimg.com/vi/${v.ruta}/mqdefault.jpg` : null;
  }

  enlaceVideo(v: Video): string {
    return VIDEOS[v.plataforma].base + v.ruta;
  }

  /** Inscribe un club externo a un torneo. Devuelve el mensaje para mostrar; lanza Error con el detalle si falla. */
  async inscribir(torneoId: string, datos: Inscripcion): Promise<string> {
    let r: Response;
    try {
      r = await fetch(`${this.base}/api/v1/publico/torneos/${encodeURIComponent(torneoId)}/inscripcion`, {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos),
      });
    } catch {
      throw new Error('No hay conexión. Intenta de nuevo en un momento.');
    }
    const cuerpo = (await r.json().catch(() => ({}))) as { mensaje?: string; detail?: unknown };
    if (r.ok) return cuerpo.mensaje ?? 'Recibimos la inscripción.';
    const detalle = cuerpo.detail;
    if (typeof detalle === 'string') throw new Error(detalle);
    if (Array.isArray(detalle)) throw new Error('Revisa los datos del formulario.');
    throw new Error('No se pudo enviar la inscripción. Intenta de nuevo.');
  }
}

/** Iniciales para el avatar: "Ana María Ruiz" → "AR". */
export function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2026-11-22" → { dia: "22", mes: "nov" } sin pasar por la zona horaria del navegador. */
export function partesFecha(iso: string): { dia: string; mes: string; texto: string } {
  const [, m = 1, d = 1] = iso.split('-').map(Number);
  const mes = MESES[m - 1] ?? '';
  return { dia: String(d), mes, texto: `${d} de ${mes}` };
}

/** WhatsApp del perfil para wa.me: solo dígitos; los celulares colombianos de 10 dígitos llevan el 57. */
export function numeroWhatsApp(telefono: string | null | undefined): string | null {
  const digitos = (telefono ?? '').replace(/\D/g, '');
  if (digitos.length === 10 && digitos.startsWith('3')) return `57${digitos}`;
  return digitos.length >= 11 && digitos.length <= 15 ? digitos : null;
}

/** Usuario de red social seguro para armar el enlace (el panel ya lo valida; aquí se vuelve a comprobar). */
export function usuarioRed(u: string | null | undefined): string | null {
  return u && /^[A-Za-z0-9._-]{1,60}$/.test(u) ? u : null;
}

export function pesos(valor: number): string {
  return '$' + valor.toLocaleString('es-CO');
}
