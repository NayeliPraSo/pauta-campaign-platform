/**
 * Servicio de consulta administrativa de comprobantes.
 *
 * Reutiliza el cliente HTTP de la plataforma, incluyendo
 * las cookies de autenticación gestionadas por el backend.
 *
 * La búsqueda, los filtros y la paginación se ejecutan
 * en el servidor.
 */

import { apiFetch } from "./api";

import type {
  AdminTicketFilters,
  RespuestaAdminTickets,
} from "./adminTickets.types";

/**
 * Consultar una página de comprobantes.
 *
 * URLSearchParams codifica los parámetros de búsqueda.
 * Los filtros vacíos se omiten para respetar el contrato
 * de validación del backend.
 *
 * La señal de cancelación permite abandonar solicitudes
 * anteriores cuando se realiza una nueva consulta.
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