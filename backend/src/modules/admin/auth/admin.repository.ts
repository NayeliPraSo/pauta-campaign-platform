/**
 * Repositorio de cuentas administrativas.
 *
 * Centraliza el acceso a PostgreSQL para crear y consultar
 * administradores independientes de los participantes.
 */

import { pool } from "../../../database/connection.js";
import type { Pool, PoolClient } from "pg";

/** Información administrativa que puede devolverse al cliente. */
export interface Admin {
  id: string;
  full_name: string;
  email: string;
}

/** Información interna utilizada durante la autenticación. */
export interface AdminCredentials extends Admin {
  password_hash: string;
  is_active: boolean;
}

/** Datos necesarios para crear una cuenta administrativa. */
export interface CreateAdminInput {
  fullName: string;
  email: string;
  passwordHash: string;
}

/**
 * Crear una cuenta administrativa.
 * La restricción de PostgreSQL evita correos duplicados.
 */
export async function createAdmin(
  input: CreateAdminInput,
  client: Pool | PoolClient = pool,
): Promise<Admin> {
  const result = await client.query<Admin>(
    `
      INSERT INTO admins (
        full_name,
        email,
        password_hash
      )
      VALUES ($1, $2, $3)
      RETURNING
        id::text AS id,
        full_name,
        email
    `,
    [
      input.fullName,
      input.email,
      input.passwordHash,
    ],
  );

  const admin = result.rows[0];

  if (!admin) {
    throw new Error(
      "No fue posible crear la cuenta administrativa.",
    );
  }

  return admin;
}

/**
 * Consultar las credenciales administrativas por correo.
 * El hash de contraseña se utiliza exclusivamente en el backend.
 */
export async function findAdminByEmail(
  email: string,
  client: Pool | PoolClient = pool,
): Promise<AdminCredentials | null> {
  const result = await client.query<AdminCredentials>(
    `
      SELECT
        id::text AS id,
        full_name,
        email,
        password_hash,
        is_active
      FROM admins
      WHERE LOWER(email) = LOWER($1)
      LIMIT 1
    `,
    [email],
  );

  return result.rows[0] ?? null;
}