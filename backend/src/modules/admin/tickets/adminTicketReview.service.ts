/**
 * Servicio de revisión administrativa de comprobantes.
 *
 * Permite corregir datos, aprobar y rechazar comprobantes,
 * conservando la evidencia original y el historial de auditoría.
 *
 * Las operaciones administrativas se ejecutan dentro de una
 * transacción y requieren una justificación obligatoria.
 */

import type { PoolClient } from "pg";

import type { VeryfiDocument } from
  "@veryfi/veryfi-sdk/lib/types/VeryfiDocument";

import {
  normalizeVeryfiDocument,
} from "../../tickets/normalization/normalizeVeryfiDocument.js";

import {
  getActiveValidationRules,
} from "../../tickets/validation/rulesRepository.js";

import {
  validateTicketWithDatabase,
} from "../../tickets/validation/validateTicketWithDatabase.js";

import {
  validateVeryfiDuplicateWithDatabase,
} from "../../tickets/validation/validateVeryfiDuplicateWithDatabase.js";

import {
  extractVeryfiFraudDecision,
} from "../../tickets/validation/veryfiFraud.js";

import type {
  TicketData,
  TicketProduct,
  RuleValidationResult,
} from "../../tickets/validation/types.js";

import type {
  AdminTicketCorrection,
  AdminTicketCorrectionInput,
  AdminTicketReviewInput,
  AdminTicketMutationResult,
} from "./adminTickets.types.js";

import {
  withAdminTicketTransaction,
  lockAdminTicket,
  updateAdminTicket,
  insertManualTicketAudit,
  findCurrentManualApproval,
} from "./adminTicketReview.repository.js";

import type {
  LockedAdminTicket,
  AdminTicketUpdate,
} from "./adminTicketReview.repository.js";

/** Error producido por una solicitud administrativa inválida. */
export class AdminTicketReviewValidationError extends Error {}

/** Error producido cuando el comprobante no existe. */
export class AdminTicketNotFoundError extends Error {}

/** Error producido por un conflicto de estado o versión. */
export class AdminTicketConflictError extends Error {}

/** Error producido cuando no se cumplen las reglas de aprobación. */
export class AdminTicketApprovalError extends Error {
  constructor(
    public readonly results: RuleValidationResult[],
  ) {
    super(
      "El comprobante no cumple las reglas necesarias para su aprobación.",
    );
  }
}

/**
 * Validar que un valor sea un objeto JSON.
 */
function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

/**
 * Validar una cadena correspondiente a un campo editable.
 *
 * Los valores nulos permiten eliminar un dato incorrecto
 * o que no pueda comprobarse en el documento original.
 */
function validateText(
  value: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (value === null) {
    return null;
  }

  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.trim().length > maxLength ||
    value.includes("\0")
  ) {
    throw new AdminTicketReviewValidationError(
      `El campo ${field} es inválido.`,
    );
  }

  return value.trim();
}

/**
 * Validar la fecha de compra sin aceptar fechas inexistentes.
 */
function validateDate(
  value: unknown,
): string | null {
  if (value === null) {
    return null;
  }

  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    throw new AdminTicketReviewValidationError(
      "La fecha de compra es inválida.",
    );
  }

  const [year, month, day] =
    value.split("-").map(Number);

  const date = new Date(0);

  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);

  if (
    year < 1 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new AdminTicketReviewValidationError(
      "La fecha de compra es inválida.",
    );
  }

  return value;
}

/**
 * Validar importes monetarios compatibles con PostgreSQL.
 */
function validateAmount(
  value: unknown,
): number | null {
  if (value === null) {
    return null;
  }

  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 9999999999.99 ||
    Math.abs(
      value * 100 - Math.round(value * 100),
    ) > 1e-7
  ) {
    throw new AdminTicketReviewValidationError(
      "El importe es inválido.",
    );
  }

  return value;
}

/**
 * Validar los productos corregidos por el administrador.
 *
 * Un arreglo vacío representa un comprobante sin productos
 * identificados después de la revisión manual.
 */
