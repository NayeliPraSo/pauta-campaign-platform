
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";

import {
  mkdir,
  open,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import type {
  StorageService,
  StoredFile,
} from "./storage.types.js";

import { validateTicketFile } from "../../modules/tickets/validation/validateTicketFile.js";

const DEFAULT_STORAGE_ROOT = path.resolve(
  process.cwd(),
  "storage",
  "tickets",
);

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const MIME_EXTENSIONS = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
} as const;

export class LocalStorageService implements StorageService {
  constructor(
    private readonly storageRoot: string = DEFAULT_STORAGE_ROOT,
  ) {}

  async save(
    fileBuffer: Buffer,
    originalFilename: string,
  ): Promise<StoredFile> {
    if (
      fileBuffer.length === 0 ||
      fileBuffer.length > MAX_FILE_SIZE
    ) {
      throw new Error("El tamaño del archivo es inválido.");
    }

    // Determinamos el MIME esperado por la extensión.
    const extension = path.extname(
      originalFilename,
    ).toLowerCase();

    const declaredMimeType =
      extension === ".pdf"
        ? "application/pdf"
        : extension === ".jpg" || extension === ".jpeg"
          ? "image/jpeg"
          : extension === ".png"
            ? "image/png"
            : null;

    if (!declaredMimeType) {
      throw new Error(
        "La extensión del archivo no está permitida.",
      );
    }

    // Verificamos que el contenido coincida
    // con el tipo esperado.
    const validation = validateTicketFile(
      fileBuffer,
      declaredMimeType,
    );

    if (!validation.valid || !validation.detectedMimeType) {
      throw new Error(
        validation.reason ??
          "El contenido del archivo no es válido.",
      );
    }

    // La extensión final proviene del contenido validado.
    const storedExtension =
      MIME_EXTENSIONS[validation.detectedMimeType];

    const filename = `${randomUUID()}${storedExtension}`;

    await mkdir(this.storageRoot, {
      recursive: true,
      mode: 0o700,
    });

    await writeFile(
      path.join(this.storageRoot, filename),
      fileBuffer,
      {
        flag: "wx",
        mode: 0o600,
      },
    );

    return {
      key: filename,
    };
  }

    /**
   * Recuperar un comprobante almacenado de forma privada.
   *
   * Valida la referencia interna, impide seguir enlaces simbólicos
   * en el archivo final y comprueba su tamaño y contenido.
   *
   * La autorización del usuario debe verificarse antes de invocar
   * este método desde un endpoint.
   */
  async read(
    key: string,
    expectedMimeType: string,
  ): Promise<Buffer> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$/.test(
        key,
      )
    ) {
      throw new Error(
        "La referencia del archivo es inválida.",
      );
    }

    const extension = path.extname(key);

    const storedMimeType =
      extension === ".pdf"
        ? "application/pdf"
        : extension === ".jpg"
          ? "image/jpeg"
          : "image/png";

    if (storedMimeType !== expectedMimeType) {
      throw new Error(
        "El tipo de archivo almacenado es inconsistente.",
      );
    }

    // Abrir el archivo sin seguir enlaces simbólicos.
    // O_NONBLOCK evita quedar bloqueado al abrir archivos especiales.
    const file = await open(
      path.join(this.storageRoot, key),
      constants.O_RDONLY |
        constants.O_NOFOLLOW |
        constants.O_NONBLOCK,
    );

    try {
      const stats = await file.stat();

      if (
        !stats.isFile() ||
        stats.size === 0 ||
        stats.size > MAX_FILE_SIZE
      ) {
        throw new Error(
          "El archivo almacenado no es válido.",
        );
      }

      // Limitar la lectura incluso si el archivo cambia de tamaño
      // después de consultar sus atributos.
      const buffer = Buffer.alloc(stats.size + 1);

      let bytesRead = 0;

      while (bytesRead < buffer.length) {
        const result = await file.read(
          buffer,
          bytesRead,
          buffer.length - bytesRead,
          bytesRead,
        );

        if (result.bytesRead === 0) {
          break;
        }

        bytesRead += result.bytesRead;
      }

      if (bytesRead !== stats.size) {
        throw new Error(
          "El archivo cambió durante su lectura.",
        );
      }

      const content = buffer.subarray(
        0,
        bytesRead,
      );

      const validation = validateTicketFile(
        content,
        expectedMimeType,
      );

      if (!validation.valid) {
        throw new Error(
          "El contenido almacenado no es válido.",
        );
      }

      return content;
    } finally {
      await file.close();
    }
  }

  async delete(key: string): Promise<void> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$/.test(
        key,
      )
    ) {
      throw new Error(
        "La referencia del archivo es inválida.",
      );
    }

    await unlink(path.join(this.storageRoot, key));
  }
}

export const localStorageService =
  new LocalStorageService();
