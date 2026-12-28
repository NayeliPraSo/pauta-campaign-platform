/**
 * Contratos utilizados por las consultas administrativas de comprobantes.
 *
 * Mantiene separados los datos administrativos de los contratos públicos
 * utilizados por los participantes.
 */

import type {
  TicketProduct,
} from "../../tickets/validation/types.js";
/** Estados de comprobantes admitidos por PostgreSQL. */
export const ADMIN_TICKET_STATUSES = [
  "pending",
  "processing",
  "requires_review",
  "approved",
  "rejected",
] as const;

/** Estado técnico de un comprobante. */
export type AdminTicketStatus =
  (typeof ADMIN_TICKET_STATUSES)[number];

/** Parámetros validados para consultar la bandeja administrativa. */
export interface AdminTicketFilters {
  status: AdminTicketStatus | null;
  search: string;
  page: number;
  limit: number;
}

/** Datos mínimos del participante necesarios para revisar un comprobante. */
export interface AdminTicketParticipant {
  id: string;
  fullName: string;
  email: string;
}

/** Información resumida de un comprobante en la bandeja administrativa. */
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
  createdAt: Date;
  reviewedAt: Date | null;
}

/** Información necesaria para navegar entre páginas de resultados. */
export interface AdminTicketPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Resultado de una consulta paginada de comprobantes. */
export interface AdminTicketListResult {
  data: AdminTicketSummary[];
  pagination: AdminTicketPagination;
}

/** Registro histórico de una decisión automática, manual o del sistema. */
export interface AdminTicketReview {
  id: string;
  previousStatus: AdminTicketStatus | null;
  newStatus: AdminTicketStatus;
  reviewType: "automatic" | "manual" | "system";
  reviewerId: string | null;
  reviewerName: string | null;
  reason: string | null;
  metadata: unknown;
  createdAt: Date;
}

/**
 * Información detallada para la revisión administrativa.
 *
 * Los datos OCR y metadatos se consideran información no confiable
 * procedente del proveedor o de registros históricos.
 */
export interface AdminTicketDetail extends AdminTicketSummary {
  veryfiDocumentId: string | null;
  ocrData: unknown;
  correctedProducts: TicketProduct[] | null;
  products: TicketProduct[];
  rejectionReason: string | null;
  updatedAt: Date;
  reviews: AdminTicketReview[];
  version: string;
}

/**
 * Referencia interna utilizada exclusivamente para recuperar archivos.
 *
 * Este contrato nunca debe devolverse directamente al cliente.
 */
export interface AdminTicketFileReference {
  filePath: string;
  mimeType: string;
}
/** Campos que pueden corregirse durante una revisión administrativa. */
export interface AdminTicketCorrection {
  merchantName?: string | null;
  purchaseDate?: string | null;
  totalAmount?: number | null;
  currency?: string | null;
  ticketNumber?: string | null;
  products?: TicketProduct[];
}

/** Solicitud de corrección con justificación y control de concurrencia. */
export interface AdminTicketCorrectionInput {
  changes: AdminTicketCorrection;
  reason: string;
  expectedVersion: string;
}

/** Decisiones que puede tomar un administrador. */
export type AdminTicketManualDecision =
  "approved" | "rejected";

/** Solicitud de decisión manual sobre un comprobante. */
export interface AdminTicketReviewInput {
  status: AdminTicketManualDecision;
  reason: string;
  expectedVersion: string;
}

/** Resultado de una modificación administrativa. */
export interface AdminTicketMutationResult {
  id: string;
  status: AdminTicketStatus;
  version: string;
}