function validateProducts(
  value: unknown,
): TicketProduct[] {
  if (!Array.isArray(value)) {
    throw new AdminTicketReviewValidationError(
      "Los productos deben proporcionarse como un arreglo.",
    );
  }

  return value.map((product) => {
    if (
      !isObject(product) ||
      Object.keys(product).some(
        (key) =>
          !["description", "quantity", "total"].includes(key),
      )
    ) {
      throw new AdminTicketReviewValidationError(
        "Uno de los productos es inválido.",
      );
    }

    const description = validateText(
      product.description,
      "descripción del producto",
      500,
    );

    if (description === null) {
      throw new AdminTicketReviewValidationError(
        "La descripción del producto es obligatoria.",
      );
    }

    const result: TicketProduct = {
      description,
    };

    if (product.quantity !== undefined) {
      if (
        typeof product.quantity !== "number" ||
        !Number.isFinite(product.quantity) ||
        product.quantity <= 0
      ) {
        throw new AdminTicketReviewValidationError(
          "La cantidad del producto es inválida.",
        );
      }

      result.quantity = product.quantity;
    }

    if (product.total !== undefined) {
      const total = validateAmount(product.total);

      if (total === null) {
        throw new AdminTicketReviewValidationError(
          "El importe del producto es inválido.",
        );
      }

      result.total = total;
    }

    return result;
  });
}

/**
 * Validar la justificación y la versión del comprobante.
 *
 * La versión se compara posteriormente con la fila bloqueada
 * para evitar sobrescribir modificaciones de otro administrador.
 */
function validateReviewContext(
  body: Record<string, unknown>,
): {
  reason: string;
  expectedVersion: string;
} {
  const reason = validateText(
    body.reason,
    "justificación",
    2000,
  );

  const expectedVersion = validateText(
    body.expectedVersion,
    "versión",
    100,
  );

  if (reason === null || expectedVersion === null) {
    throw new AdminTicketReviewValidationError(
      "La justificación y la versión son obligatorias.",
    );
  }

  return {
    reason,
    expectedVersion,
  };
}

/**
 * Validar una solicitud de corrección administrativa.
 *
 * Solo se admiten los campos autorizados. No se permite
 * modificar directamente el estado ni la evidencia OCR.
 */
export function validateAdminTicketCorrection(
  body: unknown,
): AdminTicketCorrectionInput {
  if (
    !isObject(body) ||
    !isObject(body.changes) ||
    Object.keys(body).some(
      (key) =>
        !["changes", "reason", "expectedVersion"].includes(key),
    )
  ) {
    throw new AdminTicketReviewValidationError(
      "La solicitud de corrección es inválida.",
    );
  }

  const context = validateReviewContext(body);

  const changes: AdminTicketCorrection = {};

  const allowedFields = [
    "merchantName",
    "purchaseDate",
    "totalAmount",
    "currency",
    "ticketNumber",
    "products",
  ];

  const fields = Object.keys(body.changes);

  if (
    fields.length === 0 ||
    fields.some((field) => !allowedFields.includes(field))
  ) {
    throw new AdminTicketReviewValidationError(
      "La solicitud contiene campos no autorizados o no contiene cambios.",
    );
  }

  for (const [field, value] of Object.entries(body.changes)) {
    switch (field) {
      case "merchantName":
        changes.merchantName = validateText(
          value,
          "comercio",
          255,
        );
        break;

      case "purchaseDate":
        changes.purchaseDate = validateDate(value);
        break;

      case "totalAmount":
        changes.totalAmount = validateAmount(value);
        break;

      case "currency": {
        const currency = validateText(
          value,
          "moneda",
          3,
        );

        if (
          currency !== null &&
          !/^[A-Z]{3}$/.test(currency.toUpperCase())
        ) {
          throw new AdminTicketReviewValidationError(
            "La moneda es inválida.",
          );
        }

        changes.currency =
          currency?.toUpperCase() ?? null;

        break;
      }

      case "ticketNumber":
        changes.ticketNumber = validateText(
          value,
          "número de ticket",
          100,
        );
        break;

      case "products":
        changes.products = validateProducts(value);
        break;
    }
  }

  return {
    ...context,
    changes,
  };
}

/**
 * Validar una solicitud de aprobación o rechazo manual.
 */
export function validateAdminTicketReview(
  body: unknown,
): AdminTicketReviewInput {
  if (
    !isObject(body) ||
    Object.keys(body).some(
      (key) =>
        !["status", "reason", "expectedVersion"].includes(key),
    ) ||
    (
      body.status !== "approved" &&
      body.status !== "rejected"
    )
  ) {
    throw new AdminTicketReviewValidationError(
      "La decisión administrativa es inválida.",
    );
  }

  return {
    ...validateReviewContext(body),
    status: body.status,
  };
}

