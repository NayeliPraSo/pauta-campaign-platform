import { pool } from "../../database/connection.js";
import type { TicketData } from "./validation/types.js";

import {
  getRejectionRuleTypesFromMetadata,
  getTicketRejectionMessage,
} from "./ticketMessages.js";

export interface CreateTicketInput {
  participantId: string;
  originalFilename: string;
  filePath: string;
  mimeType: string;
  fileHash: string;
}

export interface CreatedTicket {
  id: string;
  participantId: string;
  status: string;
  createdAt: Date;
}

interface CreatedTicketRow {
  id: string;
  participant_id: string;
  status: string;
  created_at: Date;
}

export type CreateTicketQuery = (
  sql: string,
  values: readonly string[],
) => Promise<{
  rows: CreatedTicketRow[];
}>;

export async function createTicket(
  input: CreateTicketInput,
  query: CreateTicketQuery = (sql, values) =>
    pool.query<CreatedTicketRow>(sql, [...values]),
): Promise<CreatedTicket> {
  const result = await query(
    `
      INSERT INTO tickets (
        participant_id,
        original_filename,
        file_path,
        mime_type,
        file_hash,
        status
      )
      VALUES ($1, $2, $3, $4, $5, 'pending')
      RETURNING
        id::text AS id,
        participant_id::text AS participant_id,
        status,
        created_at
    `,
    [
      input.participantId,
      input.originalFilename,
      input.filePath,
      input.mimeType,
      input.fileHash,
    ],
  );

  const ticket = result.rows[0];

  if (!ticket) {
    throw new Error(
      "No fue posible recuperar el ticket registrado.",
    );
  }

  return {
    id: ticket.id,
    participantId: ticket.participant_id,
    status: ticket.status,
    createdAt: ticket.created_at,
  };
}
export interface ParticipantTicket {
  id: string;
  originalFilename: string;
  mimeType: string;
  status: string;
  createdAt: Date;
  merchantName: string | null;
  purchaseDate: string | null;
  totalAmount: number | null;
  currency: string | null;
  statusMessage: string | null;
}

interface ParticipantTicketRow {
  id: string;
  original_filename: string;
  mime_type: string;
  status: string;
  created_at: Date;
  merchant_name: string | null;
  purchase_date: string | null;
  total_amount: string | null;
  currency: string | null;

  // Metadatos internos de la última decisión
  // automática de rechazo del comprobante.
  rejection_metadata?: unknown;
}

export type ListParticipantTicketsQuery = (
  sql: string,
  values: readonly string[],
) => Promise<{
  rows: ParticipantTicketRow[];
}>;

function getParticipantTicketStatusMessage(
  status: string,
  rejectionMetadata?: unknown,
): string | null {
  switch (status) {
    case "approved":
      return "Tu comprobante fue aprobado.";

    case "rejected":
      return getTicketRejectionMessage(
        getRejectionRuleTypesFromMetadata(
          rejectionMetadata,
        ),
      );

    case "requires_review":
      return "Tu comprobante requiere una revisión adicional.";

    case "pending":
      return "Tu comprobante está pendiente de validación.";

    case "processing":
      return "Tu comprobante se encuentra en procesamiento.";

    default:
      return null;
  }
}

export async function listParticipantTickets(
  participantId: string,
  query: ListParticipantTicketsQuery = (sql, values) =>
    pool.query<ParticipantTicketRow>(sql, [...values]),
): Promise<ParticipantTicket[]> {
  const result = await query(
    `
      SELECT
        t.id::text AS id,
        t.original_filename,
        t.mime_type,
        t.status,
        t.created_at,
        t.merchant_name,
        TO_CHAR(t.purchase_date, 'YYYY-MM-DD') AS purchase_date,
        t.total_amount::text AS total_amount,
        t.currency,
        CASE
          WHEN t.status = 'rejected'
            AND latest_review.review_type = 'automatic'
            AND latest_review.new_status = 'rejected'
          THEN latest_review.metadata
          ELSE NULL
        END AS rejection_metadata
      FROM tickets AS t
      LEFT JOIN LATERAL (
        SELECT
          tr.review_type,
          tr.new_status,
          tr.metadata
        FROM ticket_reviews AS tr
        WHERE tr.ticket_id = t.id
          AND t.status = 'rejected'
        ORDER BY tr.created_at DESC, tr.id DESC
        LIMIT 1
      ) AS latest_review ON TRUE
      WHERE t.participant_id = $1
      ORDER BY t.created_at DESC, t.id DESC
    `,
    [participantId],
  );

  return result.rows.map((row) => ({
    id: row.id,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    status: row.status,
    createdAt: row.created_at,
    merchantName: row.merchant_name,
    purchaseDate: row.purchase_date,
    totalAmount:
      row.total_amount === null
        ? null
        : validAmount(Number(row.total_amount)),
    currency: row.currency,
    statusMessage: getParticipantTicketStatusMessage(
      row.status,
      row.rejection_metadata,
    ),
  }));
}

