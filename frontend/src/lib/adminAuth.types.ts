
import type { RespuestaAPI } from "./auth.types";

/**
 * Información pública de un administrador autenticado.
 *
 * No incluye contraseñas, tokens ni información
 * interna de las sesiones administrativas.
 */
export interface Administrador {
  id: string;
  full_name: string;
  email: string;
}

/**
 * Credenciales enviadas a POST /api/admin/auth/login.
 */
export interface CredencialesAdminLogin {
  email: string;
  password: string;
}

/**
 * Respuesta exitosa del inicio de sesión administrativo.
 *
 * El backend establece una cookie HttpOnly independiente
 * de la utilizada por los participantes.
 */
export type RespuestaAdminLogin = RespuestaAPI<{
  admin: Administrador;
  expiresAt: string;
}>;

/**
 * Respuesta de GET /api/admin/auth/me.
 *
 * Permite consultar la identidad administrativa y la
 * fecha de expiración de su sesión vigente.
 */
export type RespuestaAdminSesion = RespuestaAPI<{
  admin: Administrador;
  expiresAt: string;
}>;

/**
 * Respuesta de POST /api/admin/auth/logout.
 */
export interface RespuestaAdminLogout {
  success: true;
  message: string;
}