/**
 * Recuperar un comprobante y comprobar que pueda modificarse.
 *
 * La fila permanece bloqueada hasta finalizar la transacción.
 */
async function getEditableTicket(
  client: PoolClient,
  ticketId: string,
  expectedVersion: string,
): Promise<LockedAdminTicket> {
  const ticket = await lockAdminTicket(
    client,
    ticketId,
  );

  if (!ticket) {
    throw new AdminTicketNotFoundError(
      "El comprobante solicitado no existe.",
    );
  }

  if (ticket.version !== expectedVersion) {
    throw new AdminTicketConflictError(
      "El comprobante fue modificado. Actualiza la información antes de continuar.",
    );
  }

  if (ticket.status === "processing") {
    throw new AdminTicketConflictError(
      "El comprobante se encuentra en procesamiento.",
    );
  }

  return ticket;
}

/**
 * Recuperar los datos vigentes del comprobante.
 *
 * Los productos corregidos tienen prioridad sobre
 * los productos extraídos originalmente por Veryfi.
 */
function getCurrentValues(
  ticket: LockedAdminTicket,
): AdminTicketUpdate {
  return {
    merchantName: ticket.merchant_name,
    purchaseDate: ticket.purchase_date,
    totalAmount:
      ticket.total_amount === null
        ? null
        : Number(ticket.total_amount),
    currency: ticket.currency,
    ticketNumber: ticket.ticket_number,
    correctedProducts: ticket.corrected_products,
    status: ticket.status,
    rejectionReason: ticket.rejection_reason,
  };
}

/**
 * Recuperar la evidencia OCR original sin modificarla.
 */
function getOriginalDocument(
  ticket: LockedAdminTicket,
): VeryfiDocument | null {
  return isObject(ticket.ocr_data)
    ? ticket.ocr_data as unknown as VeryfiDocument
    : null;
}

/**
 * Obtener los productos vigentes para evaluar las reglas.
 */
function getEffectiveProducts(
  ticket: LockedAdminTicket,
  values: AdminTicketUpdate,
): TicketProduct[] {
  if (values.correctedProducts !== null) {
    return values.correctedProducts;
  }

  const document = getOriginalDocument(ticket);

  return document
    ? normalizeVeryfiDocument(document).products ?? []
    : [];
}

/**
 * Construir una instantánea de los datos para la auditoría.
 */
function getAuditSnapshot(
  ticket: LockedAdminTicket,
  values: AdminTicketUpdate,
): Record<string, unknown> {
  return {
    merchantName: values.merchantName,
    purchaseDate: values.purchaseDate,
    totalAmount: values.totalAmount,
    currency: values.currency,
    ticketNumber: values.ticketNumber,
    products: getEffectiveProducts(ticket, values),
    correctedProducts: values.correctedProducts,
    status: values.status,
    rejectionReason: values.rejectionReason,
  };
}

/**
 * Evaluar las reglas activas utilizando los datos vigentes.
 *
 * Las consultas de duplicados utilizan la misma conexión
 * de la transacción administrativa.
 *
 * El fraude puede resolverse mediante revisión humana.
 * Un duplicado confirmado no puede aprobarse manualmente.
 */
