/**
 * Contratos de consulta administrativa de comprobantes.
 *
 * Representan las respuestas JSON del backend.
 * Los identificadores BIGINT y las fechas se reciben
 * como cadenas de texto.
 */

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

/** Etiquetas de presentación de estados. */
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

export const DEFAULT_ADMIN_TICKET_LIMIT = 20;

export const ADMIN_TICKET_PAGE_SIZES = [
  5,
  10,
  20,
  50,
  100,
] as const;

/** Parámetros de consulta de comprobantes. */
export interface AdminTicketFilters {
  status: AdminTicketStatus | null;
  search: string;
  page: number;
  limit: number;
}

/** Participante asociado al comprobante. */
export interface AdminTicketParticipant {
  id: string;
  fullName: string;
  email: string;
}

/** Información resumida de la bandeja administrativa. */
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

/** Información de paginación devuelta por el backend. */
export interface AdminTicketPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Respuesta de GET /api/admin/tickets. */
export interface RespuestaAdminTickets {
  success: true;
  data: AdminTicketSummary[];
  pagination: AdminTicketPagination;
}

/** Producto extraído o corregido administrativamente. */
export interface AdminTicketProduct {
  description: string;
  quantity?: number;
  total?: number;
}

/** Registro histórico de revisión de un comprobante. */
export interface AdminTicketReview {
  id: string;
  previousStatus: AdminTicketStatus | null;
  newStatus: AdminTicketStatus;
  reviewType: "automatic" | "manual" | "system";
  reviewerId: string | null;
  reviewerName: string | null;
  reason: string | null;
  metadata: unknown;
  createdAt: string;
}

/**
 * Información detallada de un comprobante.
 *
 * La respuesta OCR y los metadatos históricos se
 * mantienen como datos desconocidos y no confiables.
 *
 * version contiene la versión opaca proporcionada
 * por PostgreSQL y no debe reconstruirse en el cliente.
 */
export interface AdminTicketDetail extends AdminTicketSummary {
  veryfiDocumentId: string | null;
  ocrData: unknown;
  correctedProducts: AdminTicketProduct[] | null;
  products: AdminTicketProduct[];
  rejectionReason: string | null;
  updatedAt: string;
  reviews: AdminTicketReview[];
  version: string;
}

/** Respuesta de GET /api/admin/tickets/:id. */
export interface RespuestaAdminTicketDetail {
  success: true;
  data: AdminTicketDetail;
}