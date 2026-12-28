
/**
 * Servicio de autenticación administrativa del frontend.
 *
 * Centraliza las solicitudes relacionadas con el acceso,
 * la consulta y el cierre de sesiones administrativas.
 *
 * La autenticación y autorización efectivas se realizan
 * exclusivamente en el backend.
 */

import { apiFetch } from "./api";

import type {
  CredencialesAdminLogin,
  RespuestaAdminLogin,
  RespuestaAdminSesion,
  RespuestaAdminLogout,
} from "./adminAuth.types";

/**
 * Iniciar una sesión administrativa.
 *
 * El backend verifica las credenciales y establece
 * la cookie HttpOnly correspondiente.
 */
export async function iniciarSesionAdmin(
  credentials: CredencialesAdminLogin,
): Promise<RespuestaAdminLogin> {
  return apiFetch<
    RespuestaAdminLogin,
    CredencialesAdminLogin
  >("/api/admin/auth/login", {
    method: "POST",
    body: credentials,
  });
}

/**
 * Consultar la sesión administrativa actual.
 *
 * El backend responde con HTTP 401 cuando no existe
 * una sesión administrativa válida.
 *
 * Se evita utilizar respuestas almacenadas en caché.
 */
export async function obtenerSesionAdmin(): Promise<RespuestaAdminSesion> {
  return apiFetch<RespuestaAdminSesion>(
    "/api/admin/auth/me",
    {
      method: "GET",
      cache: "no-store",
    },
  );
}

/**
 * Cerrar la sesión administrativa actual.
 *
 * La revocación de la sesión y la eliminación de
 * la cookie se realizan en el backend.
 *
 * Esta operación no modifica la sesión del participante.
 */
export async function cerrarSesionAdmin(): Promise<RespuestaAdminLogout> {
  return apiFetch<RespuestaAdminLogout>(
    "/api/admin/auth/logout",
    {
      method: "POST",
    },
  );
}
