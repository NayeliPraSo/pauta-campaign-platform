/**
 * Configuración de la cookie de autenticación administrativa.
 *
 * Mantiene las sesiones administrativas separadas de las
 * sesiones de participantes mediante una cookie independiente.
 */

import type { CookieOptions, Response } from "express";

/** Nombre exclusivo de la cookie administrativa. */
export const ADMIN_SESSION_COOKIE_NAME =
  "pauta_admin_session";

/** Duración máxima de una sesión administrativa: 12 horas. */
export const ADMIN_SESSION_DURATION_MS =
  12 * 60 * 60 * 1000;

/**
 * Configurar las medidas de seguridad de la cookie.
 * La ruta limita su envío a los endpoints administrativos.
 */
export function getAdminSessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/admin",
    maxAge: ADMIN_SESSION_DURATION_MS,
  };
}

/** Enviar el token administrativo mediante una cookie HttpOnly. */
export function setAdminSessionCookie(
  res: Response,
  token: string,
): void {
  res.cookie(
    ADMIN_SESSION_COOKIE_NAME,
    token,
    getAdminSessionCookieOptions(),
  );
}

/** Eliminar la cookie utilizando sus atributos originales. */
export function clearAdminSessionCookie(
  res: Response,
): void {
  const { maxAge: _maxAge, ...options } =
    getAdminSessionCookieOptions();

  res.clearCookie(
    ADMIN_SESSION_COOKIE_NAME,
    options,
  );
}

/**
 * Obtener exclusivamente el token administrativo.
 * Rechaza cookies duplicadas y tokens con formato inválido.
 */
export function readAdminSessionToken(
  cookieHeader: string | undefined,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  let token: string | null = null;

  for (const cookie of cookieHeader.split(";")) {
    const separatorIndex = cookie.indexOf("=");

    if (separatorIndex === -1) {
      continue;
    }

    const name = cookie
      .slice(0, separatorIndex)
      .trim();

    if (name !== ADMIN_SESSION_COOKIE_NAME) {
      continue;
    }

    if (token !== null) {
      return null;
    }

    const value = cookie
      .slice(separatorIndex + 1)
      .trim();

    if (!/^[a-f0-9]{64}$/.test(value)) {
      return null;
    }

    token = value;
  }

  return token;
}