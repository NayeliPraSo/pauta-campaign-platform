/**
 * Pruebas esenciales de las consultas administrativas de comprobantes.
 *
 * Verifica parámetros, autorización HTTP y recuperación segura
 * de archivos sin modificar los datos de la campaña.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";

import { tmpdir } from "node:os";
import path from "node:path";

import express from "express";

import {
  AdminTicketValidationError,
  validateAdminTicketFilters,
  validateAdminTicketId,
} from "./adminTickets.controller.js";

import {
  adminTicketsRouter,
} from "./adminTickets.routes.js";

import {
  LocalStorageService,
} from "../../../services/storage/localStorage.service.js";

/** Contenido mínimo con firma PNG para las pruebas de almacenamiento. */
const PNG_BUFFER = Buffer.from([
  137, 80, 78, 71, 13, 10, 26, 10,
]);

/** Referencia interna válida para simular archivos almacenados. */
const FILE_KEY =
  "12345678-1234-1234-1234-123456789abc.png";

/**
 * Crear un directorio temporal independiente del almacenamiento
 * real y eliminarlo al finalizar cada prueba.
 */
async function withTemporaryStorage(
  callback: (
    storage: LocalStorageService,
    directory: string,
  ) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(
    path.join(tmpdir(), "pauta-admin-tickets-"),
  );

  try {
    await callback(
      new LocalStorageService(directory),
      directory,
    );
  } finally {
    await rm(directory, {
      recursive: true,
      force: true,
    });
  }
}

// Verificar los valores predeterminados de la bandeja.
test("utiliza los filtros predeterminados", () => {
  assert.deepEqual(
    validateAdminTicketFilters({}),
    {
      status: null,
      search: "",
      page: 1,
      limit: 20,
    },
  );
});

// Verificar la combinación de filtros válidos.
test("acepta estado, búsqueda y paginación válidos", () => {
  assert.deepEqual(
    validateAdminTicketFilters({
      status: "requires_review",
      search: "  Walmart  ",
      page: "2",
      limit: "100",
    }),
    {
      status: "requires_review",
      search: "Walmart",
      page: 2,
      limit: 100,
    },
  );
});

// Todos los estados existentes deben estar disponibles.
test("acepta los cinco estados de comprobantes", () => {
  for (const status of [
    "pending",
    "processing",
    "requires_review",
    "approved",
    "rejected",
  ]) {
    assert.equal(
      validateAdminTicketFilters({ status }).status,
      status,
    );
  }
});

// Rechazar estados que no forman parte del modelo.
test("rechaza estados desconocidos", () => {
  assert.throws(
    () =>
      validateAdminTicketFilters({
        status: "deleted",
      }),
    AdminTicketValidationError,
  );
});

// Evitar parámetros repetidos o estructuras inesperadas.
test("rechaza parámetros de tipo arreglo", () => {
  for (const parameter of [
    "status",
    "search",
    "page",
    "limit",
  ]) {
    assert.throws(
      () =>
        validateAdminTicketFilters({
          [parameter]: ["1", "2"],
        }),
      AdminTicketValidationError,
    );
  }
});

// Impedir búsquedas excesivas o caracteres nulos.
test("rechaza textos de búsqueda inválidos", () => {
  for (const search of [
    "a".repeat(256),
    "Walmart\0",
    123,
  ]) {
    assert.throws(
      () =>
        validateAdminTicketFilters({ search }),
      AdminTicketValidationError,
    );
  }
});

// Verificar límites y formatos de paginación.
test("rechaza páginas y límites inválidos", () => {
  for (const query of [
    { page: "0" },
    { page: "-1" },
    { page: "1.5" },
    { page: "1e3" },
    { limit: "0" },
    { limit: "101" },
    { limit: "2.5" },
    { page: "9007199254740992" },
    {
      page: "9007199254740991",
      limit: "100",
    },
  ]) {
    assert.throws(
      () => validateAdminTicketFilters(query),
      AdminTicketValidationError,
    );
  }
});

// Conservar identificadores BIGINT sin perder precisión.
test("acepta identificadores positivos dentro del rango BIGINT", () => {
  assert.equal(
    validateAdminTicketId("19"),
    "19",
  );

  assert.equal(
    validateAdminTicketId(
      "9223372036854775807",
    ),
    "9223372036854775807",
  );
});

