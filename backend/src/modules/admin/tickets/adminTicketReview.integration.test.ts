
/**
 * Pruebas de integración de la revisión administrativa
 * de comprobantes.
 *
 * Utilizan PostgreSQL y los servicios reales del backend,
 * sin realizar solicitudes externas a Veryfi.
 *
 * Las reglas originales se conservan en memoria y se
 * restauran al finalizar. Los registros temporales se
 * eliminan utilizando sus identificadores.
 *
 * Ejecutar exclusivamente en un ambiente de pruebas.
 */

import "dotenv/config";

import assert from "node:assert/strict";
import { randomUUID, randomInt } from "node:crypto";
import {
  describe,
  it,
  before,
  after,
  beforeEach,
  afterEach,
} from "node:test";

import { pool } from "../../../database/connection.js";

import { calculateBufferHash } from "../../tickets/utils/fileHash.js";

import type {
  ValidationRuleType,
  ValidationFailureAction,
  TicketProduct,
} from "../../tickets/validation/types.js";

import type {
  AdminTicketStatus,
} from "./adminTickets.types.js";

import {
  correctAdminTicket,
  reviewAdminTicket,
  AdminTicketConflictError,
  AdminTicketApprovalError,
  AdminTicketNotFoundError,
} from "./adminTicketReview.service.js";

import {
  saveTicketOcrResult,
  recordAutomaticTicketDecision,
} from "../../tickets/tickets.repository.js";

// ============================================================
// CONTRATOS INTERNOS
// ============================================================

interface TestValidationRule {
  ruleType: ValidationRuleType;
  configuration?: Record<string, unknown>;
  failureAction?: ValidationFailureAction;
}

interface OriginalValidationRule {
  id: string;
  rule_type: string;
  configuration: Record<string, unknown>;
  failure_action: ValidationFailureAction;
  is_enabled: boolean;
  updated_at: string;
}

interface TestTicketOptions {
  status?: AdminTicketStatus;
  merchantName?: string | null;
  purchaseDate?: string | null;
  totalAmount?: number | null;
  currency?: string | null;
  ticketNumber?: string | null;
  fileHash?: string | null;
  veryfiDocumentId?: string | null;
  ocrData?: Record<string, unknown> | null;
  correctedProducts?: TicketProduct[] | null;
  rejectionReason?: string | null;
  manuallyReviewed?: boolean;
}

interface TestTicketRow {
  id: string;
  participant_id: string;
  status: AdminTicketStatus;
  merchant_name: string | null;
  purchase_date: string | null;
  total_amount: string | null;
  currency: string | null;
  ticket_number: string | null;
  file_hash: string | null;
  veryfi_document_id: string | null;
  ocr_data: unknown;
  corrected_products: TicketProduct[] | null;
  rejection_reason: string | null;
  manually_reviewed: boolean;
  reviewed_at: string | null;
  version: string;
}

interface TestTicketReviewRow {
  id: string;
  ticket_id: string;
  previous_status: AdminTicketStatus | null;
  new_status: AdminTicketStatus;
  review_type: "automatic" | "manual" | "system";
  reviewer_id: string | null;
  reason: string | null;
  metadata: unknown;
  created_at: string;
}

// ============================================================
// CONSTANTES Y FUNCIONES AUXILIARES
// ============================================================

const REVIEW_REASON =
  "Información verificada mediante revisión administrativa.";

const FRAUD_RULE: TestValidationRule = {
  ruleType: "fraud_detection",
  failureAction: "rejected",
};

const DUPLICATE_RULE: TestValidationRule = {
  ruleType: "duplicate_ticket",
  failureAction: "rejected",
};

const DEFAULT_PRODUCTS: TicketProduct[] = [
  {
    description: "Coca-Cola 600 ml",
    quantity: 2,
    total: 50,
  },
  {
    description: "Otros productos",
    quantity: 1,
    total: 150,
  },
];

/**
 * Generar un identificador numérico ficticio de Veryfi.
 * No se realizan solicitudes al proveedor OCR.
 */
function createVeryfiDocumentId(): number {
  return randomInt(1000000000, 999999999999);
}

/**
 * Preparar una respuesta OCR ficticia con información
 * suficiente para evaluar fraude y duplicidad.
 */
function createOcrData(
  fraudDecision:
    | "Not Fraud"
    | "Fraud"
    | "Requires Review" = "Not Fraud",
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: createVeryfiDocumentId(),
    vendor: {
      name: "Walmart",
    },
    date: "2026-12-15",
    total: 200,
    currency_code: "MXN",
    is_duplicate: false,
    line_items: DEFAULT_PRODUCTS,
    meta: {
      fraud: {
        decision: fraudDecision,
      },
      duplicates: [],
    },
    ...extra,
  };
}

/**
 * Comprobar que un valor recuperado desde JSONB
 * corresponde a un objeto antes de consultar sus campos.
 */
function requireObject(
  value: unknown,
): Record<string, unknown> {
  assert.ok(
    value !== null &&
      typeof value === "object" &&
      !Array.isArray(value),
  );

  return value as Record<string, unknown>;
}

/**
 * Comprobar la estructura básica de una revisión manual.
 */
function assertManualReview(
  review: TestTicketReviewRow | undefined,
  ticketId: string,
  adminId: string,
  previousStatus: AdminTicketStatus,
  newStatus: AdminTicketStatus,
  reason: string,
  action: "correction" | "approval" | "rejection",
): Record<string, unknown> {
  assert.ok(review);

  assert.equal(review.ticket_id, ticketId);
  assert.equal(review.review_type, "manual");
  assert.equal(review.reviewer_id, adminId);
  assert.equal(review.previous_status, previousStatus);
  assert.equal(review.new_status, newStatus);
  assert.equal(review.reason, reason);

  const metadata = requireObject(review.metadata);

  assert.equal(metadata.action, action);

  return metadata;
}

// ============================================================
// PROTECCIÓN DEL ENTORNO
// ============================================================

/**
 * Verificar que las pruebas se ejecutan explícitamente
 * contra la base de datos local autorizada.
 */
async function assertIntegrationEnvironment(): Promise<void> {
  assert.equal(
    process.env.RUN_ADMIN_TICKET_INTEGRATION_TESTS,
    "true",
    "Las pruebas de integración no están autorizadas.",
  );

  assert.notEqual(
    process.env.NODE_ENV,
    "production",
    "No se permite ejecutar estas pruebas en producción.",
  );

  const expectedDatabase =
    process.env.ADMIN_TICKET_TEST_DB_NAME;

  assert.ok(
    expectedDatabase,
    "Debes indicar la base de datos autorizada.",
  );

  const database = await pool.query<{
    database: string;
  }>(
    "SELECT current_database() AS database",
  );

  assert.equal(
    database.rows[0]?.database,
    expectedDatabase,
    "La conexión no corresponde a la base de datos autorizada.",
  );

  const migration = await pool.query<{
    exists: boolean;
  }>(
    `SELECT EXISTS (
       SELECT 1
       FROM schema_migrations
       WHERE version = $1
     ) AS exists`,
    ["010_add_ticket_manual_review.sql"],
  );

  assert.equal(
    migration.rows[0]?.exists,
    true,
    "La migración 010 debe estar aplicada.",
  );
}

// ============================================================
// PREPARACIÓN Y LIMPIEZA DE DATOS
// ============================================================

/**
 * Administrar los registros temporales y conservar
 * las reglas originales durante la ejecución.
 */
class AdminTicketTestFixture {
  private readonly executionId = randomUUID();

  private readonly participantIds: string[] = [];
  private readonly adminIds: string[] = [];
  private readonly ticketIds: string[] = [];
  private readonly createdRuleIds: string[] = [];

  private originalRules:
    OriginalValidationRule[] | null = null;

  /**
   * Crear un participante temporal independiente.
   */
  async createParticipant(): Promise<string> {
    const result = await pool.query<{ id: string }>(
      `INSERT INTO participants (
         full_name,
         email,
         password_hash
       )
       VALUES ($1, $2, $3)
       RETURNING id::text AS id`,
      [
        "Participante de integración administrativa",
        `participant-${this.executionId}-${randomUUID()}@example.invalid`,
        "NO_VALID_PASSWORD_HASH_TEST_ONLY",
      ],
    );

    const id = result.rows[0]?.id;

    assert.ok(id);

    this.participantIds.push(id);

    return id;
  }

  /**
   * Crear un administrador temporal para las revisiones.
   */
  async createAdmin(): Promise<string> {
    const result = await pool.query<{ id: string }>(
      `INSERT INTO admins (
         full_name,
         email,
         password_hash
       )
       VALUES ($1, $2, $3)
       RETURNING id::text AS id`,
      [
        "Administrador de integración",
        `admin-${this.executionId}-${randomUUID()}@example.invalid`,
        "NO_VALID_PASSWORD_HASH_TEST_ONLY",
      ],
    );

    const id = result.rows[0]?.id;

    assert.ok(id);

    this.adminIds.push(id);

    return id;
  }

