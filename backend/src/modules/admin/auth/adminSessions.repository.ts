/**
 * Repositorio de sesiones administrativas.
 *
 * Gestiona la persistencia, consulta y revocación de sesiones
 * sin acceder a las sesiones de participantes.
 */

import { pool } from "../../../database/connection.js";
import type { Pool, PoolClient } from "pg";
import type { Admin } from "./admin.repository.js";

/** Datos necesarios para registrar una sesión administrativa. */
export interface CreateAdminSessionInput {
  adminId: string;
  tokenHash: string;
  expiresAt: Date;
}

/** Información de una sesión administrativa válida. */
export interface ActiveAdminSession {
  sessionId: string;
  expiresAt: Date;
  admin: Admin;
}

/** Resultado interno de la consulta de una sesión activa. */
interface ActiveAdminSessionRow {
  session_id: string;
  expires_at: Date;
  admin_id: string;
  full_name: string;
  email: string;
}

/**
 * Registrar una sesión únicamente si la cuenta continúa activa.
 * Nunca se almacena el token original.
 */
export async function createAdminSession(
  input: CreateAdminSessionInput,
  client: Pool | PoolClient = pool,
): Promise<boolean> {
  const result = await client.query(
    `
      INSERT INTO admin_sessions (
        admin_id,
        token_hash,
        expires_at
      )
      SELECT
        id,
        $2,
        $3
      FROM admins
      WHERE id = $1
        AND is_active = TRUE
    `,
    [
      input.adminId,
      input.tokenHash,
      input.expiresAt,
    ],
  );

  return result.rowCount === 1;
}

/**
 * Consultar una sesión vigente, no revocada y perteneciente
 * a una cuenta administrativa activa.
 */
export async function findActiveAdminSession(
  tokenHash: string,
  client: Pool | PoolClient = pool,
): Promise<ActiveAdminSession | null> {
  const result = await client.query<ActiveAdminSessionRow>(
    `
      SELECT
        s.id::text AS session_id,
        s.expires_at,
        a.id::text AS admin_id,
        a.full_name,
        a.email
      FROM admin_sessions AS s
      INNER JOIN admins AS a
        ON a.id = s.admin_id
      WHERE s.token_hash = $1
        AND s.expires_at > NOW()
        AND s.revoked_at IS NULL
        AND a.is_active = TRUE
      LIMIT 1
    `,
    [tokenHash],
  );

  const row = result.rows[0];

  if (!row) {
    return null;
  }

  return {
    sessionId: row.session_id,
    expiresAt: row.expires_at,
    admin: {
      id: row.admin_id,
      full_name: row.full_name,
      email: row.email,
    },
  };
}

/**
 * Revocar una sesión sin eliminar su registro.
 * Permite conservar evidencia de las sesiones administrativas.
 */
export async function revokeAdminSession(
  tokenHash: string,
  client: Pool | PoolClient = pool,
): Promise<boolean> {
  const result = await client.query(
    `
      UPDATE admin_sessions
      SET revoked_at = NOW()
      WHERE token_hash = $1
        AND revoked_at IS NULL
        AND expires_at > NOW()
    `,
    [tokenHash],
  );

  return (result.rowCount ?? 0) > 0;
}