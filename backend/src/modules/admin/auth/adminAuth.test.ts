/**
 * Pruebas esenciales de autenticación administrativa.
 *
 * Verifican credenciales, creación de sesiones, protección
 * de datos sensibles y separación de cookies.
 * No requieren una conexión real a PostgreSQL.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  loginAdmin,
  logoutAdmin,
  validateAdminSession,
  InvalidAdminCredentialsError,
  AdminAuthValidationError,
  type AdminAuthDependencies,
} from "./adminAuth.service.js";

import {
  readAdminSessionToken,
  getAdminSessionCookieOptions,
  ADMIN_SESSION_DURATION_MS,
} from "./adminSessionCookie.js";

import {
  hashSessionToken,
} from "../../auth/sessionToken.js";

import type {
  AdminCredentials,
} from "./admin.repository.js";

// Cuenta y token ficticios utilizados exclusivamente en pruebas.
const admin: AdminCredentials = {
  id: "1",
  full_name: "Administrador de prueba",
  email: "admin@example.com",
  password_hash: "hash-de-prueba",
  is_active: true,
};

const token = "a".repeat(64);

const input = {
  email: " ADMIN@example.com ",
  password: "PasswordDePrueba123",
};

/** Crear dependencias simuladas para el servicio. */
function createDependencies(
  overrides: AdminAuthDependencies = {},
): AdminAuthDependencies {
  return {
    findAdmin: async () => admin,
    verifyPassword: async () => true,
    createSession: async () => true,
    generateToken: () => token,
    now: () => new Date("2026-12-14T12:00:00Z"),
    ...overrides,
  };
}

// Una cuenta activa puede iniciar sesión sin exponer su hash.
test("autentica una cuenta administrativa activa", async () => {
  const result = await loginAdmin(
    input,
    createDependencies({
      findAdmin: async (email) => {
        assert.equal(email, "admin@example.com");
        return admin;
      },
      createSession: async (session) => {
        assert.equal(session.adminId, "1");

        assert.equal(
          session.tokenHash,
          hashSessionToken(token),
        );

        assert.equal(
          session.expiresAt.toISOString(),
          "2026-12-15T00:00:00.000Z",
        );

        return true;
      },
    }),
  );

  assert.deepEqual(result.admin, {
    id: "1",
    full_name: "Administrador de prueba",
    email: "admin@example.com",
  });

  assert.equal(result.token, token);
});

// Las credenciales incorrectas no deben crear sesiones.
test("rechaza una contraseña incorrecta", async () => {
  await assert.rejects(
    loginAdmin(
      input,
      createDependencies({
        verifyPassword: async () => false,
        createSession: async () => {
          assert.fail("No debe crear una sesión.");
        },
      }),
    ),
    InvalidAdminCredentialsError,
  );
});

// Las cuentas inexistentes mantienen una verificación de hash.
test("rechaza una cuenta inexistente", async () => {
  let verificationExecuted = false;

  await assert.rejects(
    loginAdmin(
      input,
      createDependencies({
        findAdmin: async () => null,
        verifyPassword: async (_password, hash) => {
          verificationExecuted = true;
          assert.match(hash, /^scrypt:/);
          return false;
        },
      }),
    ),
    InvalidAdminCredentialsError,
  );

  assert.equal(verificationExecuted, true);
});

// Una cuenta desactivada no puede iniciar sesión.
test("rechaza una cuenta administrativa desactivada", async () => {
  await assert.rejects(
    loginAdmin(
      input,
      createDependencies({
        findAdmin: async () => ({
          ...admin,
          is_active: false,
        }),
        createSession: async () => {
          assert.fail("No debe crear una sesión.");
        },
      }),
    ),
    InvalidAdminCredentialsError,
  );
});

// La desactivación durante el acceso impide crear la sesión.
test("rechaza el acceso si no se puede crear la sesión", async () => {
  await assert.rejects(
    loginAdmin(
      input,
      createDependencies({
        createSession: async () => false,
      }),
    ),
    InvalidAdminCredentialsError,
  );
});

// Las entradas inválidas se rechazan antes de consultar cuentas.
test("rechaza un correo electrónico inválido", async () => {
  await assert.rejects(
    loginAdmin(
      {
        ...input,
        email: "correo-invalido",
      },
      createDependencies({
        findAdmin: async () => {
          assert.fail("No debe consultar PostgreSQL.");
        },
      }),
    ),
    AdminAuthValidationError,
  );
});

// Una contraseña excesivamente grande no debe procesarse.
test("rechaza contraseñas excesivamente grandes", async () => {
  await assert.rejects(
    loginAdmin(
      {
        ...input,
        password: "a".repeat(1025),
      },
      createDependencies(),
    ),
    AdminAuthValidationError,
  );
});

// Una cookie de participante no concede acceso administrativo.
test("ignora las cookies de participantes", () => {
  assert.equal(
    readAdminSessionToken(`pauta_session=${token}`),
    null,
  );
});

// Ambas cookies pueden coexistir sin interferencias.
test("identifica exclusivamente la cookie administrativa", () => {
  assert.equal(
    readAdminSessionToken(
      `pauta_session=${"b".repeat(64)}; ` +
      `pauta_admin_session=${token}`,
    ),
    token,
  );
});

// Las cookies administrativas duplicadas son ambiguas.
test("rechaza cookies administrativas duplicadas", () => {
  assert.equal(
    readAdminSessionToken(
      `pauta_admin_session=${token}; ` +
      `pauta_admin_session=${token}`,
    ),
    null,
  );
});

// La configuración limita la exposición de la cookie.
test("configura una cookie administrativa independiente", () => {
  const options = getAdminSessionCookieOptions();

  assert.equal(options.httpOnly, true);
  assert.equal(options.sameSite, "lax");
  assert.equal(options.path, "/api/admin");

  assert.equal(
    options.maxAge,
    ADMIN_SESSION_DURATION_MS,
  );

  assert.equal(
    options.secure,
    process.env.NODE_ENV === "production",
  );
});

// Los tokens inválidos no deben llegar al repositorio.
test("rechaza tokens administrativos inválidos", async () => {
  const result = await validateAdminSession(
    "token-invalido",
    async () => {
      assert.fail("No debe consultar sesiones.");
    },
  );

  assert.equal(result, null);
});

// El servicio consulta sesiones mediante el hash del token.
test("consulta sesiones administrativas mediante su hash", async () => {
  const session = {
    sessionId: "1",
    expiresAt: new Date("2026-12-15T00:00:00Z"),
    admin: {
      id: "1",
      full_name: admin.full_name,
      email: admin.email,
    },
  };

  const result = await validateAdminSession(
    token,
    async (tokenHash) => {
      assert.equal(
        tokenHash,
        hashSessionToken(token),
      );

      return session;
    },
  );

  assert.deepEqual(result, session);
});

// Las sesiones no vigentes no conceden autorización.
test("rechaza sesiones administrativas no vigentes", async () => {
  const result = await validateAdminSession(
    token,
    async () => null,
  );

  assert.equal(result, null);
});

// El cierre de sesión revoca únicamente el token administrativo.
test("revoca una sesión administrativa mediante su hash", async () => {
  const result = await logoutAdmin(
    token,
    async (tokenHash) => {
      assert.equal(
        tokenHash,
        hashSessionToken(token),
      );

      return true;
    },
  );

  assert.equal(result, true);
});