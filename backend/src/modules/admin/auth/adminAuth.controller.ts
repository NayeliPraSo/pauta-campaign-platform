/**
 * Controladores de autenticación administrativa.
 *
 * Gestionan las solicitudes HTTP de acceso, cierre de sesión
 * y consulta de la cuenta administrativa autenticada.
 */

import type { Request, Response } from "express";

import {
  loginAdmin,
  logoutAdmin,
  AdminAuthValidationError,
  InvalidAdminCredentialsError,
} from "./adminAuth.service.js";

import {
  setAdminSessionCookie,
  clearAdminSessionCookie,
  readAdminSessionToken,
} from "./adminSessionCookie.js";

import type {
  ActiveAdminSession,
} from "./adminSessions.repository.js";

/**
 * Iniciar sesión y entregar el token exclusivamente
 * mediante una cookie HttpOnly.
 */
export async function loginAdminController(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const body = req.body;

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body)
    ) {
      throw new AdminAuthValidationError(
        "Los datos de inicio de sesión no son válidos.",
      );
    }

    const result = await loginAdmin({
      email: body.email,
      password: body.password,
    });

    setAdminSessionCookie(res, result.token);

    res.status(200).json({
      success: true,
      message: "Inicio de sesión exitoso.",
      data: {
        admin: result.admin,
        expiresAt: result.expiresAt,
      },
    });
  } catch (error) {
    if (error instanceof AdminAuthValidationError) {
      res.status(400).json({
        success: false,
        message: error.message,
      });

      return;
    }

    if (error instanceof InvalidAdminCredentialsError) {
      res.status(401).json({
        success: false,
        message: error.message,
      });

      return;
    }

    console.error(
      "Error al iniciar sesión administrativa.",
    );

    res.status(500).json({
      success: false,
      message: "No fue posible iniciar sesión.",
    });
  }
}

/**
 * Revocar la sesión administrativa y eliminar su cookie.
 * No modifica las sesiones de participantes.
 */
export async function logoutAdminController(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const token = readAdminSessionToken(
      req.headers.cookie,
    );

    if (token) {
      await logoutAdmin(token);
    }

    clearAdminSessionCookie(res);

    res.status(200).json({
      success: true,
      message: "Sesión cerrada correctamente.",
    });
  } catch {
    console.error(
      "Error al cerrar la sesión administrativa.",
    );

    res.status(500).json({
      success: false,
      message: "No fue posible cerrar la sesión.",
    });
  }
}

/**
 * Devolver la información pública del administrador
 * previamente autenticado por el middleware.
 */
export function getCurrentAdminController(
  _req: Request,
  res: Response,
): void {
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

  res.status(200).json({
    success: true,
    data: {
      admin: session.admin,
      expiresAt: session.expiresAt,
    },
  });
}