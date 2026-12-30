/**
 * Utilidades de presentación de comprobantes administrativos.
 *
 * Centralizan el formato de fechas e importes sin
 * modificar los datos originales recibidos del backend.
 */

/**
 * Formatear una fecha de compra sin desplazamientos
 * relacionados con la zona horaria del navegador.
 */
export function formatearFechaCompra(
  value: string | null,
): string {
  if (!value) {
    return "—";
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    return "—";
  }

  const [, year, month, day] = match;

  return `${day}/${month}/${year}`;
}

/**
 * Formatear una marca de tiempo utilizando
 * la zona horaria del navegador.
 */
export function formatearFechaRegistro(
  value: string | null,
): string {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("es-MX", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

/**
 * Presentar un importe sin asumir una moneda
 * cuando no existe información suficiente.
 */
export function formatearImporte(
  value: number | null,
  currency: string | null,
): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }

  const currencyCode = currency?.trim().toUpperCase();

  if (
    currencyCode &&
    /^[A-Z]{3}$/.test(currencyCode)
  ) {
    return new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: currencyCode,
      currencyDisplay: "code",
    }).format(value);
  }

  const amount = new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

  return `${amount} (moneda sin confirmar)`;
}