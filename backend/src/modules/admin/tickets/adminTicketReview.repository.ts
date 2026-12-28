/**
 * Repositorio de revisión administrativa de comprobantes.
 *
 * Centraliza las operaciones de escritura, el bloqueo de filas
 * y el registro de auditoría dentro de transacciones PostgreSQL.
 *
 * No modifica el archivo original, el hash, la respuesta OCR
 * ni la identidad del participante.
 */

import type { PoolClient } from "pg";

import { pool } from "../../../database/connection.js";

import type {
  TicketProduct,
} from "../../tickets/validation/types.js";

import type {
  AdminTicketStatus,
  AdminTicketMutationResult,
} from "./adminTickets.types.js";

/** Información necesaria para revisar un comprobante bloqueado. */
export interface LockedAdminTicket {
  id: string;
  status: AdminTicketStatus;
  merchant_name: string | null;
  purchase_date: string | null;
  total_amount: string | null;
  currency: string | null;
  ticket_number: string | null;
  corrected_products: TicketProduct[] | null;
  file_hash: string | null;
  ocr_data: unknown;
  rejection_reason: string | null;
  version: string;
}

/** Valores vigentes que pueden modificarse administrativamente. */
export interface AdminTicketUpdate {
  merchantName: string | null;
  purchaseDate: string | null;
  totalAmount: number | null;
  currency: string | null;
  ticketNumber: string | null;
  correctedProducts: TicketProduct[] | null;
  status: AdminTicketStatus;
  rejectionReason: string | null;
}

/** Información necesaria para registrar una intervención manual. */
export interface ManualTicketAuditInput {
  ticketId: string;
  reviewerId: string;
  previousStatus: AdminTicketStatus;
  newStatus: AdminTicketStatus;
  reason: string;
  metadata: Record<string, unknown>;
}

/**
 * Información de la última aprobación manual vigente.
 *
 * Los metadatos se mantienen como unknown porque contienen
 * información JSON que debe validarse antes de utilizarse.
 */
export interface AdminTicketApprovalAudit {
  id: string;
  reason: string;
  metadata: unknown;
}

/**
 * Ejecutar una operación administrativa dentro de una transacción.
 *
 * Si falla la actualización o el registro de auditoría,
 * se revierten todos los cambios realizados.
 */
export async function withAdminTicketTransaction<T>(
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  let discardConnection = false;

  try {
    await client.query("BEGIN");

    const result = await operation(client);

    await client.query("COMMIT");

    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Descartar conexiones potencialmente inconsistentes.
      discardConnection = true;
    }

    throw error;
  } finally {
    client.release(discardConnection);
  }
}

/**
 * Recuperar y bloquear el comprobante durante su revisión.
 *
 * FOR UPDATE impide que otra transacción modifique la misma
 * fila hasta que finalice la operación administrativa.
 */
export async function lockAdminTicket(
  client: PoolClient,
  ticketId: string,
): Promise<LockedAdminTicket | null> {
  const result = await client.query<LockedAdminTicket>(
    `
      SELECT
        id::text AS id,
        status,
        merchant_name,
        TO_CHAR(
          purchase_date,
          'YYYY-MM-DD'
        ) AS purchase_date,
        total_amount::text AS total_amount,
        currency,
        ticket_number,
        corrected_products,
        file_hash,
        ocr_data,
        rejection_reason,
        updated_at::text AS version
      FROM tickets
      WHERE id = $1
      FOR UPDATE
    `,
    [ticketId],
  );

  return result.rows[0] ?? null;
}

/**
 * Actualizar exclusivamente los campos autorizados.
 *
 * La intervención manual queda marcada en la misma escritura,
 * evitando que el procesamiento automático sobrescriba los datos.
 */
export async function updateAdminTicket(
  client: PoolClient,
  ticketId: string,
  update: AdminTicketUpdate,
): Promise<AdminTicketMutationResult> {
  const result =
    await client.query<AdminTicketMutationResult>(
      `
        UPDATE tickets
        SET
          merchant_name = $2,
          purchase_date = $3::date,
          total_amount = $4,
          currency = $5,
          ticket_number = $6,
          corrected_products = $7::jsonb,
          status = $8::text,
          rejection_reason = $9,
          reviewed_at = CASE
            WHEN $8::text IN ('approved', 'rejected')
              AND status <> $8::text
            THEN clock_timestamp()
            WHEN $8::text IN ('approved', 'rejected')
            THEN reviewed_at
            ELSE NULL
          END,
          manually_reviewed = TRUE,
          updated_at = GREATEST(
            clock_timestamp(),
            updated_at + INTERVAL '1 microsecond'
          )
        WHERE id = $1
        RETURNING
          id::text AS id,
          status,
          updated_at::text AS version
      `,
      [
        ticketId,
        update.merchantName,
        update.purchaseDate,
        update.totalAmount,
        update.currency,
        update.ticketNumber,
        update.correctedProducts === null
          ? null
          : JSON.stringify(update.correctedProducts),
        update.status,
        update.rejectionReason,
      ],
    );

  const ticket = result.rows[0];

  if (!ticket) {
    throw new Error(
      "No fue posible actualizar el comprobante.",
    );
  }

  return ticket;
}

/**
 * Registrar la intervención administrativa en el historial.
 *
 * Conserva el administrador responsable, la justificación,
 * los estados y los metadatos de la operación.
 */
export async function insertManualTicketAudit(
  client: PoolClient,
  input: ManualTicketAuditInput,
): Promise<void> {
  await client.query(
    `
      INSERT INTO ticket_reviews (
        ticket_id,
        previous_status,
        new_status,
        review_type,
        reviewer_id,
        reason,
        metadata
      )
      VALUES (
        $1,
        $2,
        $3,
        'manual',
        $4,
        $5,
        $6::jsonb
      )
    `,
    [
      input.ticketId,
      input.previousStatus,
      input.newStatus,
      input.reviewerId,
      input.reason,
      JSON.stringify(input.metadata),
    ],
  );
}
/**
 * Recuperar la aprobación manual vigente de un comprobante.
 *
 * Se consulta primero la última transición de estado para
 * evitar reutilizar excepciones correspondientes a decisiones
 * anteriores que hayan perdido su vigencia.
 *
 * Las correcciones que conservan el mismo estado no invalidan
 * por sí mismas la aprobación manual anterior.
 */
export async function findCurrentManualApproval(
  client: PoolClient,
  ticketId: string,
): Promise<AdminTicketApprovalAudit | null> {
  const result = await client.query<AdminTicketApprovalAudit>(
    `
      SELECT
        latest_review.id::text AS id,
        latest_review.reason,
        latest_review.metadata
      FROM (
        SELECT
          id,
          new_status,
          review_type,
          reviewer_id,
          reason,
          metadata
        FROM ticket_reviews
        WHERE ticket_id = $1
          AND previous_status IS DISTINCT FROM new_status
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      ) AS latest_review
      WHERE latest_review.new_status = 'approved'
        AND latest_review.review_type = 'manual'
        AND latest_review.reviewer_id IS NOT NULL
        AND latest_review.reason IS NOT NULL
        AND BTRIM(latest_review.reason) <> ''
    `,
    [ticketId],
  );

  return result.rows[0] ?? null;
}