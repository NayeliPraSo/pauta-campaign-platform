/**
 * Servicio de consulta administrativa de comprobantes.
 *
 * Centraliza la consulta del listado, los datos
 * individuales y los archivos originales protegidos.
 */

import {
  apiFetch,
  apiFetchBlob,
} from "./api";

import type {
  AdminTicketFilters,
  RespuestaAdminTickets,
  RespuestaAdminTicketDetail,
} from "./adminTickets.types";

/** Valor máximo de un BIGINT positivo de PostgreSQL. */
const MAX_BIGINT_ID = "9223372036854775807";

/**
 * Validar un identificador de comprobante.
 *
 * Se verifica el rango sin convertirlo a Number,
 * evitando pérdidas de precisión.
 */
export function esAdminTicketIdValido(
  value: unknown,
): value is string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(value)
  ) {
    return false;
  }

  if (value.length < MAX_BIGINT_ID.length) {
    return true;
  }

  return value <= MAX_BIGINT_ID;
}

/**
 * Consultar una página de comprobantes.
 *
 * La búsqueda, los filtros y la paginación se
 * ejecutan en el servidor.
 */
export async function obtenerComprobantesAdmin(
  filters: AdminTicketFilters,
  signal?: AbortSignal,
): Promise<RespuestaAdminTickets> {
  const params = new URLSearchParams();

  if (filters.status !== null) {
    params.set("status", filters.status);
  }

  const search = filters.search.trim();

  if (search !== "") {
    params.set("search", search);
  }

  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));

  return apiFetch<RespuestaAdminTickets>(
    `/api/admin/tickets?${params.toString()}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );
}

/**
 * Consultar el detalle de un comprobante.
 *
 * El identificador se valida antes de construir
 * la ruta de consulta.
 */
export async function obtenerDetalleComprobanteAdmin(
  ticketId: string,
  signal?: AbortSignal,
): Promise<RespuestaAdminTicketDetail> {
  if (!esAdminTicketIdValido(ticketId)) {
    throw new Error(
      "El identificador del comprobante es inválido.",
    );
  }

  return apiFetch<RespuestaAdminTicketDetail>(
    `/api/admin/tickets/${ticketId}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );
}

/**
 * Recuperar el archivo original desde el endpoint
 * administrativo protegido.
 *
 * No se utilizan rutas de almacenamiento ni URLs
 * proporcionadas por los participantes.
 */
export async function obtenerArchivoComprobanteAdmin(
  ticketId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  if (!esAdminTicketIdValido(ticketId)) {
    throw new Error(
      "El identificador del comprobante es inválido.",
    );
  }

  return apiFetchBlob(
    `/api/admin/tickets/${ticketId}/file`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );
}