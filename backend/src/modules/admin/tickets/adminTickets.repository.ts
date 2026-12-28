/**
 * Consultas administrativas de comprobantes en PostgreSQL.
 *
 * Permite consultar la bandeja, los detalles, la evidencia OCR y el
 * historial de decisiones sin modificar los registros existentes.
 */

import { pool } from "../../../database/connection.js";

import type {
  AdminTicketDetail,
  AdminTicketFileReference,
  AdminTicketFilters,
  AdminTicketListResult,
  AdminTicketReview,
  AdminTicketStatus,
  AdminTicketSummary,
} from "./adminTickets.types.js";
import type {
  VeryfiDocument,
} from "@veryfi/veryfi-sdk/lib/types/VeryfiDocument";

import type {
  TicketProduct,
} from "../../tickets/validation/types.js";

import {
  normalizeVeryfiDocument,
} from "../../tickets/normalization/normalizeVeryfiDocument.js";

/** Representación interna de un comprobante consultado en PostgreSQL. */
interface AdminTicketRow {
  id: string;
  participant_id: string;
  participant_name: string;
  participant_email: string;
  original_filename: string;
  mime_type: string;
  status: AdminTicketStatus;
  merchant_name: string | null;
  purchase_date: string | null;
  total_amount: string | null;
  currency: string | null;
  ticket_number: string | null;
  created_at: Date;
  reviewed_at: Date | null;
}

/** Campos adicionales recuperados únicamente al consultar el detalle. */
interface AdminTicketDetailRow extends AdminTicketRow {
  veryfi_document_id: string | null;
  ocr_data: unknown;
  corrected_products: TicketProduct[] | null;
  version: string;
  rejection_reason: string | null;
  updated_at: Date;
  reviews: AdminTicketReview[];
}

/** Campos internos requeridos para recuperar el archivo original. */
interface AdminTicketFileRow {
  file_path: string;
  mime_type: string;
}

/** Columnas compartidas entre las consultas de listado y detalle. */
const SUMMARY_COLUMNS = `
  t.id::text AS id,
  p.id::text AS participant_id,
  p.full_name AS participant_name,
  p.email AS participant_email,
  t.original_filename,
  t.mime_type,
  t.status,
  t.merchant_name,
  TO_CHAR(t.purchase_date, 'YYYY-MM-DD') AS purchase_date,
  t.total_amount::text AS total_amount,
  t.currency,
  t.ticket_number,
  t.created_at,
  t.reviewed_at
`;

/**
 * Transformar los resultados de PostgreSQL al contrato administrativo.
 *
 * Los identificadores BIGINT se conservan como cadenas para evitar
 * pérdidas de precisión en JavaScript.
 */
function mapTicketSummary(
  row: AdminTicketRow,
): AdminTicketSummary {
  return {
    id: row.id,
    participant: {
      id: row.participant_id,
      fullName: row.participant_name,
      email: row.participant_email,
    },
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    status: row.status,
    merchantName: row.merchant_name,
    purchaseDate: row.purchase_date,
    totalAmount:
      row.total_amount === null
        ? null
        : Number(row.total_amount),
    currency: row.currency,
    ticketNumber: row.ticket_number,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
  };
}

/**
 * Construir las condiciones de búsqueda utilizando parámetros SQL.
 *
 * Los caracteres especiales de LIKE se escapan para interpretar
 * literalmente el texto introducido por el administrador.
 */
function buildTicketFilters(
  filters: AdminTicketFilters,
): {
  where: string;
  values: string[];
} {
  const conditions: string[] = [];
  const values: string[] = [];

  if (filters.status !== null) {
    values.push(filters.status);

    conditions.push(
      `t.status = $${values.length}`,
    );
  }

  if (filters.search !== "") {
    const escapedSearch = filters.search.replace(
      /[\\%_]/g,
      "\\$&",
    );

    values.push(`%${escapedSearch}%`);

    const searchParameter = `$${values.length}`;

    conditions.push(`
      (
        p.full_name ILIKE ${searchParameter}
        OR p.email ILIKE ${searchParameter}
        OR t.merchant_name ILIKE ${searchParameter}
        OR t.id::text ILIKE ${searchParameter}
      )
    `);
  }

  return {
    where:
      conditions.length > 0
        ? `WHERE ${conditions.join(" AND ")}`
        : "",
    values,
  };
}

/**
 * Consultar los comprobantes de la campaña con filtros y paginación.
 *
 * El conteo y el listado se ejecutan dentro de una transacción de
 * solo lectura con una misma instantánea de PostgreSQL, evitando
 * inconsistencias entre ambos resultados por registros simultáneos.
 */