  /**
   * Crear un comprobante con datos controlados.
   *
   * Los valores undefined utilizan valores predeterminados.
   * Los valores null representan información ausente.
   */
  async createTicket(
    participantId: string,
    options: TestTicketOptions = {},
  ): Promise<TestTicketRow> {
    assert.ok(
      this.participantIds.includes(participantId),
    );

    const reference = randomUUID();

    const fileHash =
      options.fileHash === undefined
        ? calculateBufferHash(
            Buffer.from(
              `admin-ticket:${this.executionId}:${reference}`,
            ),
          )
        : options.fileHash;

    const result = await pool.query<{ id: string }>(
      `INSERT INTO tickets (
         participant_id,
         original_filename,
         file_path,
         mime_type,
         status,
         merchant_name,
         purchase_date,
         total_amount,
         currency,
         ticket_number,
         file_hash,
         veryfi_document_id,
         ocr_data,
         corrected_products,
         rejection_reason,
         manually_reviewed
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6, $7, $8,
         $9, $10, $11, $12,
         $13::jsonb, $14::jsonb,
         $15, $16
       )
       RETURNING id::text AS id`,
      [
        participantId,
        `ticket-${reference}.png`,
        `/tmp/admin-ticket-${reference}.png`,
        "image/png",
        options.status ?? "requires_review",

        options.merchantName === undefined
          ? "Walmart"
          : options.merchantName,

        options.purchaseDate === undefined
          ? "2026-12-15"
          : options.purchaseDate,

        options.totalAmount === undefined
          ? 200
          : options.totalAmount,

        options.currency === undefined
          ? "MXN"
          : options.currency,

        options.ticketNumber === undefined
          ? reference
          : options.ticketNumber,

        fileHash,

        options.veryfiDocumentId ?? null,

        options.ocrData == null
          ? null
          : JSON.stringify(options.ocrData),

        options.correctedProducts == null
          ? null
          : JSON.stringify(options.correctedProducts),

        options.rejectionReason ?? null,

        options.manuallyReviewed ?? false,
      ],
    );

    const id = result.rows[0]?.id;

    assert.ok(id);

    this.ticketIds.push(id);

    return this.getTicket(id);
  }

  /**
   * Consultar directamente PostgreSQL para comprobar
   * los cambios persistidos por el servicio.
   */
  async getTicket(
    ticketId: string,
  ): Promise<TestTicketRow> {
    assert.ok(this.ticketIds.includes(ticketId));

    const result = await pool.query<TestTicketRow>(
      `SELECT
         id::text AS id,
         participant_id::text AS participant_id,
         status,
         merchant_name,
         TO_CHAR(
           purchase_date,
           'YYYY-MM-DD'
         ) AS purchase_date,
         total_amount::text AS total_amount,
         currency,
         ticket_number,
         file_hash,
         veryfi_document_id,
         ocr_data,
         corrected_products,
         rejection_reason,
         manually_reviewed,
         reviewed_at::text AS reviewed_at,
         updated_at::text AS version
       FROM tickets
       WHERE id = $1`,
      [ticketId],
    );

    const ticket = result.rows[0];

    assert.ok(ticket);

    return ticket;
  }

  /**
   * Consultar el historial de auditoría en orden cronológico.
   */
  async getReviews(
    ticketId: string,
  ): Promise<TestTicketReviewRow[]> {
    assert.ok(this.ticketIds.includes(ticketId));

    const result =
      await pool.query<TestTicketReviewRow>(
        `SELECT
           id::text AS id,
           ticket_id::text AS ticket_id,
           previous_status,
           new_status,
           review_type,
           reviewer_id::text AS reviewer_id,
           reason,
           metadata,
           created_at::text AS created_at
         FROM ticket_reviews
         WHERE ticket_id = $1
         ORDER BY created_at ASC, id ASC`,
        [ticketId],
      );

    return result.rows;
  }

  /**
   * Conservar las reglas originales únicamente en memoria.
   */
  async saveOriginalRules(): Promise<void> {
    assert.equal(this.originalRules, null);

    const result =
      await pool.query<OriginalValidationRule>(
        `SELECT
           id::text AS id,
           rule_type,
           configuration,
           failure_action,
           is_enabled,
           updated_at::text AS updated_at
         FROM validation_rules
         ORDER BY id ASC`,
      );

    this.originalRules = result.rows;
  }

  /**
   * Activar exclusivamente las reglas necesarias
   * para el escenario actual.
   */
  async configureRules(
    rules: TestValidationRule[],
  ): Promise<void> {
    assert.notEqual(this.originalRules, null);

    assert.equal(
      new Set(rules.map((rule) => rule.ruleType)).size,
      rules.length,
      "No se permiten reglas repetidas.",
    );

    const client = await pool.connect();

    const insertedIds: string[] = [];

    let discardConnection = false;

    try {
      await client.query("BEGIN");

      await client.query(
        `UPDATE validation_rules
         SET
           is_enabled = FALSE,
           updated_at = clock_timestamp()
         WHERE is_enabled = TRUE`,
      );

      for (const rule of rules) {
        const existing = await client.query<{
          id: string;
        }>(
          `SELECT id::text AS id
           FROM validation_rules
           WHERE rule_type = $1`,
          [rule.ruleType],
        );

        const existingId = existing.rows[0]?.id;

        if (existingId) {
          await client.query(
            `UPDATE validation_rules
             SET
               configuration = $2::jsonb,
               failure_action = $3,
               is_enabled = TRUE,
               updated_at = clock_timestamp()
             WHERE id = $1`,
            [
              existingId,
              JSON.stringify(rule.configuration ?? {}),
              rule.failureAction ?? "requires_review",
            ],
          );

          continue;
        }

        const inserted = await client.query<{
          id: string;
        }>(
          `INSERT INTO validation_rules (
             rule_type,
             configuration,
             failure_action,
             is_enabled
           )
           VALUES ($1, $2::jsonb, $3, TRUE)
           RETURNING id::text AS id`,
          [
            rule.ruleType,
            JSON.stringify(rule.configuration ?? {}),
            rule.failureAction ?? "requires_review",
          ],
        );

        const id = inserted.rows[0]?.id;

        assert.ok(id);

        insertedIds.push(id);
      }

      await client.query("COMMIT");

      this.createdRuleIds.push(...insertedIds);
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        discardConnection = true;
      }

      throw error;
    } finally {
      client.release(discardConnection);
    }
  }

  /**
   * Restaurar los valores originales y eliminar únicamente
   * las reglas creadas durante las pruebas.
   */
  async restoreOriginalRules(): Promise<void> {
    if (this.originalRules === null) {
      return;
    }

    const client = await pool.connect();

    let discardConnection = false;

    try {
      await client.query("BEGIN");

      await client.query(
        `DELETE FROM validation_rules
         WHERE id = ANY($1::bigint[])`,
        [this.createdRuleIds],
      );

      for (const rule of this.originalRules) {
        const result = await client.query(
          `UPDATE validation_rules
           SET
             configuration = $2::jsonb,
             failure_action = $3,
             is_enabled = $4,
             updated_at = $5::timestamptz
           WHERE id = $1`,
          [
            rule.id,
            JSON.stringify(rule.configuration),
            rule.failure_action,
            rule.is_enabled,
            rule.updated_at,
          ],
        );

        assert.equal(result.rowCount, 1);
      }

      await client.query("COMMIT");

      this.originalRules = null;
      this.createdRuleIds.length = 0;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        discardConnection = true;
      }

      throw error;
    } finally {
      client.release(discardConnection);
    }
  }

  /**
   * Eliminar exclusivamente los registros temporales,
   * respetando las restricciones de integridad referencial.
   */
  async cleanup(): Promise<void> {
    if (
      this.ticketIds.length === 0 &&
      this.adminIds.length === 0 &&
      this.participantIds.length === 0
    ) {
      return;
    }

    const client = await pool.connect();

    let discardConnection = false;

    try {
      await client.query("BEGIN");

      await client.query(
        `DELETE FROM ticket_reviews
         WHERE ticket_id = ANY($1::bigint[])`,
        [this.ticketIds],
      );

      await client.query(
        `DELETE FROM tickets
         WHERE id = ANY($1::bigint[])`,
        [this.ticketIds],
      );

      await client.query(
        `DELETE FROM admins
         WHERE id = ANY($1::bigint[])`,
        [this.adminIds],
      );

      await client.query(
        `DELETE FROM participants
         WHERE id = ANY($1::bigint[])`,
        [this.participantIds],
      );

      await client.query("COMMIT");

      this.ticketIds.length = 0;
      this.adminIds.length = 0;
      this.participantIds.length = 0;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        discardConnection = true;
      }

      throw error;
    } finally {
      client.release(discardConnection);
    }
  }
}

