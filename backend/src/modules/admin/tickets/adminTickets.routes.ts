/**
 * Rutas de consulta y revisión administrativa de comprobantes.
 *
 * Todas las operaciones requieren una sesión administrativa válida.
 * Las operaciones de escritura también requieren un origen confiable.
 */

import { Router } from "express";

import {
  requireAdminAuth,
} from "../auth/middlewares/requireAdminAuth.middleware.js";

import {
  requireTrustedOrigin,
} from "../../auth/middlewares/requireTrustedOrigin.middleware.js";

import {
  getAdminTicketController,
  getAdminTicketFileController,
  listAdminTicketsController,
  correctAdminTicketController,
  reviewAdminTicketController,
} from "./adminTickets.controller.js";

/** Router protegido de la bandeja administrativa. */
export const adminTicketsRouter = Router();

// Evitar que navegadores o intermediarios almacenen respuestas
// administrativas que contienen información privada.
adminTicketsRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");

  next();
});

// La autenticación se aplica a todas las rutas del módulo.
adminTicketsRouter.use(requireAdminAuth);

/** Consultar la bandeja administrativa de comprobantes. */
adminTicketsRouter.get(
  "/",
  listAdminTicketsController,
);

/** Recuperar el archivo original del comprobante. */
adminTicketsRouter.get(
  "/:id/file",
  getAdminTicketFileController,
);

/** Consultar el detalle y el historial del comprobante. */
adminTicketsRouter.get(
  "/:id",
  getAdminTicketController,
);

/**
 * Corregir los campos autorizados de un comprobante.
 *
 * La validación de origen protege las operaciones de escritura
 * realizadas mediante sesiones administrativas con cookies.
 */
adminTicketsRouter.patch(
  "/:id",
  requireTrustedOrigin,
  correctAdminTicketController,
);

/**
 * Registrar una decisión administrativa de aprobación o rechazo.
 *
 * La decisión y su auditoría se guardan dentro de una
 * misma transacción PostgreSQL.
 */
adminTicketsRouter.post(
  "/:id/review",
  requireTrustedOrigin,
  reviewAdminTicketController,
);