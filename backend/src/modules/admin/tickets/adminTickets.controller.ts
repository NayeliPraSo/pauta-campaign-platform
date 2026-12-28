/**
 * Controladores HTTP para la consulta y revisión administrativa
 * de comprobantes.
 *
 * Validan los parámetros y solicitudes recibidas, consultan
 * el repositorio y ejecutan las operaciones de revisión manual.
 *
 * No exponen rutas físicas, información sensible ni errores internos.
 */

import type {
  Request,
  Response,
} from "express";

import {
  ADMIN_TICKET_STATUSES,
} from "./adminTickets.types.js";

import type {
  AdminTicketFilters,
  AdminTicketStatus,
} from "./adminTickets.types.js";

import {
  findAdminTicketById,
  findAdminTicketFile,
  listAdminTickets,
} from "./adminTickets.repository.js";

import {
  localStorageService,
} from "../../../services/storage/localStorage.service.js";

import {
  AdminTicketReviewValidationError,
  AdminTicketNotFoundError,
  AdminTicketConflictError,
  AdminTicketApprovalError,
  validateAdminTicketCorrection,
  validateAdminTicketReview,
  correctAdminTicket,
  reviewAdminTicket,
} from "./adminTicketReview.service.js";

import type {
  ActiveAdminSession,
} from "../auth/adminSessions.repository.js";

/** Cantidad predeterminada de comprobantes por página. */
const DEFAULT_LIMIT = 20;

/** Cantidad máxima de comprobantes por solicitud. */
const MAX_LIMIT = 100;

/** Longitud máxima admitida para el texto de búsqueda. */
const MAX_SEARCH_LENGTH = 255;

/** Valor máximo de un identificador BIGINT de PostgreSQL. */
const MAX_BIGINT_ID = 9223372036854775807n;

/** Error generado por parámetros administrativos inválidos. */
export class AdminTicketValidationError extends Error {
  constructor(message: string) {
    super(message);

    this.name = "AdminTicketValidationError";
  }
}

/**
 * Validar identificadores positivos sin convertirlos a Number.
 *
 * Evita pérdidas de precisión y consultas con valores fuera del
 * rango admitido por PostgreSQL.
 */
export function validateAdminTicketId(
  value: unknown,
): string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(value) ||
    BigInt(value) > MAX_BIGINT_ID
  ) {
    throw new AdminTicketValidationError(
      "El identificador del comprobante es inválido.",
    );
  }

  return value;
}

/**
 * Validar parámetros enteros de paginación.
 *
 * Rechaza arreglos, decimales, valores negativos y números que
 * JavaScript no pueda representar de manera segura.
 */
function parsePositiveInteger(
  value: unknown,
  defaultValue: number,
  parameter: string,
  maximum: number = Number.MAX_SAFE_INTEGER,
): number {
  if (value === undefined) {
    return defaultValue;
  }

  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value)
  ) {
    throw new AdminTicketValidationError(
      `El parámetro ${parameter} es inválido.`,
    );
  }

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed > maximum
  ) {
    throw new AdminTicketValidationError(
      `El parámetro ${parameter} está fuera del rango permitido.`,
    );
  }

  return parsed;
}

/**
 * Validar y normalizar los filtros de la bandeja administrativa.
 *
 * Los filtros son opcionales y no permiten introducir fragmentos SQL.
 */
export function validateAdminTicketFilters(
  query: Record<string, unknown>,
): AdminTicketFilters {
  let status: AdminTicketStatus | null = null;

  if (query.status !== undefined) {
    if (
      typeof query.status !== "string" ||
      !ADMIN_TICKET_STATUSES.some(
        (value) => value === query.status,
      )
    ) {
      throw new AdminTicketValidationError(
        "El estado del comprobante es inválido.",
      );
    }

    status = query.status as AdminTicketStatus;
  }

  let search = "";

  if (query.search !== undefined) {
    if (
      typeof query.search !== "string" ||
      query.search.length > MAX_SEARCH_LENGTH ||
      query.search.includes("\0")
    ) {
      throw new AdminTicketValidationError(
        "El texto de búsqueda es inválido.",
      );
    }

    search = query.search.trim();
  }

  const page = parsePositiveInteger(
    query.page,
    1,
    "page",
  );

  const limit = parsePositiveInteger(
    query.limit,
    DEFAULT_LIMIT,
    "limit",
    MAX_LIMIT,
  );

  if (
    !Number.isSafeInteger(
      (page - 1) * limit,
    )
  ) {
    throw new AdminTicketValidationError(
      "La página solicitada está fuera del rango permitido.",
    );
  }

  return {
    status,
    search,
    page,
    limit,
  };
}

/**
 * Responder errores de validación o fallos internos.
 *
 * Los errores técnicos no se devuelven al cliente ni se registran
 * junto con datos OCR, credenciales o referencias de archivos.
 */
function handleAdminTicketError(
  error: unknown,
  res: Response,
): void {
  if (
    error instanceof AdminTicketValidationError
  ) {
    res.status(400).json({
      success: false,
      message: error.message,
    });

    return;
  }

  console.error(
    "Error durante una consulta administrativa de comprobantes.",
  );

  res.status(500).json({
    success: false,
    message:
      "No fue posible completar la consulta administrativa.",
  });
}

/**
 * Responder los errores producidos durante una intervención
 * administrativa sobre un comprobante.
 *
 * Los conflictos y errores de negocio se comunican al cliente,
 * mientras que los errores técnicos permanecen en el servidor.
 */