// ============================================================
// PRUEBAS DE INTEGRACIÓN
// ============================================================

describe(
  "Integración de la revisión administrativa de comprobantes",
  {
    concurrency: false,
    skip:
      process.env.RUN_ADMIN_TICKET_INTEGRATION_TESTS !==
      "true",
  },
  () => {
    const fixture = new AdminTicketTestFixture();

    let participantId: string;
    let adminId: string;

    // ========================================================
    // CICLO DE VIDA
    // ========================================================

    before(async () => {
      await assertIntegrationEnvironment();

      await fixture.saveOriginalRules();
    });

    beforeEach(async () => {
      participantId = await fixture.createParticipant();

      adminId = await fixture.createAdmin();
    });

    afterEach(async () => {
      await fixture.cleanup();
    });

    after(async () => {
      try {
        await fixture.restoreOriginalRules();
      } finally {
        try {
          await fixture.cleanup();
        } finally {
          await pool.end();
        }
      }
    });

    /**
     * Aprobar un comprobante utilizando el servicio real.
     */
    async function approve(ticket: TestTicketRow) {
      return reviewAdminTicket(
        ticket.id,
        adminId,
        {
          expectedVersion: ticket.version,
          reason: REVIEW_REASON,
          status: "approved",
        },
      );
    }

    /**
     * Rechazar un comprobante utilizando el servicio real.
     */
    async function reject(ticket: TestTicketRow) {
      return reviewAdminTicket(
        ticket.id,
        adminId,
        {
          expectedVersion: ticket.version,
          reason: REVIEW_REASON,
          status: "rejected",
        },
      );
    }

    /**
     * Comprobar que una operación fallida no modificó
     * el comprobante ni generó registros de auditoría.
     */
    async function assertUnchanged(
      ticket: TestTicketRow,
      expectedReviews = 0,
    ): Promise<void> {
      assert.deepEqual(
        await fixture.getTicket(ticket.id),
        ticket,
      );

      const reviews = await fixture.getReviews(ticket.id);

      assert.equal(reviews.length, expectedReviews);
    }

    // ========================================================
    // CORRECCIONES ADMINISTRATIVAS
    // ========================================================

    it(
      "permite corregir todos los campos autorizados y conserva la evidencia OCR",
      async () => {
        await fixture.configureRules([]);

        const originalOcr = createOcrData();

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "requires_review",
            merchantName: "Comercio incorrecto",
            purchaseDate: "2026-12-14",
            totalAmount: 120,
            currency: "USD",
            ticketNumber: "OCR-001",
            veryfiDocumentId: String(originalOcr.id),
            ocrData: originalOcr,
          },
        );

        const result = await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              merchantName: "Walmart",
              purchaseDate: "2026-12-15",
              totalAmount: 200,
              currency: "MXN",
              ticketNumber: "CORREGIDO-001",
              products: DEFAULT_PRODUCTS,
            },
          },
        );

        const updated = await fixture.getTicket(ticket.id);

        assert.equal(result.id, ticket.id);
        assert.equal(result.status, "requires_review");

        assert.equal(updated.merchant_name, "Walmart");
        assert.equal(updated.purchase_date, "2026-12-15");
        assert.equal(updated.total_amount, "200.00");
        assert.equal(updated.currency, "MXN");
        assert.equal(updated.ticket_number, "CORREGIDO-001");

        assert.deepEqual(
          updated.corrected_products,
          DEFAULT_PRODUCTS,
        );

        assert.equal(updated.status, "requires_review");
        assert.equal(updated.manually_reviewed, true);

        assert.equal(updated.version, result.version);
        assert.notEqual(updated.version, ticket.version);

        // Los datos originales no deben modificarse.
        assert.deepEqual(updated.ocr_data, ticket.ocr_data);
        assert.equal(updated.file_hash, ticket.file_hash);

        assert.equal(
          updated.participant_id,
          ticket.participant_id,
        );

        assert.equal(
          updated.veryfi_document_id,
          ticket.veryfi_document_id,
        );

        assert.equal(updated.reviewed_at, ticket.reviewed_at);

        const reviews = await fixture.getReviews(ticket.id);

        assert.equal(reviews.length, 1);

        const metadata = assertManualReview(
          reviews[0],
          ticket.id,
          adminId,
          "requires_review",
          "requires_review",
          REVIEW_REASON,
          "correction",
        );

        const before = requireObject(metadata.before);
        const after = requireObject(metadata.after);

        assert.equal(before.merchantName, "Comercio incorrecto");
        assert.equal(before.totalAmount, 120);
        assert.equal(before.ticketNumber, "OCR-001");

        assert.equal(after.merchantName, "Walmart");
        assert.equal(after.totalAmount, 200);
        assert.equal(after.ticketNumber, "CORREGIDO-001");

        assert.deepEqual(
          after.correctedProducts,
          DEFAULT_PRODUCTS,
        );
      },
    );

    it(
      "permite una corrección parcial sin sobrescribir otros campos",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            totalAmount: 120,
            correctedProducts: DEFAULT_PRODUCTS,
          },
        );

        const result = await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              totalAmount: 200,
            },
          },
        );

        const updated = await fixture.getTicket(ticket.id);

        assert.notEqual(result.version, ticket.version);

        assert.deepEqual(updated, {
          ...ticket,
          total_amount: "200.00",
          manually_reviewed: true,
          version: result.version,
        });

        const reviews = await fixture.getReviews(ticket.id);

        assert.equal(reviews.length, 1);
      },
    );

    it(
      "permite establecer campos opcionales como null",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
        );

        const result = await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              merchantName: null,
              purchaseDate: null,
              totalAmount: null,
              currency: null,
              ticketNumber: null,
            },
          },
        );

        const updated = await fixture.getTicket(ticket.id);

        assert.equal(updated.merchant_name, null);
        assert.equal(updated.purchase_date, null);
        assert.equal(updated.total_amount, null);
        assert.equal(updated.currency, null);
        assert.equal(updated.ticket_number, null);

        assert.equal(updated.manually_reviewed, true);
        assert.equal(updated.version, result.version);

        assert.deepEqual(updated.ocr_data, ticket.ocr_data);
        assert.equal(updated.file_hash, ticket.file_hash);
      },
    );

    it(
      "permite reemplazar los productos corregidos por un arreglo vacío",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData(),
            correctedProducts: DEFAULT_PRODUCTS,
          },
        );

        await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              products: [],
            },
          },
        );

        const updated = await fixture.getTicket(ticket.id);

        assert.deepEqual(updated.corrected_products, []);
        assert.deepEqual(updated.ocr_data, ticket.ocr_data);
      },
    );

    for (const status of ["pending", "rejected"] as const) {
      it(
        `permite corregir un comprobante en estado ${status}`,
        async () => {
          await fixture.configureRules([]);

          const ticket = await fixture.createTicket(
            participantId,
            {
              status,
              merchantName: "Comercio incorrecto",
              rejectionReason:
                status === "rejected"
                  ? "Motivo de rechazo original."
                  : null,
            },
          );

          const result = await correctAdminTicket(
            ticket.id,
            adminId,
            {
              expectedVersion: ticket.version,
              reason: REVIEW_REASON,
              changes: {
                merchantName: "Walmart",
              },
            },
          );

          const updated = await fixture.getTicket(ticket.id);

          assert.equal(updated.merchant_name, "Walmart");
          assert.equal(updated.status, status);
          assert.equal(result.status, status);

          assert.equal(
            updated.rejection_reason,
            ticket.rejection_reason,
          );

          assert.equal(updated.manually_reviewed, true);

          const reviews = await fixture.getReviews(ticket.id);

          assert.equal(reviews.length, 1);

          assertManualReview(
            reviews[0],
            ticket.id,
            adminId,
            status,
            status,
            REVIEW_REASON,
            "correction",
          );
        },
      );
    }

    it(
      "impide corregir un comprobante durante su procesamiento",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "processing",
          },
        );

        await assert.rejects(
          () =>
            correctAdminTicket(
              ticket.id,
              adminId,
              {
                expectedVersion: ticket.version,
                reason: REVIEW_REASON,
                changes: {
                  merchantName: "Otro comercio",
                },
              },
            ),
          AdminTicketConflictError,
        );

        await assertUnchanged(ticket);
      },
    );

    // ========================================================
    // APROBACIONES ADMINISTRATIVAS
    // ========================================================

    for (
      const status of [
        "pending",
        "requires_review",
        "rejected",
      ] as const
    ) {
      it(
        `permite aprobar un comprobante válido en estado ${status}`,
        async () => {
          await fixture.configureRules([
            DUPLICATE_RULE,
            FRAUD_RULE,
          ]);

          const ticket = await fixture.createTicket(
            participantId,
            {
              status,
              ocrData: createOcrData(),
              rejectionReason:
                status === "rejected"
                  ? "Motivo de rechazo anterior."
                  : null,
            },
          );

          const result = await approve(ticket);

          const updated = await fixture.getTicket(ticket.id);

          assert.equal(result.status, "approved");
          assert.equal(updated.status, "approved");
          assert.equal(updated.rejection_reason, null);
          assert.equal(updated.manually_reviewed, true);

          assert.ok(updated.reviewed_at);

          assert.equal(updated.version, result.version);
          assert.notEqual(updated.version, ticket.version);

          assert.deepEqual(updated.ocr_data, ticket.ocr_data);

          const reviews = await fixture.getReviews(ticket.id);

          assert.equal(reviews.length, 1);

          const metadata = assertManualReview(
            reviews[0],
            ticket.id,
            adminId,
            status,
            "approved",
            REVIEW_REASON,
            "approval",
          );

          const validation = requireObject(
            metadata.validation,
          );

          assert.equal(validation.canApprove, true);
          assert.equal(validation.fraudOverride, false);
          assert.deepEqual(validation.blockingResults, []);
        },
      );
    }

    it(
      "impide aprobar un comprobante sin reglas activas",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
        );

        await assert.rejects(
          () => approve(ticket),
          AdminTicketApprovalError,
        );

        await assertUnchanged(ticket);
      },
    );

    it(
      "impide aprobar nuevamente un comprobante aprobado",
      async () => {
        await fixture.configureRules([FRAUD_RULE]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "approved",
            ocrData: createOcrData(),
          },
        );

        await assert.rejects(
          () => approve(ticket),
          AdminTicketConflictError,
        );

        await assertUnchanged(ticket);
      },
    );

    it(
      "impide aprobar un comprobante en procesamiento",
      async () => {
        await fixture.configureRules([FRAUD_RULE]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "processing",
            ocrData: createOcrData(),
          },
        );

        await assert.rejects(
          () => approve(ticket),
          AdminTicketConflictError,
        );

        await assertUnchanged(ticket);
      },
    );

    // ========================================================
    // RECHAZOS ADMINISTRATIVOS
    // ========================================================

    for (
      const status of [
        "pending",
        "requires_review",
        "approved",
      ] as const
    ) {
      it(
        `permite rechazar un comprobante en estado ${status}`,
        async () => {
          await fixture.configureRules([]);

          const ticket = await fixture.createTicket(
            participantId,
            {
              status,
              ocrData: createOcrData(),
            },
          );

          const result = await reject(ticket);

          const updated = await fixture.getTicket(ticket.id);

          assert.equal(result.status, "rejected");
          assert.equal(updated.status, "rejected");
          assert.equal(updated.rejection_reason, REVIEW_REASON);
          assert.equal(updated.manually_reviewed, true);

          assert.ok(updated.reviewed_at);

          assert.equal(updated.version, result.version);
          assert.notEqual(updated.version, ticket.version);

          assert.deepEqual(updated.ocr_data, ticket.ocr_data);

          const reviews = await fixture.getReviews(ticket.id);

          assert.equal(reviews.length, 1);

          assertManualReview(
            reviews[0],
            ticket.id,
            adminId,
            status,
            "rejected",
            REVIEW_REASON,
            "rejection",
          );
        },
      );
    }

    for (
      const status of [
        "processing",
        "rejected",
      ] as const
    ) {
      it(
        `impide rechazar un comprobante en estado ${status}`,
        async () => {
          await fixture.configureRules([]);

          const ticket = await fixture.createTicket(
            participantId,
            {
              status,
            },
          );

          await assert.rejects(
            () => reject(ticket),
            AdminTicketConflictError,
          );

          await assertUnchanged(ticket);
        },
      );
    }

    // ========================================================
    // REEVALUACIÓN DE COMPROBANTES APROBADOS
    // ========================================================

    it(
      "conserva la aprobación cuando la corrección sigue cumpliendo las reglas",
      async () => {
        await fixture.configureRules([
          FRAUD_RULE,
          DUPLICATE_RULE,
        ]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData(),
          },
        );

        await approve(ticket);

        const approved = await fixture.getTicket(ticket.id);

        const result = await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: approved.version,
            reason: REVIEW_REASON,
            changes: {
              ticketNumber: "FOLIO-CORREGIDO",
            },
          },
        );

        const updated = await fixture.getTicket(ticket.id);

        assert.equal(result.status, "approved");
        assert.equal(updated.status, "approved");

        assert.equal(
          updated.reviewed_at,
          approved.reviewed_at,
        );

        assert.equal(
          updated.ticket_number,
          "FOLIO-CORREGIDO",
        );

        const reviews = await fixture.getReviews(ticket.id);

        assert.equal(reviews.length, 2);

        assertManualReview(
          reviews[1],
          ticket.id,
          adminId,
          "approved",
          "approved",
          REVIEW_REASON,
          "correction",
        );
      },
    );

    it(
      "devuelve a revisión un comprobante aprobado cuando ya no cumple las reglas",
      async () => {
        await fixture.configureRules([FRAUD_RULE]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            fileHash: null,
            ocrData: createOcrData(),
          },
        );

        await approve(ticket);

        const approved = await fixture.getTicket(ticket.id);

        // La nueva configuración exige comprobar duplicidad.
        // El comprobante no dispone de un hash válido.
        await fixture.configureRules([
          FRAUD_RULE,
          DUPLICATE_RULE,
        ]);

        const result = await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: approved.version,
            reason: REVIEW_REASON,
            changes: {
              ticketNumber: "FOLIO-CORREGIDO",
            },
          },
        );

        const updated = await fixture.getTicket(ticket.id);

        assert.equal(result.status, "requires_review");
        assert.equal(updated.status, "requires_review");
        assert.equal(updated.reviewed_at, null);
        assert.equal(updated.rejection_reason, null);

        const reviews = await fixture.getReviews(ticket.id);

        assert.equal(reviews.length, 2);

        const metadata = assertManualReview(
          reviews[1],
          ticket.id,
          adminId,
          "approved",
          "requires_review",
          REVIEW_REASON,
          "correction",
        );

        const validation = requireObject(
          metadata.validation,
        );

        assert.equal(validation.canApprove, false);
      },
    );

    it(
      "devuelve a revisión un comprobante aprobado si no existen reglas activas",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "approved",
          },
        );

        const result = await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              totalAmount: 250,
            },
          },
        );

        assert.equal(result.status, "requires_review");

        const updated = await fixture.getTicket(ticket.id);

        assert.equal(updated.total_amount, "250.00");
        assert.equal(updated.status, "requires_review");
        assert.equal(updated.reviewed_at, null);
      },
    );

    // ========================================================
    // VALIDACIÓN ESTRICTA DE DUPLICADOS
    // ========================================================

    it(
      "no considera al propio comprobante como duplicado",
      async () => {
        await fixture.configureRules([DUPLICATE_RULE]);

        const document = createOcrData();

        const ticket = await fixture.createTicket(
          participantId,
          {
            veryfiDocumentId: String(document.id),
            ocrData: document,
          },
        );

        const result = await approve(ticket);

        assert.equal(result.status, "approved");

        const reviews = await fixture.getReviews(ticket.id);

        const metadata = requireObject(
          reviews[0]?.metadata,
        );

        const validation = requireObject(
          metadata.validation,
        );

        assert.equal(validation.canApprove, true);
        assert.deepEqual(validation.blockingResults, []);
      },
    );

    it(
      "impide registrar dos comprobantes con el mismo hash",
      async () => {
        await fixture.configureRules([]);

        const original = await fixture.createTicket(
          participantId,
          {
            status: "rejected",
          },
        );

        assert.ok(original.file_hash);

        await assert.rejects(
          () =>
            fixture.createTicket(
              participantId,
              {
                fileHash: original.file_hash,
              },
            ),
          (error: unknown) => {
            const databaseError = requireObject(error);

            assert.equal(databaseError.code, "23505");

            assert.equal(
              databaseError.constraint,
              "tickets_file_hash_unique",
            );

            return true;
          },
        );

        await assertUnchanged(original);
      },
    );

    for (
      const fileHash of [
        null,
        "hash-invalido",
      ] as const
    ) {
      it(
        `impide aprobar cuando el hash es ${String(fileHash)}`,
        async () => {
          await fixture.configureRules([DUPLICATE_RULE]);

          const ticket = await fixture.createTicket(
            participantId,
            {
              fileHash,
              ocrData: createOcrData(),
            },
          );

          await assert.rejects(
            () => approve(ticket),
            AdminTicketApprovalError,
          );

          await assertUnchanged(ticket);
        },
      );
    }

    it(
      "impide aprobar cuando Veryfi indica duplicidad sin identificar el original",
      async () => {
        await fixture.configureRules([DUPLICATE_RULE]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData(
              "Not Fraud",
              {
                is_duplicate: true,
              },
            ),
          },
        );

        await assert.rejects(
          () => approve(ticket),
          AdminTicketApprovalError,
        );

        await assertUnchanged(ticket);
      },
    );

    it(
      "impide aprobar cuando la información de duplicidad es inconclusa",
      async () => {
        await fixture.configureRules([DUPLICATE_RULE]);

        const document = createOcrData();

        // Simular una respuesta sin clasificación de duplicidad.
        delete document.is_duplicate;

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: document,
          },
        );

        await assert.rejects(
          () => approve(ticket),
          AdminTicketApprovalError,
        );

        await assertUnchanged(ticket);
      },
    );

    // ========================================================
    // EXCEPCIONES ADMINISTRATIVAS DE FRAUDE
    // ========================================================

    for (
      const fraudDecision of [
        "Fraud",
        "Requires Review",
      ] as const
    ) {
      it(
        `permite aprobar manualmente una alerta ${fraudDecision}`,
        async () => {
          await fixture.configureRules([
            FRAUD_RULE,
            DUPLICATE_RULE,
          ]);

          const ticket = await fixture.createTicket(
            participantId,
            {
              status: "rejected",
              rejectionReason: "Alerta de fraude de Veryfi.",
              ocrData: createOcrData(fraudDecision),
            },
          );

          const result = await approve(ticket);

          const updated = await fixture.getTicket(ticket.id);

          assert.equal(result.status, "approved");
          assert.equal(updated.status, "approved");
          assert.equal(updated.rejection_reason, null);

          assert.deepEqual(
            updated.ocr_data,
            ticket.ocr_data,
          );

          const reviews = await fixture.getReviews(ticket.id);

          assert.equal(reviews.length, 1);

          const metadata = assertManualReview(
            reviews[0],
            ticket.id,
            adminId,
            "rejected",
            "approved",
            REVIEW_REASON,
            "approval",
          );

          const validation = requireObject(
            metadata.validation,
          );

          assert.equal(validation.canApprove, true);
          assert.equal(validation.fraudOverride, true);
          assert.deepEqual(validation.blockingResults, []);
        },
      );
    }

    it(
      "no permite que una excepción de fraude ignore una duplicidad inconclusa",
      async () => {
        await fixture.configureRules([
          FRAUD_RULE,
          DUPLICATE_RULE,
        ]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData(
              "Fraud",
              {
                is_duplicate: true,
              },
            ),
          },
        );

        await assert.rejects(
          () => approve(ticket),
          AdminTicketApprovalError,
        );

        await assertUnchanged(ticket);
      },
    );

    it(
      "conserva una excepción de fraude previamente autorizada durante correcciones posteriores",
      async () => {
        await fixture.configureRules([
          FRAUD_RULE,
          DUPLICATE_RULE,
        ]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData("Fraud"),
          },
        );

        await approve(ticket);

        const initialReviews =
          await fixture.getReviews(ticket.id);

        const approvalReview = initialReviews[0];

        assert.ok(approvalReview);

        // Realizar dos correcciones consecutivas para comprobar
        // que la excepción sigue vinculada a la aprobación.
        for (const totalAmount of [220, 250]) {
          const current = await fixture.getTicket(ticket.id);

          const result = await correctAdminTicket(
            ticket.id,
            adminId,
            {
              expectedVersion: current.version,
              reason: REVIEW_REASON,
              changes: {
                totalAmount,
              },
            },
          );

          assert.equal(result.status, "approved");

          const updated = await fixture.getTicket(ticket.id);

          assert.equal(updated.status, "approved");

          assert.deepEqual(
            updated.ocr_data,
            ticket.ocr_data,
          );

          const reviews =
            await fixture.getReviews(ticket.id);

          const latestReview = reviews.at(-1);

          assert.ok(latestReview);

          const metadata = requireObject(
            latestReview.metadata,
          );

          assert.equal(
            metadata.preservedFraudOverrideReviewId,
            approvalReview.id,
          );
        }

        const reviews = await fixture.getReviews(ticket.id);

        assert.equal(reviews.length, 3);
      },
    );

    it(
      "no conserva una excepción de fraude sin una aprobación manual previa",
      async () => {
        await fixture.configureRules([FRAUD_RULE]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "approved",
            ocrData: createOcrData("Fraud"),
          },
        );

        const result = await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              totalAmount: 250,
            },
          },
        );

        assert.equal(result.status, "requires_review");

        const reviews = await fixture.getReviews(ticket.id);

        const metadata = requireObject(
          reviews[0]?.metadata,
        );

        assert.equal(
          metadata.preservedFraudOverrideReviewId,
          null,
        );
      },
    );

    it(
      "no reutiliza una excepción de fraude perteneciente a una aprobación anterior",
      async () => {
        await fixture.configureRules([FRAUD_RULE]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData("Fraud"),
          },
        );

        await approve(ticket);

        const approved = await fixture.getTicket(ticket.id);

        await reject(approved);

        const rejected = await fixture.getTicket(ticket.id);

        // Aprobar bajo una configuración que no incluye
        // la regla de fraude.
        await fixture.configureRules([DUPLICATE_RULE]);

        await approve(rejected);

        const approvedAgain =
          await fixture.getTicket(ticket.id);

        // Reactivar fraude y comprobar que la aprobación
        // anterior no autoriza automáticamente esta alerta.
        await fixture.configureRules([
          FRAUD_RULE,
          DUPLICATE_RULE,
        ]);

        const result = await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: approvedAgain.version,
            reason: REVIEW_REASON,
            changes: {
              totalAmount: 250,
            },
          },
        );

        assert.equal(result.status, "requires_review");
      },
    );

    // ========================================================
    // CONTROL DE VERSIONES Y CONCURRENCIA
    // ========================================================

    it(
      "impide corregir un comprobante utilizando una versión desactualizada",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
        );

        await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              totalAmount: 220,
            },
          },
        );

        const current = await fixture.getTicket(ticket.id);

        await assert.rejects(
          () =>
            correctAdminTicket(
              ticket.id,
              adminId,
              {
                expectedVersion: ticket.version,
                reason: REVIEW_REASON,
                changes: {
                  totalAmount: 300,
                },
              },
            ),
          AdminTicketConflictError,
        );

        await assertUnchanged(current, 1);
      },
    );

    it(
      "impide revisar un comprobante utilizando una versión desactualizada",
      async () => {
        await fixture.configureRules([FRAUD_RULE]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData(),
          },
        );

        await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              totalAmount: 250,
            },
          },
        );

        const current = await fixture.getTicket(ticket.id);

        await assert.rejects(
          () => approve(ticket),
          AdminTicketConflictError,
        );

        await assertUnchanged(current, 1);
      },
    );

    it(
      "permite una sola corrección cuando dos administradores utilizan la misma versión",
      async () => {
        await fixture.configureRules([]);

        const secondAdminId =
          await fixture.createAdmin();

        const ticket = await fixture.createTicket(
          participantId,
        );

        const results = await Promise.allSettled([
          correctAdminTicket(
            ticket.id,
            adminId,
            {
              expectedVersion: ticket.version,
              reason: "Primera corrección concurrente.",
              changes: {
                totalAmount: 220,
              },
            },
          ),

          correctAdminTicket(
            ticket.id,
            secondAdminId,
            {
              expectedVersion: ticket.version,
              reason: "Segunda corrección concurrente.",
              changes: {
                totalAmount: 250,
              },
            },
          ),
        ]);

        const successful = results.filter(
          (result) => result.status === "fulfilled",
        );

        const failed = results.filter(
          (result) => result.status === "rejected",
        );

        assert.equal(successful.length, 1);
        assert.equal(failed.length, 1);

        assert.ok(
          failed[0]?.reason instanceof
            AdminTicketConflictError,
        );

        const updated = await fixture.getTicket(ticket.id);

        assert.ok(
          updated.total_amount === "220.00" ||
            updated.total_amount === "250.00",
        );

        const reviews = await fixture.getReviews(ticket.id);

        assert.equal(reviews.length, 1);

        const expectedReviewer =
          updated.total_amount === "220.00"
            ? adminId
            : secondAdminId;

        assert.equal(
          reviews[0]?.reviewer_id,
          expectedReviewer,
        );
      },
    );

    it(
      "permite una sola decisión ante una aprobación y un rechazo concurrentes",
      async () => {
        await fixture.configureRules([FRAUD_RULE]);

        const secondAdminId =
          await fixture.createAdmin();

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData(),
          },
        );

        const results = await Promise.allSettled([
          approve(ticket),

          reviewAdminTicket(
            ticket.id,
            secondAdminId,
            {
              expectedVersion: ticket.version,
              reason: REVIEW_REASON,
              status: "rejected",
            },
          ),
        ]);

        const successful = results.filter(
          (result) => result.status === "fulfilled",
        );

        const failed = results.filter(
          (result) => result.status === "rejected",
        );

        assert.equal(successful.length, 1);
        assert.equal(failed.length, 1);

        assert.ok(
          failed[0]?.reason instanceof
            AdminTicketConflictError,
        );

        const updated = await fixture.getTicket(ticket.id);

        assert.ok(
          updated.status === "approved" ||
            updated.status === "rejected",
        );

        const reviews = await fixture.getReviews(ticket.id);

        assert.equal(reviews.length, 1);

        assert.equal(
          reviews[0]?.new_status,
          updated.status,
        );
      },
    );

    // ========================================================
    // ATOMICIDAD Y ROLLBACK
    // ========================================================

    it(
      "revierte una corrección si no puede registrar la auditoría",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
        );

        // El identificador cero no puede corresponder
        // a un administrador generado por la tabla.
        await assert.rejects(
          () =>
            correctAdminTicket(
              ticket.id,
              "0",
              {
                expectedVersion: ticket.version,
                reason: REVIEW_REASON,
                changes: {
                  totalAmount: 500,
                },
              },
            ),
        );

        await assertUnchanged(ticket);
      },
    );

    it(
      "revierte una aprobación si no puede registrar la auditoría",
      async () => {
        await fixture.configureRules([FRAUD_RULE]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            ocrData: createOcrData(),
          },
        );

        await assert.rejects(
          () =>
            reviewAdminTicket(
              ticket.id,
              "0",
              {
                expectedVersion: ticket.version,
                reason: REVIEW_REASON,
                status: "approved",
              },
            ),
        );

        await assertUnchanged(ticket);
      },
    );

    it(
      "revierte un rechazo si no puede registrar la auditoría",
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
        );

        await assert.rejects(
          () =>
            reviewAdminTicket(
              ticket.id,
              "0",
              {
                expectedVersion: ticket.version,
                reason: REVIEW_REASON,
                status: "rejected",
              },
            ),
        );

        await assertUnchanged(ticket);
      },
    );

    // ========================================================
    // COMPROBANTES INEXISTENTES
    // ========================================================

    it(
      "informa cuando se intenta corregir un comprobante inexistente",
      async () => {
        await fixture.configureRules([]);

        await assert.rejects(
          () =>
            correctAdminTicket(
              "0",
              adminId,
              {
                expectedVersion: "version-inexistente",
                reason: REVIEW_REASON,
                changes: {
                  totalAmount: 200,
                },
              },
            ),
          AdminTicketNotFoundError,
        );
      },
    );

    it(
      "informa cuando se intenta revisar un comprobante inexistente",
      async () => {
        await fixture.configureRules([]);

        await assert.rejects(
          () =>
            reviewAdminTicket(
              "0",
              adminId,
              {
                expectedVersion: "version-inexistente",
                reason: REVIEW_REASON,
                status: "rejected",
              },
            ),
          AdminTicketNotFoundError,
        );
      },
    );