export async function listAdminTickets(
  filters: AdminTicketFilters,
): Promise<AdminTicketListResult> {
  const { where, values } =
    buildTicketFilters(filters);

  const offset =
    (filters.page - 1) * filters.limit;

  const client = await pool.connect();

  let discardConnection = false;

  try {
    await client.query(
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );

    const countResult = await client.query<{
      total: string;
    }>(
      `
        SELECT COUNT(*)::text AS total
        FROM tickets AS t
        INNER JOIN participants AS p
          ON p.id = t.participant_id
        ${where}
      `,
      values,
    );

    const total = Number(
      countResult.rows[0]?.total ?? "0",
    );

    const result = await client.query<AdminTicketRow>(
      `
        SELECT ${SUMMARY_COLUMNS}
        FROM tickets AS t
        INNER JOIN participants AS p
          ON p.id = t.participant_id
        ${where}
        ORDER BY t.created_at DESC, t.id DESC
        LIMIT $${values.length + 1}
        OFFSET $${values.length + 2}
      `,
      [...values, filters.limit, offset],
    );

    await client.query("COMMIT");

    return {
      data: result.rows.map(mapTicketSummary),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.ceil(
          total / filters.limit,
        ),
      },
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // No devolver al pool una conexión potencialmente inconsistente.
      discardConnection = true;
    }

    throw error;
  } finally {
    client.release(discardConnection);
  }
}

/**
 * Recuperar el detalle del comprobante y su historial de decisiones.
 *
 * Una sola consulta conserva la consistencia entre el estado actual
 * y los registros de auditoría visibles en el momento de la lectura.
 * El LEFT JOIN permite conservar revisiones históricas sin administrador.
 *
 * Los productos corregidos tienen prioridad sobre los extraídos
 * originalmente por Veryfi, sin modificar la evidencia OCR.
 *
 * La versión conserva la precisión del timestamp de PostgreSQL
 * para detectar modificaciones administrativas concurrentes.
 */
export async function findAdminTicketById(
  id: string,
): Promise<AdminTicketDetail | null> {
  const result =
    await pool.query<AdminTicketDetailRow>(
      `
        SELECT
          ${SUMMARY_COLUMNS},
          t.veryfi_document_id,
          t.ocr_data,
          t.corrected_products,
          t.rejection_reason,
          t.updated_at,
          t.updated_at::text AS version,
          COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', tr.id::text,
                  'previousStatus', tr.previous_status,
                  'newStatus', tr.new_status,
                  'reviewType', tr.review_type,
                  'reviewerId', tr.reviewer_id::text,
                  'reviewerName', a.full_name,
                  'reason', tr.reason,
                  'metadata', tr.metadata,
                  'createdAt', tr.created_at
                )
                ORDER BY tr.created_at ASC, tr.id ASC
              )
              FROM ticket_reviews AS tr
              LEFT JOIN admins AS a
                ON a.id = tr.reviewer_id
                AND tr.review_type = 'manual'
              WHERE tr.ticket_id = t.id
            ),
            '[]'::jsonb
          ) AS reviews
        FROM tickets AS t
        INNER JOIN participants AS p
          ON p.id = t.participant_id
        WHERE t.id = $1
      `,
      [id],
    );

  const row = result.rows[0];

  if (!row) {
    return null;
  }

  // Recuperar los productos originales sin modificar
  // la respuesta OCR almacenada en PostgreSQL.
  const originalProducts =
    row.ocr_data !== null &&
    typeof row.ocr_data === "object" &&
    !Array.isArray(row.ocr_data)
      ? normalizeVeryfiDocument(
          row.ocr_data as VeryfiDocument,
        ).products ?? []
      : [];

  return {
    ...mapTicketSummary(row),
    veryfiDocumentId: row.veryfi_document_id,
    ocrData: row.ocr_data,
    correctedProducts: row.corrected_products,
    products: row.corrected_products ?? originalProducts,
    rejectionReason: row.rejection_reason,
    updatedAt: row.updated_at,
    version: row.version,
    reviews: row.reviews.map((review) => ({
      ...review,
      createdAt: new Date(review.createdAt),
    })),
  };
}

/**
 * Recuperar exclusivamente la referencia interna del archivo.
 *
 * La ruta se obtiene desde PostgreSQL y nunca desde un parámetro
 * de archivo proporcionado directamente por el cliente.
 */
export async function findAdminTicketFile(
  id: string,
): Promise<AdminTicketFileReference | null> {
  const result =
    await pool.query<AdminTicketFileRow>(
      `
        SELECT file_path, mime_type
        FROM tickets
        WHERE id = $1
      `,
      [id],
    );

  const row = result.rows[0];

  if (!row) {
    return null;
  }

  return {
    filePath: row.file_path,
    mimeType: row.mime_type,
  };
}