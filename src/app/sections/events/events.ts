import { Component, DOCUMENT, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { ClubApi, Torneo, partesFecha, pesos } from '../../club-api';

const RAMAS: Record<string, string> = { femenina: 'Rama femenina', masculina: 'Rama masculina', mixta: 'Mixto' };

@Component({
  selector: 'app-events',
  templateUrl: './events.html',
  styleUrl: './events.css',
})
export class Events {
  protected readonly api = inject(ClubApi);
  private readonly doc = inject(DOCUMENT);
  private readonly dialogo = viewChild<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly visor = viewChild<ElementRef<HTMLDialogElement>>('visor');
  /** Torneo cuyo flyer se ve a pantalla completa. */
  protected readonly ampliado = signal<Torneo | null>(null);

  /** Torneos que aún no terminan (con inscripción abierta o ya con grupos); vacío = se muestra el texto fijo. */
  protected readonly torneos = computed(() => this.api.datos()?.torneos ?? []);
  protected readonly hayAbiertos = computed(() => this.torneos().some((t) => this.abierta(t)));
  protected readonly elegido = signal<Torneo | null>(null);
  protected readonly enviando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly listo = signal<string | null>(null);

  protected readonly ramas = RAMAS;

  /** Ramas del torneo (las de sus jornadas; si la API es anterior, la del torneo). */
  protected ramasDe(t: Torneo): string[] {
    const deJornadas = [...new Set((t.jornadas ?? []).map((j) => j.rama))];
    return deJornadas.length ? deJornadas : t.rama ? [t.rama] : [];
  }

  protected etiquetaRama(t: Torneo): string {
    const r = this.ramasDe(t);
    return r.length > 1 ? 'Rama femenina y masculina' : (this.ramas[r[0] ?? ''] ?? r[0] ?? '');
  }

  /** Se muestran las jornadas cuando hay más de una o tienen sedes. */
  protected conJornadas(t: Torneo): boolean {
    const js = t.jornadas ?? [];
    return js.length > 1 || js.some((j) => j.sedes.length > 0);
  }
  /** Si aún se inscriben clubes desde aquí (una API anterior no lo dice: entonces sí). */
  protected abierta(t: Torneo): boolean {
    return t.inscripcion_abierta ?? true;
  }

  protected hasta(t: Torneo): string | null {
    return t.inscripcion_hasta ?? t.fecha_limite_inscripcion;
  }

  protected readonly fecha = partesFecha;
  protected readonly pesos = pesos;

  protected abrir(t: Torneo): void {
    this.elegido.set(t);
    this.error.set(null);
    this.listo.set(null);
    this.dialogo()?.nativeElement.showModal();
  }

  protected cerrar(): void {
    this.dialogo()?.nativeElement.close();
  }

  protected ampliar(t: Torneo): void {
    this.ampliado.set(t);
    this.visor()?.nativeElement.showModal();
    this.doc.documentElement.style.overflow = 'hidden'; // la página de fondo no se desplaza
  }

  protected cerrarVisor(): void {
    this.visor()?.nativeElement.close();
  }

  /** Al cerrarse el visor (botón, Esc o clic fuera). */
  protected alCerrarVisor(): void {
    this.ampliado.set(null);
    this.doc.documentElement.style.overflow = '';
  }

  /** Clic en el fondo (no en el flyer): cierra. */
  protected clicFondo(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.cerrarVisor();
  }

  /** Desde el visor: cierra el flyer y abre la inscripción de ese torneo. */
  protected inscribirDesdeVisor(t: Torneo): void {
    this.cerrarVisor();
    this.abrir(t);
  }

  protected async enviar(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const t = this.elegido();
    const form = e.target as HTMLFormElement;
    if (!t || this.enviando() || !form.reportValidity()) return;
    const v = (nombre: string) => ((form.elements.namedItem(nombre) as HTMLInputElement | null)?.value ?? '').trim();
    this.enviando.set(true);
    this.error.set(null);
    try {
      const mensaje = await this.api.inscribir(t.id, {
        nombre_club: v('nombre_club'),
        ...(this.ramasDe(t).length > 1 ? { rama: v('rama') } : {}),
        ciudad: v('ciudad'),
        delegado_nombre: v('delegado_nombre'),
        delegado_telefono: v('delegado_telefono').replace(/[\s-]/g, ''),
        delegado_email: v('delegado_email') || null,
        acepta_datos: true,
        sitio_web: v('sitio_web') || null,
      });
      this.listo.set(mensaje);
      form.reset();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'No se pudo enviar la inscripción.');
    } finally {
      this.enviando.set(false);
    }
  }
}