// ========================================================
// VALIDACIÓN DEL IMPORTE MÍNIMO
// ========================================================

const MINIMUM_AMOUNT_RULE: TestValidationRule = {
  ruleType: "minimum_amount",
  configuration: {
    minimum: 150,
    currency: "MXN",
  },
  failureAction: "rejected",
};

/**
 * Comprobar que una aprobación bloqueada contiene
 * el resultado esperado de la regla de validación.
 */
async function assertApprovalBlockedByRule(
  ticket: TestTicketRow,
  ruleType: ValidationRuleType,
  expectedPassed: boolean | null,
): Promise<void> {
  await assert.rejects(
    () => approve(ticket),
    (error: unknown) => {
      assert.ok(
        error instanceof AdminTicketApprovalError,
      );

      const result = error.results.find(
        (item) => item.rule_type === ruleType,
      );

      assert.ok(
        result,
        `No se encontró el resultado de la regla ${ruleType}.`,
      );

      assert.equal(
        result.passed,
        expectedPassed,
      );

      return true;
    },
  );
}

// Comprobar los importes válidos, incluyendo
// el límite exacto establecido por la campaña.
for (const totalAmount of [150, 200]) {
  it(
    `permite aprobar un comprobante con importe de ${totalAmount} MXN`,
    async () => {
      await fixture.configureRules([
        MINIMUM_AMOUNT_RULE,
      ]);

      const ticket = await fixture.createTicket(
        participantId,
        {
          totalAmount,
          currency: "MXN",
        },
      );

      const result = await approve(ticket);

      const updated = await fixture.getTicket(ticket.id);

      assert.equal(result.status, "approved");
      assert.equal(updated.status, "approved");
      assert.equal(updated.manually_reviewed, true);

      const reviews = await fixture.getReviews(ticket.id);

      assert.equal(reviews.length, 1);

      const metadata = assertManualReview(
        reviews[0],
        ticket.id,
        adminId,
        "requires_review",
        "approved",
        REVIEW_REASON,
        "approval",
      );

      const validation = requireObject(
        metadata.validation,
      );

      assert.equal(validation.canApprove, true);
      assert.deepEqual(validation.blockingResults, []);
    },
  );
}

