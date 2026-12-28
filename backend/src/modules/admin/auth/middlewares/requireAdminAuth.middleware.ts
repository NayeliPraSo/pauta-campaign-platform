/**
 * Middleware de autorización administrativa.
 *
 * Impide acceder a recursos administrativos mediante sesiones
 * de participantes, sesiones expiradas o cuentas desactivadas.
 */

import type {
  NextFunction,
  Request,
  Response,
} from "express";

import {
  readAdminSessionToken,
} from "../adminSessionCookie.js";

import {
  validateAdminSession,
} from "../adminAuth.service.js";

/**
 * Crear el middleware con una dependencia sustituible
 * para verificar su comportamiento durante las pruebas.
 */
export function createRequireAdminAuthMiddleware(
  validateSession: typeof validateAdminSession =
    validateAdminSession,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const token = readAdminSessionToken(
        req.headers.cookie,
      );

      if (!token) {
        res.status(401).json({
          success: false,
          message: "Debes iniciar sesión como administrador.",
        });

        return;
      }

      const session = await validateSession(token);

      if (!session) {
        res.status(401).json({
          success: false,
          message:
            "La sesión administrativa no es válida o ha expirado.",
        });

        return;
      }

      // Mantener el contexto administrativo separado de
      // res.locals.auth, utilizado por los participantes.
      res.locals.adminAuth = session;

      next();
    } catch {
      console.error(
        "Error al verificar la sesión administrativa.",
      );

      res.status(500).json({
        success: false,
        message:
          "No fue posible verificar la sesión administrativa.",
      });
    }
  };
}

/** Middleware utilizado por los endpoints administrativos. */
export const requireAdminAuth =
  createRequireAdminAuthMiddleware();