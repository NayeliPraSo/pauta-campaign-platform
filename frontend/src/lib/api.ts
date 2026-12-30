/**
 * Cliente HTTP compartido de la plataforma.
 *
 * Centraliza las solicitudes autenticadas, el tratamiento
 * de errores y la recuperación de respuestas JSON o binarias.
 */

const API_URL = import.meta.env.PUBLIC_API_URL;

/** Error HTTP devuelto por la API. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Opciones admitidas por el cliente HTTP. */
interface ApiOptions<TBody = unknown>
  extends Omit<RequestInit, "body"> {
  body?: TBody | BodyInit | null;
}

/**
 * Ejecutar una solicitud HTTP.
 *
 * Centraliza la preparación del cuerpo, las credenciales
 * y el tratamiento de respuestas HTTP de error.
 */
async function requestApi<TBody = unknown>(
  endpoint: string,
  options: ApiOptions<TBody> = {},
): Promise<Response> {
  const { body, headers, ...rest } = options;

  const requestHeaders = new Headers(headers);

  let requestBody: BodyInit | null | undefined = body as
    | BodyInit
    | null
    | undefined;

  if (
    body !== null &&
    body !== undefined &&
    typeof body === "object" &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    !(body instanceof URLSearchParams)
  ) {
    requestHeaders.set("Content-Type", "application/json");

    requestBody = JSON.stringify(body);
  }

  const response = await fetch(
    `${API_URL}${endpoint}`,
    {
      ...rest,
      headers: requestHeaders,
      body: requestBody,
      credentials: "include",
    },
  );

  if (!response.ok) {
    let message = `Error HTTP ${response.status}`;

    try {
      const errorData = await response.json();

      if (typeof errorData?.message === "string") {
        message = errorData.message;
      }
    } catch {
      // La respuesta no contiene JSON válido.
    }

    throw new ApiError(response.status, message);
  }

  return response;
}

/**
 * Ejecutar una solicitud y recuperar su respuesta JSON.
 *
 * Conserva el contrato utilizado por los servicios
 * existentes de participantes y administradores.
 */
export async function apiFetch<T, TBody = unknown>(
  endpoint: string,
  options: ApiOptions<TBody> = {},
): Promise<T> {
  const response = await requestApi(
    endpoint,
    options,
  );

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

/**
 * Recuperar una respuesta binaria autenticada.
 *
 * Se utiliza para obtener archivos protegidos sin
 * exponer referencias físicas de almacenamiento.
 */
export async function apiFetchBlob(
  endpoint: string,
  options: ApiOptions = {},
): Promise<Blob> {
  const response = await requestApi(
    endpoint,
    options,
  );

  return response.blob();
}