it(
  "impide aprobar un comprobante con importe inferior al mínimo",
  async () => {
    await fixture.configureRules([
      MINIMUM_AMOUNT_RULE,
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        totalAmount: 100,
        currency: "MXN",
      },
    );

    await assertApprovalBlockedByRule(
      ticket,
      "minimum_amount",
      false,
    );

    await assertUnchanged(ticket);
  },
);

it(
  "impide aprobar un comprobante cuando no se conoce el importe",
  async () => {
    await fixture.configureRules([
      MINIMUM_AMOUNT_RULE,
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        totalAmount: null,
        currency: "MXN",
      },
    );

    await assertApprovalBlockedByRule(
      ticket,
      "minimum_amount",
      null,
    );

    await assertUnchanged(ticket);
  },
);

it(
  "impide aprobar un comprobante con una moneda diferente a la requerida",
  async () => {
    await fixture.configureRules([
      MINIMUM_AMOUNT_RULE,
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        totalAmount: 200,
        currency: "USD",
      },
    );

    await assertApprovalBlockedByRule(
      ticket,
      "minimum_amount",
      null,
    );

    await assertUnchanged(ticket);
  },
);

it(
  "impide aprobar cuando la configuración del importe mínimo es inválida",
  async () => {
    await fixture.configureRules([
      {
        ...MINIMUM_AMOUNT_RULE,
        configuration: {
          minimum: -100,
          currency: "MXN",
        },
      },
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        totalAmount: 200,
        currency: "MXN",
      },
    );

    await assertApprovalBlockedByRule(
      ticket,
      "minimum_amount",
      null,
    );

    await assertUnchanged(ticket);
  },
);