export interface SaveTicketOcrResultInput {
  ticketId: string;
  veryfiDocumentId: number;
  ocrData: Record<string, unknown>;
  normalizedData: TicketData;
}

interface SavedTicketOcrRow {
  id: string;
}

export type SaveTicketOcrResultQuery = (
  sql: string,
  values: readonly (string | number | null)[],
) => Promise<{
  rows: SavedTicketOcrRow[];
}>;

function validMerchant(value: string | null | undefined): string | null {
  if (!value || value.length > 255) return null;
  return value;
}

function validCurrency(value: string | null | undefined): string | null {
  if (!value || !/^[A-Z]{3}$/.test(value)) return null;
  return value;
}

function validAmount(value: number | null | undefined): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 9999999999.99 ||
    Math.abs(value * 100 - Math.round(value * 100)) > 1e-7
  ) {
    return null;
  }

  return value;
}

function validDate(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;

  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || year > 9999) return null;

  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);

  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? value
    : null;
}

export async function saveTicketOcrResult(
  input: SaveTicketOcrResultInput,
  query: SaveTicketOcrResultQuery = (sql, values) =>
    pool.query<SavedTicketOcrRow>(sql, [...values]),
): Promise<void> {
  if (
    !Number.isSafeInteger(input.veryfiDocumentId) ||
    input.veryfiDocumentId <= 0
  ) {
    throw new Error(
      "El identificador del documento Veryfi es inválido.",
    );
  }

  const normalized = input.normalizedData;

  const result = await query(
    `
      UPDATE tickets
      SET
        ocr_data = $2::jsonb,
        veryfi_document_id = $3,
        merchant_name = $4,
        purchase_date = $5::date,
        total_amount = $6,
        currency = $7,
        updated_at = NOW()
      WHERE id = $1
        AND status = 'pending'
        AND manually_reviewed = FALSE
      RETURNING id::text AS id
    `,
    [
      input.ticketId,
      JSON.stringify(input.ocrData),
      input.veryfiDocumentId,
      validMerchant(normalized.merchant_name),
      validDate(normalized.purchase_date),
      validAmount(normalized.total_amount),
      validCurrency(normalized.currency),
    ],
  );

  if (result.rows.length !== 1) {
    throw new Error(
      "No fue posible guardar el resultado OCR del ticket.",
    );
  }
}

export type AutomaticTicketDecisionStatus =
  | "approved"
  | "rejected"
  | "requires_review";

export interface RecordAutomaticTicketDecisionInput {
  ticketId: string;
  status: AutomaticTicketDecisionStatus;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

export interface TicketDecisionClient {
  query(
    sql: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
  release(): void;
}

export type TicketDecisionConnect =
  () => Promise<TicketDecisionClient>;

export async function recordAutomaticTicketDecision(
  input: RecordAutomaticTicketDecisionInput,
  connect: TicketDecisionConnect = () => pool.connect(),
): Promise<void> {
  if (!/^[1-9]\d*$/.test(input.ticketId)) {
    throw new Error("El identificador del ticket es inválido.");
  }

  if (
    input.status !== "approved" &&
    input.status !== "rejected" &&
    input.status !== "requires_review"
  ) {
    throw new Error("El estado de validación es inválido.");
  }

  const client = await connect();

  try {
    await client.query("BEGIN");

    const updated = await client.query(
      `
        UPDATE tickets
        SET
          status = $2::text,
          rejection_reason = CASE
            WHEN $2::text = 'rejected' THEN $3
            ELSE NULL
          END,
          reviewed_at = CASE
            WHEN $2::text IN ('approved', 'rejected') THEN NOW()
            ELSE NULL
          END,
          updated_at = NOW()
        WHERE id = $1
          AND status = 'pending'
          AND manually_reviewed = FALSE
        RETURNING id::text AS id
      `,
      [
        input.ticketId,
        input.status,
        input.reason ?? null,
      ],
    );

    if (updated.rows.length !== 1) {
      throw new Error(
        "El ticket no existe o ya no está pendiente.",
      );
    }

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
          'pending',
          $2,
          'automatic',
          NULL,
          $3,
          $4::jsonb
        )
      `,
      [
        input.ticketId,
        input.status,
        input.reason ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );

    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error(
        "No fue posible revertir la decisión automática:",
        rollbackError,
      );
    }

    throw error;
  } finally {
    client.release();
  }
}
