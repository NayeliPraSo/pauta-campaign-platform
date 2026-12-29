/**
 * Contratos de consulta administrativa de comprobantes.
 *
 * Representan las respuestas JSON del backend.
 * Los identificadores BIGINT y las fechas se reciben
 * como cadenas de texto.
 *
 * Estos contratos son independientes de los utilizados
 * por los participantes.
 */

/** Estados técnicos admitidos por el backend. */
export const ADMIN_TICKET_STATUSES = [
  "pending",
  "processing",
  "requires_review",
  "approved",
  "rejected",
] as const;

/** Estado administrativo de un comprobante. */
export type AdminTicketStatus =
  (typeof ADMIN_TICKET_STATUSES)[number];

/** Etiquetas utilizadas para presentar los estados en español. */
export const ADMIN_TICKET_STATUS_LABELS: Record<
  AdminTicketStatus,
  string
> = {
  pending: "Pendiente",
  processing: "En procesamiento",
  requires_review: "Requiere revisión",
  approved: "Aprobado",
  rejected: "Rechazado",
};

/** Cantidad inicial de comprobantes por página. */
export const DEFAULT_ADMIN_TICKET_LIMIT = 20;

/** Cantidades disponibles para la paginación. */
export const ADMIN_TICKET_PAGE_SIZES = [
  5,
  10,
  20,
  50,
  100,
] as const;

/** Parámetros utilizados para consultar la bandeja. */
export interface AdminTicketFilters {
  status: AdminTicketStatus | null;
  search: string;
  page: number;
  limit: number;
}

/** Información del participante asociado al comprobante. */
export interface AdminTicketParticipant {
  id: string;
  fullName: string;
  email: string;
}

/**
 * Información resumida de un comprobante.
 *
 * No incluye la respuesta OCR original, rutas físicas
 * ni detalles del historial de auditoría.
 */
export interface AdminTicketSummary {
  id: string;
  participant: AdminTicketParticipant;
  originalFilename: string;
  mimeType: string;
  status: AdminTicketStatus;
  merchantName: string | null;
  purchaseDate: string | null;
  totalAmount: number | null;
  currency: string | null;
  ticketNumber: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

/** Información de paginación proporcionada por el backend. */
export interface AdminTicketPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * Respuesta de GET /api/admin/tickets.
 *
 * La paginación se encuentra al mismo nivel que data,
 * de acuerdo con el contrato existente del controlador.
 */
export interface RespuestaAdminTickets {
  success: true;
  data: AdminTicketSummary[];
  pagination: AdminTicketPagination;
}