it(
  "permite aprobar después de corregir un importe insuficiente",
  async () => {
    await fixture.configureRules([
      MINIMUM_AMOUNT_RULE,
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        status: "rejected",
        totalAmount: 100,
        currency: "MXN",
        rejectionReason: "Importe inferior al mínimo.",
      },
    );

    // La aprobación inicial debe ser rechazada.
    await assertApprovalBlockedByRule(
      ticket,
      "minimum_amount",
      false,
    );

    await assertUnchanged(ticket);

    // Corregir el importe no cambia automáticamente
    // la decisión administrativa anterior.
    const correction = await correctAdminTicket(
      ticket.id,
      adminId,
      {
        expectedVersion: ticket.version,
        reason: "Importe corregido mediante revisión del original.",
        changes: {
          totalAmount: 200,
        },
      },
    );

    assert.equal(correction.status, "rejected");

    const corrected = await fixture.getTicket(ticket.id);

    assert.equal(corrected.total_amount, "200.00");

    assert.equal(
      corrected.rejection_reason,
      ticket.rejection_reason,
    );

    // La aprobación debe realizarse explícitamente.
    const approval = await approve(corrected);

    assert.equal(approval.status, "approved");

    const updated = await fixture.getTicket(ticket.id);

    assert.equal(updated.status, "approved");
    assert.equal(updated.rejection_reason, null);
    assert.equal(updated.manually_reviewed, true);

    const reviews = await fixture.getReviews(ticket.id);

    assert.equal(reviews.length, 2);

    assertManualReview(
      reviews[0],
      ticket.id,
      adminId,
      "rejected",
      "rejected",
      "Importe corregido mediante revisión del original.",
      "correction",
    );

    assertManualReview(
      reviews[1],
      ticket.id,
      adminId,
      "rejected",
      "approved",
      REVIEW_REASON,
      "approval",
    );
  },
);

