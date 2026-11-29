/**
 * Copia texto al portapapeles. Primero con la API moderna; si el navegador la bloquea
 * (permisos, iframes, algunos celulares), con el método clásico. Devuelve false si
 * ninguno funcionó, para que la interfaz muestre el texto y se copie a mano.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