async function evaluateManualApproval(
  client: PoolClient,
  ticket: LockedAdminTicket,
  values: AdminTicketUpdate,
): Promise<{
  results: RuleValidationResult[];
  blockingResults: RuleValidationResult[];
  fraudOverride: boolean;
  canApprove: boolean;
}> {
  // Consultar las reglas utilizando la misma conexión
  // de la transacción administrativa.
  const rules = await getActiveValidationRules(client);

  const document = getOriginalDocument(ticket);

  const data: TicketData = {
    merchant_name: values.merchantName,
    purchase_date: values.purchaseDate,
    total_amount: values.totalAmount,
    currency: values.currency,
    products: getEffectiveProducts(ticket, values),
    file_hash: ticket.file_hash,
    veryfi_fraud_decision: document
      ? extractVeryfiFraudDecision(document)
      : null,
  };

  const duplicateRuleEnabled = rules.some(
    (rule) =>
      rule.rule_type === "duplicate_ticket" &&
      rule.is_enabled,
  );

  if (duplicateRuleEnabled && document) {
    const duplicateResult =
      await validateVeryfiDuplicateWithDatabase(
        document,
        async (documentId) => {
          const result = await client.query<{
            id: string;
            status: string;
          }>(
            `
              SELECT id::text AS id, status
              FROM tickets
              WHERE veryfi_document_id = $1
                AND id <> $2::bigint
              LIMIT 1
            `,
            [String(documentId), ticket.id],
          );

          return result.rows[0] ?? null;
        },
      );

    data.veryfi_duplicate_status =
      duplicateResult.status;
  }

  const validation =
    await validateTicketWithDatabase(
      data,
      rules,
      async (fileHash, excludeTicketId) => {
        const result = await client.query<{
          id: string;
          status: string;
        }>(
          `
            SELECT id::text AS id, status
            FROM tickets
            WHERE file_hash = $1
              AND id <> $2::bigint
            LIMIT 1
          `,
          [fileHash, excludeTicketId ?? ticket.id],
        );

        return result.rows[0] ?? null;
      },
      ticket.id,
    );

  // Las reglas distintas al fraude deben cumplirse,
  // independientemente de su acción automática configurada.
  const blockingResults = validation.results.filter(
    (result) =>
      result.rule_type !== "fraud_detection" &&
      result.passed !== true,
  );

  const fraudOverride = validation.results.some(
    (result) =>
      result.rule_type === "fraud_detection" &&
      result.passed !== true,
  );

  return {
    results: validation.results,
    blockingResults,
    fraudOverride,
    canApprove:
      validation.results.length > 0 &&
      blockingResults.length === 0,
  };
}
/**
 * Comprobar si las alertas de fraude actuales fueron
 * justificadas durante la aprobación manual vigente.
 *
 * Cada alerta debe coincidir con una regla previamente
 * revisada, incluyendo su identificador, resultado y motivo.
 *
 * Los metadatos históricos incompletos o inválidos no
 * permiten conservar automáticamente una excepción.
 *
 * Devuelve el identificador de la auditoría que respalda
 * la excepción o null cuando se requiere una nueva revisión.
 */
async function findApplicableFraudOverride(
  client: PoolClient,
  ticketId: string,
  currentResults: RuleValidationResult[],
): Promise<string | null> {
  const currentFraudResults = currentResults.filter(
    (result) =>
      result.rule_type === "fraud_detection" &&
      result.passed !== true,
  );

  // No existe una alerta que requiera conservar una excepción.
  if (currentFraudResults.length === 0) {
    return null;
  }

  const approval = await findCurrentManualApproval(
    client,
    ticketId,
  );

  if (!approval || !isObject(approval.metadata)) {
    return null;
  }

  const metadata = approval.metadata;

  // Únicamente una aprobación manual explícita puede
  // respaldar una excepción de fraude.
  if (metadata.action !== "approval") {
    return null;
  }

  const previousValidation = metadata.validation;

  if (!isObject(previousValidation)) {
    return null;
  }

  if (
    previousValidation.fraudOverride !== true ||
    previousValidation.canApprove !== true ||
    !Array.isArray(previousValidation.results)
  ) {
    return null;
  }

  const previousResults: unknown[] =
    previousValidation.results;

  // Todas las alertas actuales deben estar respaldadas
  // por los resultados de la aprobación manual vigente.
  const allAlertsPreviouslyReviewed =
    currentFraudResults.every((currentResult) =>
      previousResults.some((previousResult) => {
        if (!isObject(previousResult)) {
          return false;
        }

        return (
          previousResult.rule_type === "fraud_detection" &&
          previousResult.rule_id === currentResult.rule_id &&
          previousResult.passed === currentResult.passed &&
          previousResult.reason === currentResult.reason
        );
      }),
    );

  return allAlertsPreviouslyReviewed
    ? approval.id
    : null;
}

/**
 * Corregir los datos de un comprobante.
 *
 * Una corrección no equivale a una aprobación automática.
 * Los comprobantes aprobados se reevaluarán para comprobar
 * si deben regresar a la bandeja de revisión.
 */