it(
  "conserva la aprobación al corregir un importe que sigue cumpliendo el mínimo",
  async () => {
    await fixture.configureRules([
      MINIMUM_AMOUNT_RULE,
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        totalAmount: 200,
        currency: "MXN",
      },
    );

    await approve(ticket);

    const approved = await fixture.getTicket(ticket.id);

    const result = await correctAdminTicket(
      ticket.id,
      adminId,
      {
        expectedVersion: approved.version,
        reason: REVIEW_REASON,
        changes: {
          totalAmount: 150,
        },
      },
    );

    const updated = await fixture.getTicket(ticket.id);

    assert.equal(result.status, "approved");
    assert.equal(updated.status, "approved");
    assert.equal(updated.total_amount, "150.00");

    assert.equal(
      updated.reviewed_at,
      approved.reviewed_at,
    );

    const reviews = await fixture.getReviews(ticket.id);

    assert.equal(reviews.length, 2);

    const metadata = assertManualReview(
      reviews[1],
      ticket.id,
      adminId,
      "approved",
      "approved",
      REVIEW_REASON,
      "correction",
    );

    const validation = requireObject(
      metadata.validation,
    );

    assert.equal(validation.canApprove, true);
  },
);

it(
  "devuelve a revisión un comprobante aprobado cuando su importe corregido es insuficiente",
  async () => {
    await fixture.configureRules([
      MINIMUM_AMOUNT_RULE,
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        totalAmount: 200,
        currency: "MXN",
      },
    );

    await approve(ticket);

    const approved = await fixture.getTicket(ticket.id);

    const result = await correctAdminTicket(
      ticket.id,
      adminId,
      {
        expectedVersion: approved.version,
        reason: REVIEW_REASON,
        changes: {
          totalAmount: 100,
        },
      },
    );

    const updated = await fixture.getTicket(ticket.id);

    assert.equal(result.status, "requires_review");
    assert.equal(updated.status, "requires_review");
    assert.equal(updated.total_amount, "100.00");
    assert.equal(updated.reviewed_at, null);
    assert.equal(updated.rejection_reason, null);
    assert.equal(updated.manually_reviewed, true);

    const reviews = await fixture.getReviews(ticket.id);

    assert.equal(reviews.length, 2);

    const metadata = assertManualReview(
      reviews[1],
      ticket.id,
      adminId,
      "approved",
      "requires_review",
      REVIEW_REASON,
      "correction",
    );

    const validation = requireObject(
      metadata.validation,
    );

    assert.equal(validation.canApprove, false);

    assert.ok(
      Array.isArray(validation.blockingResults),
    );

    const blockingResults =
      validation.blockingResults as unknown[];

    assert.ok(
      blockingResults.some((item) => {
        const ruleResult = requireObject(item);

        return (
          ruleResult.rule_type === "minimum_amount" &&
          ruleResult.passed === false
        );
      }),
    );
  },
);

it(
  "no permite que una excepción de fraude ignore un importe insuficiente",
  async () => {
    await fixture.configureRules([
      MINIMUM_AMOUNT_RULE,
      FRAUD_RULE,
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        totalAmount: 100,
        currency: "MXN",
        ocrData: createOcrData("Fraud"),
      },
    );

    await assertApprovalBlockedByRule(
      ticket,
      "minimum_amount",
      false,
    );

    await assertUnchanged(ticket);
  },
);

it(
  "no conserva una aprobación con excepción de fraude si la corrección incumple el importe mínimo",
  async () => {
    await fixture.configureRules([
      MINIMUM_AMOUNT_RULE,
      FRAUD_RULE,
    ]);

    const ticket = await fixture.createTicket(
      participantId,
      {
        totalAmount: 200,
        currency: "MXN",
        ocrData: createOcrData("Fraud"),
      },
    );

    await approve(ticket);

    const approved = await fixture.getTicket(ticket.id);

    const result = await correctAdminTicket(
      ticket.id,
      adminId,
      {
        expectedVersion: approved.version,
        reason: REVIEW_REASON,
        changes: {
          totalAmount: 100,
        },
      },
    );

    const updated = await fixture.getTicket(ticket.id);

    assert.equal(result.status, "requires_review");
    assert.equal(updated.status, "requires_review");
    assert.equal(updated.reviewed_at, null);

    const reviews = await fixture.getReviews(ticket.id);

    assert.equal(reviews.length, 2);

    const metadata = requireObject(
      reviews[1]?.metadata,
    );

    const validation = requireObject(
      metadata.validation,
    );

    assert.equal(validation.canApprove, false);
    assert.equal(validation.fraudOverride, true);

    assert.equal(
      metadata.preservedFraudOverrideReviewId,
      null,
    );
  },
);

// ========================================================
// DUPLICIDAD CONFIRMADA MEDIANTE VERYFI
// ========================================================