// Impedir identificadores inválidos antes de consultar PostgreSQL.
test("rechaza identificadores de comprobantes inválidos", () => {
  for (const id of [
    undefined,
    null,
    19,
    "0",
    "-1",
    "1.5",
    "1e3",
    "19 OR 1=1",
    "9223372036854775808",
  ]) {
    assert.throws(
      () => validateAdminTicketId(id),
      AdminTicketValidationError,
    );
  }
});

// Comprobar que el contenido recuperado coincide con el guardado.
test("recupera un archivo almacenado correctamente", async () => {
  await withTemporaryStorage(
    async (storage) => {
      const stored = await storage.save(
        PNG_BUFFER,
        "comprobante.png",
      );

      const content = await storage.read(
        stored.key,
        "image/png",
      );

      assert.deepEqual(content, PNG_BUFFER);
    },
  );
});

// Impedir referencias que intenten salir del directorio privado.
test("rechaza referencias de archivo inválidas", async () => {
  await withTemporaryStorage(
    async (storage) => {
      for (const key of [
        "../comprobante.png",
        "/tmp/comprobante.png",
        "comprobante.png",
        `../${FILE_KEY}`,
      ]) {
        await assert.rejects(
          storage.read(key, "image/png"),
        );
      }
    },
  );
});

// Verificar que la extensión y el MIME registrado sean consistentes.
test("rechaza archivos con tipo MIME inconsistente", async () => {
  await withTemporaryStorage(
    async (storage) => {
      const stored = await storage.save(
        PNG_BUFFER,
        "comprobante.png",
      );

      await assert.rejects(
        storage.read(
          stored.key,
          "application/pdf",
        ),
      );
    },
  );
});

// No confiar únicamente en la extensión del archivo almacenado.
test("rechaza contenido almacenado inválido", async () => {
  await withTemporaryStorage(
    async (storage, directory) => {
      await writeFile(
        path.join(directory, FILE_KEY),
        Buffer.from("Contenido inválido"),
      );

      await assert.rejects(
        storage.read(FILE_KEY, "image/png"),
      );
    },
  );
});

// No entregar archivos vacíos ni superiores al límite de carga.
test("rechaza archivos vacíos o demasiado grandes", async () => {
  await withTemporaryStorage(
    async (storage, directory) => {
      const filePath = path.join(
        directory,
        FILE_KEY,
      );

      await writeFile(
        filePath,
        Buffer.alloc(0),
      );

      await assert.rejects(
        storage.read(FILE_KEY, "image/png"),
      );

      await writeFile(
        filePath,
        Buffer.alloc(
          10 * 1024 * 1024 + 1,
        ),
      );

      await assert.rejects(
        storage.read(FILE_KEY, "image/png"),
      );
    },
  );
});

// Impedir la recuperación de archivos mediante enlaces simbólicos.
test("rechaza enlaces simbólicos", async () => {
  await withTemporaryStorage(
    async (storage, directory) => {
      const target = path.join(
        directory,
        "target.png",
      );

      await writeFile(target, PNG_BUFFER);

      await symlink(
        target,
        path.join(directory, FILE_KEY),
      );

      await assert.rejects(
        storage.read(FILE_KEY, "image/png"),
      );
    },
  );
});

// Verificar que el servicio identifica archivos inexistentes.
test("rechaza archivos inexistentes", async () => {
  await withTemporaryStorage(
    async (storage) => {
      await assert.rejects(
        storage.read(FILE_KEY, "image/png"),
        { code: "ENOENT" },
      );
    },
  );
});

// Verificar la protección de las tres rutas sin consultar PostgreSQL.
test("protege las consultas administrativas sin sesión", async () => {
  const app = express();

  app.use(
    "/api/admin/tickets",
    adminTicketsRouter,
  );

  const server = app.listen(
    0,
    "127.0.0.1",
  );

  try {
    if (!server.listening) {
      await new Promise<void>(
        (resolve, reject) => {
          server.once("listening", resolve);
          server.once("error", reject);
        },
      );
    }

    const address = server.address();

    assert.ok(
      address &&
        typeof address !== "string",
    );

    const baseUrl =
      `http://127.0.0.1:${address.port}/api/admin/tickets`;

    for (const route of [
      "",
      "/19",
      "/19/file",
    ]) {
      const response = await fetch(
        `${baseUrl}${route}`,
      );

      assert.equal(response.status, 401);

      assert.equal(
        response.headers.get("cache-control"),
        "no-store",
      );

      const body = await response.json();

      assert.deepEqual(body, {
        success: false,
        message:
          "Debes iniciar sesión como administrador.",
      });
    }
  } finally {
    await new Promise<void>(
      (resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      },
    );
  }
});