export async function correctAdminTicket(
  ticketId: string,
  reviewerId: string,
  input: AdminTicketCorrectionInput,
): Promise<AdminTicketMutationResult> {
  return withAdminTicketTransaction(async (client) => {
    const ticket = await getEditableTicket(
      client,
      ticketId,
      input.expectedVersion,
    );

    const previous = getCurrentValues(ticket);

    const updated: AdminTicketUpdate = {
      ...previous,
    };

    const { changes } = input;

    if (changes.merchantName !== undefined) {
      updated.merchantName = changes.merchantName;
    }

    if (changes.purchaseDate !== undefined) {
      updated.purchaseDate = changes.purchaseDate;
    }

    if (changes.totalAmount !== undefined) {
      updated.totalAmount = changes.totalAmount;
    }

    if (changes.currency !== undefined) {
      updated.currency = changes.currency;
    }

    if (changes.ticketNumber !== undefined) {
      updated.ticketNumber = changes.ticketNumber;
    }

    if (changes.products !== undefined) {
      updated.correctedProducts = changes.products;
    }

    let validation:
  Awaited<ReturnType<typeof evaluateManualApproval>>
  | null = null;

    // Identificador de la aprobación manual que respalda
    // una excepción de fraude previamente justificada.
    let preservedFraudOverrideReviewId: string | null = null;

    // Solo los comprobantes previamente aprobados pueden
    // cambiar de estado como consecuencia de una corrección.
    if (ticket.status === "approved") {
      validation = await evaluateManualApproval(
        client,
        ticket,
        updated,
      );

      // Las excepciones de fraude no permiten omitir
      // las demás reglas obligatorias de participación.
      if (
        validation.canApprove &&
        validation.fraudOverride
      ) {
        preservedFraudOverrideReviewId =
          await findApplicableFraudOverride(
            client,
            ticket.id,
            validation.results,
          );
      }

      // Regresar a revisión cuando se incumple una regla
      // obligatoria o existe una alerta de fraude que no
      // está respaldada por la aprobación manual vigente.
      if (
        !validation.canApprove ||
        (
          validation.fraudOverride &&
          preservedFraudOverrideReviewId === null
        )
      ) {
        updated.status = "requires_review";
        updated.rejectionReason = null;
      }
    }

    const result = await updateAdminTicket(
      client,
      ticketId,
      updated,
    );

    await insertManualTicketAudit(client, {
      ticketId,
      reviewerId,
      previousStatus: ticket.status,
      newStatus: updated.status,
      reason: input.reason,
      metadata: {
        action: "correction",
        before: getAuditSnapshot(ticket, previous),
        after: getAuditSnapshot(ticket, updated),
        validation,

        // Referencia a la aprobación manual que justifica
        // conservar una excepción de fraude existente.
        preservedFraudOverrideReviewId,
      },
    });

    return result;
  });
}

/**
 * Aprobar o rechazar manualmente un comprobante.
 *
 * La aprobación requiere cumplir las reglas aplicables.
 * El rechazo requiere una justificación administrativa.
 *
 * Ambas operaciones actualizan el estado y registran
 * la decisión dentro de la misma transacción.
 */
export async function reviewAdminTicket(
  ticketId: string,
  reviewerId: string,
  input: AdminTicketReviewInput,
): Promise<AdminTicketMutationResult> {
  return withAdminTicketTransaction(async (client) => {
    const ticket = await getEditableTicket(
      client,
      ticketId,
      input.expectedVersion,
    );

    if (ticket.status === input.status) {
      throw new AdminTicketConflictError(
        "El comprobante ya tiene el estado solicitado.",
      );
    }

    const previous = getCurrentValues(ticket);

    const updated: AdminTicketUpdate = {
      ...previous,
      status: input.status,
      rejectionReason:
        input.status === "rejected"
          ? input.reason
          : null,
    };

    let validation:
      Awaited<ReturnType<typeof evaluateManualApproval>>
      | null = null;

    if (input.status === "approved") {
      validation = await evaluateManualApproval(
        client,
        ticket,
        updated,
      );

      if (!validation.canApprove) {
        throw new AdminTicketApprovalError(
          validation.blockingResults,
        );
      }
    }

    const result = await updateAdminTicket(
      client,
      ticketId,
      updated,
    );

    await insertManualTicketAudit(client, {
      ticketId,
      reviewerId,
      previousStatus: ticket.status,
      newStatus: updated.status,
      reason: input.reason,
      metadata: {
        action: input.status === "approved"
          ? "approval"
          : "rejection",
        before: getAuditSnapshot(ticket, previous),
        after: getAuditSnapshot(ticket, updated),
        validation,
      },
    });

    return result;
  });
}