// La duplicidad debe bloquear una aprobación sin importar
// el estado administrativo del comprobante original.
for (
  const originalStatus of [
    "pending",
    "processing",
    "requires_review",
    "approved",
    "rejected",
  ] as const
) {
  it(
    `impide aprobar un duplicado Veryfi cuyo comprobante original está en estado ${originalStatus}`,
    async () => {
      await fixture.configureRules([
        DUPLICATE_RULE,
      ]);

      const originalDocumentId =
        createVeryfiDocumentId();

      const original = await fixture.createTicket(
        participantId,
        {
          status: originalStatus,
          veryfiDocumentId: String(originalDocumentId),
          ocrData: createOcrData(
            "Not Fraud",
            {
              id: originalDocumentId,
            },
          ),
          rejectionReason:
            originalStatus === "rejected"
              ? "Comprobante original rechazado."
              : null,
        },
      );

      // Utilizar otro participante y otro archivo.
      // La coincidencia procede de Veryfi, no del hash.
      const secondParticipantId =
        await fixture.createParticipant();

      const duplicateDocumentId =
        createVeryfiDocumentId();

      const duplicate = await fixture.createTicket(
        secondParticipantId,
        {
          status: "requires_review",
          veryfiDocumentId: String(duplicateDocumentId),
          ocrData: createOcrData(
            "Not Fraud",
            {
              id: duplicateDocumentId,
              is_duplicate: true,
              duplicate_of: originalDocumentId,
            },
          ),
        },
      );

      assert.notEqual(
        duplicate.file_hash,
        original.file_hash,
      );

      assert.notEqual(
        duplicate.participant_id,
        original.participant_id,
      );

      await assertApprovalBlockedByRule(
        duplicate,
        "duplicate_ticket",
        false,
      );

      // Ninguno de los comprobantes debe modificarse.
      await assertUnchanged(original);
      await assertUnchanged(duplicate);
    },
  );
}

  it(
    "impide aprobar cuando Veryfi identifica un duplicado cuyo original no está registrado",
    async () => {
      await fixture.configureRules([
        DUPLICATE_RULE,
      ]);

      const missingDocumentId =
        createVeryfiDocumentId();

      // Confirmar que el documento de referencia
      // no existe en la base de datos local.
      const existing = await pool.query<{
        exists: boolean;
      }>(
        `SELECT EXISTS (
          SELECT 1
          FROM tickets
          WHERE veryfi_document_id = $1
        ) AS exists`,
        [String(missingDocumentId)],
      );

      assert.equal(
        existing.rows[0]?.exists,
        false,
      );

      const ticket = await fixture.createTicket(
        participantId,
        {
          ocrData: createOcrData(
            "Not Fraud",
            {
              is_duplicate: true,
              duplicate_of: missingDocumentId,
            },
          ),
        },
      );

      // La referencia no puede confirmarse en PostgreSQL.
      // La política estricta impide aprobar el comprobante.
      await assertApprovalBlockedByRule(
        ticket,
        "duplicate_ticket",
        null,
      );

      await assertUnchanged(ticket);
    },
  );

  it(
    "impide aprobar cuando Veryfi devuelve referencias de duplicidad contradictorias",
    async () => {
      await fixture.configureRules([
        DUPLICATE_RULE,
      ]);

      const originalDocumentId =
        createVeryfiDocumentId();

      const original = await fixture.createTicket(
        participantId,
        {
          veryfiDocumentId: String(originalDocumentId),
          ocrData: createOcrData(
            "Not Fraud",
            {
              id: originalDocumentId,
            },
          ),
        },
      );

      const ticket = await fixture.createTicket(
        participantId,
        {
          ocrData: createOcrData(
            "Not Fraud",
            {
              is_duplicate: false,
              duplicate_of: originalDocumentId,
            },
          ),
        },
      );

      // Aunque is_duplicate sea false, la referencia
      // contradictoria requiere una revisión.
      await assertApprovalBlockedByRule(
        ticket,
        "duplicate_ticket",
        null,
      );

      await assertUnchanged(original);
      await assertUnchanged(ticket);
    },
  );

  it(
    "impide que una excepción de fraude permita aprobar un duplicado confirmado",
    async () => {
      await fixture.configureRules([
        FRAUD_RULE,
        DUPLICATE_RULE,
      ]);

      const originalDocumentId =
        createVeryfiDocumentId();

      const original = await fixture.createTicket(
        participantId,
        {
          status: "rejected",
          veryfiDocumentId: String(originalDocumentId),
          rejectionReason: "Comprobante original rechazado.",
          ocrData: createOcrData(
            "Not Fraud",
            {
              id: originalDocumentId,
            },
          ),
        },
      );

      const duplicate = await fixture.createTicket(
        participantId,
        {
          ocrData: createOcrData(
            "Fraud",
            {
              is_duplicate: true,
              duplicate_of: originalDocumentId,
            },
          ),
        },
      );

      await assertApprovalBlockedByRule(
        duplicate,
        "duplicate_ticket",
        false,
      );

      await assertUnchanged(original);
      await assertUnchanged(duplicate);
    },
  );

  // ========================================================
  // PROTECCIÓN CONTRA EL PROCESAMIENTO AUTOMÁTICO
  // ========================================================

  /**
   * Preparar un resultado OCR automático ficticio.
   *
   * El documento utiliza valores distintos a los
   * almacenados para detectar sobrescrituras indebidas.
   */
  function createAutomaticOcrInput(ticketId: string) {
    const documentId = createVeryfiDocumentId();

    return {
      ticketId,
      veryfiDocumentId: documentId,
      ocrData: createOcrData(
        "Not Fraud",
        {
          id: documentId,
          total: 999,
          vendor: {
            name: "Comercio automático",
          },
        },
      ),
      normalizedData: {
        merchant_name: "Comercio automático",
        purchase_date: "2026-12-16",
        total_amount: 999,
        currency: "USD",
        products: [
          {
            description: "Producto automático",
            quantity: 1,
            total: 999,
          },
        ],
      },
    };
  }

  it(
    "permite guardar el resultado OCR de un comprobante pendiente sin intervención administrativa",
    async () => {
      await fixture.configureRules([]);

      const ticket = await fixture.createTicket(
        participantId,
        {
          status: "pending",
          manuallyReviewed: false,
        },
      );

      const input = createAutomaticOcrInput(ticket.id);

      await saveTicketOcrResult(input);

      const updated = await fixture.getTicket(ticket.id);

      assert.equal(updated.status, "pending");
      assert.equal(updated.manually_reviewed, false);

      assert.equal(
        updated.veryfi_document_id,
        String(input.veryfiDocumentId),
      );

      assert.equal(
        updated.merchant_name,
        "Comercio automático",
      );

      assert.equal(updated.purchase_date, "2026-12-16");
      assert.equal(updated.total_amount, "999.00");
      assert.equal(updated.currency, "USD");

      assert.deepEqual(
        updated.ocr_data,
        input.ocrData,
      );

      assert.equal(updated.file_hash, ticket.file_hash);

      const reviews = await fixture.getReviews(ticket.id);

      assert.equal(reviews.length, 0);
    },
  );

  it(
    "impide que el OCR automático sobrescriba una corrección administrativa",
    async () => {
      await fixture.configureRules([]);

      const ticket = await fixture.createTicket(
        participantId,
        {
          status: "pending",
          manuallyReviewed: false,
          ocrData: createOcrData(),
        },
      );

      await correctAdminTicket(
        ticket.id,
        adminId,
        {
          expectedVersion: ticket.version,
          reason: REVIEW_REASON,
          changes: {
            merchantName: "Comercio verificado",
            totalAmount: 250,
            products: DEFAULT_PRODUCTS,
          },
        },
      );

      const corrected = await fixture.getTicket(ticket.id);

      // El estado continúa pendiente. La protección
      // depende específicamente de manually_reviewed.
      assert.equal(corrected.status, "pending");
      assert.equal(corrected.manually_reviewed, true);

      await assert.rejects(
        () =>
          saveTicketOcrResult(
            createAutomaticOcrInput(ticket.id),
          ),
        /No fue posible guardar el resultado OCR del ticket/,
      );

      await assertUnchanged(corrected, 1);
    },
  );

  for (
    const status of [
      "approved",
      "rejected",
      "requires_review",
    ] as const
  ) {
    it(
      `permite registrar automáticamente el estado ${status} cuando no existe intervención administrativa`,
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "pending",
            manuallyReviewed: false,
          },
        );

        const reason = "Resultado de validación automática.";

        await recordAutomaticTicketDecision({
          ticketId: ticket.id,
          status,
          reason,
          metadata: {
            source: "integration_test",
          },
        });

        const updated = await fixture.getTicket(ticket.id);

        assert.equal(updated.status, status);
        assert.equal(updated.manually_reviewed, false);

        assert.equal(
          updated.rejection_reason,
          status === "rejected" ? reason : null,
        );

        if (status === "requires_review") {
          assert.equal(updated.reviewed_at, null);
        } else {
          assert.ok(updated.reviewed_at);
        }

        const reviews = await fixture.getReviews(ticket.id);

        assert.equal(reviews.length, 1);

        const review = reviews[0];

        assert.ok(review);

        assert.equal(review.review_type, "automatic");
        assert.equal(review.reviewer_id, null);
        assert.equal(review.previous_status, "pending");
        assert.equal(review.new_status, status);

        const metadata = requireObject(review.metadata);

        assert.equal(
          metadata.source,
          "integration_test",
        );
      },
    );
  }

  for (
    const status of [
      "approved",
      "rejected",
      "requires_review",
    ] as const
  ) {
    it(
      `impide registrar automáticamente el estado ${status} después de una corrección administrativa`,
      async () => {
        await fixture.configureRules([]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "pending",
            manuallyReviewed: false,
          },
        );

        await correctAdminTicket(
          ticket.id,
          adminId,
          {
            expectedVersion: ticket.version,
            reason: REVIEW_REASON,
            changes: {
              totalAmount: 250,
            },
          },
        );

        const corrected = await fixture.getTicket(ticket.id);

        assert.equal(corrected.status, "pending");
        assert.equal(corrected.manually_reviewed, true);

        await assert.rejects(
          () =>
            recordAutomaticTicketDecision({
              ticketId: ticket.id,
              status,
              reason: "Decisión automática posterior.",
              metadata: {
                source: "integration_test",
              },
            }),
        );

        // No debe existir una revisión automática
        // ni modificarse la corrección administrativa.
        await assertUnchanged(corrected, 1);
      },
    );
  }

  for (
    const status of [
      "approved",
      "rejected",
    ] as const
  ) {
    it(
      `impide sobrescribir una decisión administrativa ${status} mediante procesamiento automático`,
      async () => {
        await fixture.configureRules([
          MINIMUM_AMOUNT_RULE,
        ]);

        const ticket = await fixture.createTicket(
          participantId,
          {
            status: "pending",
            totalAmount: 200,
            currency: "MXN",
            manuallyReviewed: false,
          },
        );

        if (status === "approved") {
          await approve(ticket);
        } else {
          await reject(ticket);
        }

        const reviewed = await fixture.getTicket(ticket.id);

        assert.equal(reviewed.status, status);
        assert.equal(reviewed.manually_reviewed, true);

        // El OCR no puede modificar los datos
        // después de una decisión administrativa.
        await assert.rejects(
          () =>
            saveTicketOcrResult(
              createAutomaticOcrInput(ticket.id),
            ),
        );

        await assertUnchanged(reviewed, 1);

        // Tampoco puede cambiarse automáticamente
        // la decisión administrativa registrada.
        await assert.rejects(
          () =>
            recordAutomaticTicketDecision({
              ticketId: ticket.id,
              status:
                status === "approved"
                  ? "rejected"
                  : "approved",
              reason: "Intento de decisión automática posterior.",
            }),
        );

        await assertUnchanged(reviewed, 1);
      },
    );
  }

  },
);