function handleAdminTicketReviewError(
  error: unknown,
  res: Response,
): void {
  if (
    error instanceof AdminTicketValidationError ||
    error instanceof AdminTicketReviewValidationError
  ) {
    res.status(400).json({
      success: false,
      message: error.message,
    });

    return;
  }

  if (error instanceof AdminTicketNotFoundError) {
    res.status(404).json({
      success: false,
      message: error.message,
    });

    return;
  }

  if (error instanceof AdminTicketConflictError) {
    res.status(409).json({
      success: false,
      message: error.message,
    });

    return;
  }

  if (error instanceof AdminTicketApprovalError) {
    res.status(422).json({
      success: false,
      message: error.message,
      data: {
        results: error.results,
      },
    });

    return;
  }

  console.error(
    "Error durante una revisión administrativa de comprobantes.",
  );

  res.status(500).json({
    success: false,
    message:
      "No fue posible completar la revisión administrativa.",
  });
}

/**
 * Consultar la bandeja administrativa con filtros y paginación.
 */
export async function listAdminTicketsController(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const filters =
      validateAdminTicketFilters(req.query);

    const result = await listAdminTickets(
      filters,
    );

    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    handleAdminTicketError(error, res);
  }
}

/**
 * Consultar el detalle, la evidencia OCR y el historial del ticket.
 */
export async function getAdminTicketController(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = validateAdminTicketId(
      req.params.id,
    );

    const ticket = await findAdminTicketById(id);

    if (!ticket) {
      res.status(404).json({
        success: false,
        message:
          "El comprobante solicitado no existe.",
      });

      return;
    }

    res.status(200).json({
      success: true,
      data: ticket,
    });
  } catch (error) {
    handleAdminTicketError(error, res);
  }
}

/**
 * Entregar el archivo original después de verificar su referencia
 * y contenido mediante el servicio de almacenamiento privado.
 *
 * Las imágenes pueden visualizarse; los PDF se entregan como
 * archivos adjuntos para evitar su visualización integrada.
 */
export async function getAdminTicketFileController(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = validateAdminTicketId(
      req.params.id,
    );

    const reference = await findAdminTicketFile(
      id,
    );

    if (!reference) {
      res.status(404).json({
        success: false,
        message:
          "El comprobante solicitado no existe.",
      });

      return;
    }

    let content: Buffer;

    try {
      content = await localStorageService.read(
        reference.filePath,
        reference.mimeType,
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        res.status(404).json({
          success: false,
          message:
            "El archivo original no está disponible.",
        });

        return;
      }

      throw error;
    }

    const isPdf =
      reference.mimeType === "application/pdf";

    const extension = isPdf
      ? "pdf"
      : reference.mimeType === "image/jpeg"
        ? "jpg"
        : "png";

    const filename =
      `comprobante-${id}.${extension}`;

    const disposition = isPdf
      ? "attachment"
      : "inline";

    // Utilizar un nombre generado por el servidor, sin incorporar
    // nombres de archivos proporcionados por los participantes.
    res.setHeader(
      "Content-Disposition",
      `${disposition}; filename="${filename}"`,
    );

    res.setHeader(
      "Content-Type",
      reference.mimeType,
    );

    res.setHeader(
      "X-Content-Type-Options",
      "nosniff",
    );

    res.status(200).send(content);
  } catch (error) {
    handleAdminTicketError(error, res);
  }
}
/**
 * Corregir los datos autorizados de un comprobante.
 *
 * La identidad del administrador se obtiene exclusivamente
 * de la sesión autenticada, nunca del cuerpo de la solicitud.
 *
 * El servicio verifica la versión del comprobante, conserva
 * la evidencia original y registra la intervención manual.
 */
export async function correctAdminTicketController(
  req: Request,
  res: Response,
): Promise<void> {
  const session = res.locals.adminAuth as
    | ActiveAdminSession
    | undefined;

  if (!session) {
    res.status(401).json({
      success: false,
      message: "Debes iniciar sesión como administrador.",
    });

    return;
  }

  try {
    const id = validateAdminTicketId(
      req.params.id,
    );

    const input = validateAdminTicketCorrection(
      req.body,
    );

    const result = await correctAdminTicket(
      id,
      session.admin.id,
      input,
    );

    res.status(200).json({
      success: true,
      message:
        "El comprobante se corrigió correctamente.",
      data: result,
    });
  } catch (error) {
    handleAdminTicketReviewError(error, res);
  }
}
/**
 * Aprobar o rechazar manualmente un comprobante.
 *
 * La decisión requiere una justificación y una versión
 * vigente del comprobante.
 *
 * El servicio verifica las reglas aplicables y registra
 * la decisión junto con el administrador responsable.
 */
export async function reviewAdminTicketController(
  req: Request,
  res: Response,
): Promise<void> {
  const session = res.locals.adminAuth as
    | ActiveAdminSession
    | undefined;

  if (!session) {
    res.status(401).json({
      success: false,
      message: "Debes iniciar sesión como administrador.",
    });

    return;
  }

  try {
    const id = validateAdminTicketId(
      req.params.id,
    );

    const input = validateAdminTicketReview(
      req.body,
    );

    const result = await reviewAdminTicket(
      id,
      session.admin.id,
      input,
    );

    res.status(200).json({
      success: true,
      message:
        result.status === "approved"
          ? "El comprobante se aprobó correctamente."
          : "El comprobante se rechazó correctamente.",
      data: result,
    });
  } catch (error) {
    handleAdminTicketReviewError(error, res);
  }
}