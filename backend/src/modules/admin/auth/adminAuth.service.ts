/**
 * Servicio de autenticación administrativa.
 *
 * Valida credenciales, crea sesiones independientes y controla
 * su vigencia y revocación.
 */

import {
  findAdminByEmail,
  type Admin,
} from "./admin.repository.js";

import {
  createAdminSession,
  findActiveAdminSession,
  revokeAdminSession,
  type ActiveAdminSession,
} from "./adminSessions.repository.js";

import {
  verifyPassword,
} from "../../auth/password.js";

import {
  generateSessionToken,
  hashSessionToken,
} from "../../auth/sessionToken.js";

import {
  ADMIN_SESSION_DURATION_MS,
} from "./adminSessionCookie.js";

// Ejecutar una verificación de contraseña incluso cuando
// la cuenta no existe para reducir diferencias de tiempo.
const DUMMY_PASSWORD_HASH =
  `scrypt:${"0".repeat(32)}:${"0".repeat(128)}`;

/** Error relacionado con entradas de autenticación inválidas. */
export class AdminAuthValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminAuthValidationError";
  }
}

/** Error genérico que evita revelar la existencia de cuentas. */
export class InvalidAdminCredentialsError extends Error {
  constructor() {
    super("Correo electrónico o contraseña incorrectos.");
    this.name = "InvalidAdminCredentialsError";
  }
}

/** Credenciales recibidas desde una solicitud de acceso. */
export interface AdminLoginInput {
  email: unknown;
  password: unknown;
}

/** Resultado interno de un inicio de sesión exitoso. */
export interface AdminLoginResult {
  admin: Admin;
  token: string;
  expiresAt: Date;
}

/** Dependencias sustituibles durante las pruebas automatizadas. */
export interface AdminAuthDependencies {
  findAdmin?: typeof findAdminByEmail;
  verifyPassword?: typeof verifyPassword;
  createSession?: typeof createAdminSession;
  generateToken?: typeof generateSessionToken;
  hashToken?: typeof hashSessionToken;
  now?: () => Date;
}

/** Normalizar y validar el correo administrativo. */
export function validateAdminEmail(
  value: unknown,
): string {
  const email =
    typeof value === "string"
      ? value.trim().toLowerCase()
      : "";

  if (
    !email ||
    email.length > 255 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new AdminAuthValidationError(
      "Debes proporcionar un correo electrónico válido.",
    );
  }

  return email;
}

/**
 * Validar credenciales sin modificar la contraseña recibida.
 * El límite de tamaño evita entradas excesivamente grandes.
 */
export function validateAdminLoginInput(
  input: AdminLoginInput,
): { email: string; password: string } {
  const email = validateAdminEmail(input?.email);
  const password = input?.password;

  if (
    typeof password !== "string" ||
    password.length === 0 ||
    Buffer.byteLength(password, "utf8") > 1024
  ) {
    throw new AdminAuthValidationError(
      "Debes proporcionar una contraseña válida.",
    );
  }

  return {
    email,
    password,
  };
}

/**
 * Autenticar una cuenta activa y crear una sesión administrativa.
 * El token original se devuelve únicamente al controlador.
 */
export async function loginAdmin(
  input: AdminLoginInput,
  dependencies: AdminAuthDependencies = {},
): Promise<AdminLoginResult> {
  const { email, password } =
    validateAdminLoginInput(input);

  const findAdmin =
    dependencies.findAdmin ?? findAdminByEmail;

  const verify =
    dependencies.verifyPassword ?? verifyPassword;

  const createSession =
    dependencies.createSession ?? createAdminSession;

  const generateToken =
    dependencies.generateToken ?? generateSessionToken;

  const hashToken =
    dependencies.hashToken ?? hashSessionToken;

  const now =
    dependencies.now ?? (() => new Date());

  const admin = await findAdmin(email);

  const passwordIsValid = await verify(
    password,
    admin?.password_hash ?? DUMMY_PASSWORD_HASH,
  );

  if (
    !admin ||
    !admin.is_active ||
    !passwordIsValid
  ) {
    throw new InvalidAdminCredentialsError();
  }

  const token = generateToken();

  const expiresAt = new Date(
    now().getTime() + ADMIN_SESSION_DURATION_MS,
  );

  const created = await createSession({
    adminId: admin.id,
    tokenHash: hashToken(token),
    expiresAt,
  });

  if (!created) {
    throw new InvalidAdminCredentialsError();
  }

  return {
    admin: {
      id: admin.id,
      full_name: admin.full_name,
      email: admin.email,
    },
    token,
    expiresAt,
  };
}

/**
 * Validar una sesión consultando exclusivamente
 * el repositorio de sesiones administrativas.
 */
export async function validateAdminSession(
  token: string,
  findSession: typeof findActiveAdminSession =
    findActiveAdminSession,
): Promise<ActiveAdminSession | null> {
  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return null;
  }

  return findSession(hashSessionToken(token));
}

/** Revocar una sesión administrativa mediante su token. */
export async function logoutAdmin(
  token: string,
  revokeSession: typeof revokeAdminSession =
    revokeAdminSession,
): Promise<boolean> {
  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return false;
  }

  return revokeSession(hashSessionToken(token));
}