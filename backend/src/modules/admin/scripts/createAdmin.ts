/**
 * Herramienta de terminal para crear administradores.
 *
 * Solicita los datos de forma interactiva, oculta la contraseña
 * durante su captura y almacena únicamente su hash.
 */

import "dotenv/config";

import {
  createInterface,
} from "node:readline/promises";

import {
  Writable,
} from "node:stream";

import {
  stdin,
  stdout,
} from "node:process";

import {
  pool,
} from "../../../database/connection.js";

import {
  hashPassword,
} from "../../auth/password.js";

import {
  createAdmin,
} from "../auth/admin.repository.js";

import {
  validateAdminEmail,
} from "../auth/adminAuth.service.js";

/**
 * Solicitar una contraseña sin mostrar los caracteres
 * introducidos en la terminal.
 */
async function readHiddenPassword(
  prompt: string,
): Promise<string> {
  stdout.write(prompt);

  const hiddenOutput = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });

  const readline = createInterface({
    input: stdin,
    output: hiddenOutput,
    terminal: true,
  });

  try {
    return await readline.question("");
  } finally {
    readline.close();
    hiddenOutput.end();
    stdout.write("\n");
  }
}

/**
 * Validar los datos de una cuenta y registrar el administrador
 * mediante el repositorio correspondiente.
 */
async function main(): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error(
      "Este comando requiere una terminal interactiva.",
    );
  }

  const readline = createInterface({
    input: stdin,
    output: stdout,
  });

  let fullName: string;
  let email: string;

  try {
    fullName = (
      await readline.question("Nombre completo: ")
    ).trim();

    email = validateAdminEmail(
      await readline.question("Correo electrónico: "),
    );
  } finally {
    readline.close();
  }

  if (
    fullName.length === 0 ||
    fullName.length > 150
  ) {
    throw new Error(
      "Debes proporcionar un nombre válido.",
    );
  }

  const password = await readHiddenPassword(
    "Contraseña: ",
  );

  if (
    password.length < 12 ||
    Buffer.byteLength(password, "utf8") > 1024
  ) {
    throw new Error(
      "La contraseña debe tener al menos 12 caracteres y no superar 1024 bytes.",
    );
  }

  const confirmation = await readHiddenPassword(
    "Confirmar contraseña: ",
  );

  if (password !== confirmation) {
    throw new Error(
      "Las contraseñas no coinciden.",
    );
  }

  const passwordHash = await hashPassword(password);

  const admin = await createAdmin({
    fullName,
    email,
    passwordHash,
  });

  console.log("\nAdministrador creado correctamente.");
  console.log("ID:", admin.id);
  console.log("Nombre:", admin.full_name);
  console.log("Correo:", admin.email);
}

void main()
  .catch((error: unknown) => {
    const code =
      typeof error === "object" &&
      error !== null &&
      "code" in error
        ? error.code
        : undefined;

    if (code === "23505") {
      console.error(
        "Ya existe un administrador con ese correo electrónico.",
      );
    } else if (
      error instanceof Error &&
      code === undefined
    ) {
      console.error(error.message);
    } else {
      console.error(
        "No fue posible crear el administrador.",
      );
    }

    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });