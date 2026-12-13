export class RequestInputError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

async function readBytes(
  request: Request,
  maximum: number
) {
  const declared = request.headers.get("content-length");
  if (declared !== null && !/^[0-9]+$/.test(declared)) {
    throw new RequestInputError(400, "Invalid request length.");
  }
  const length = Number(declared ?? 0);

  if (
    !Number.isFinite(length) ||
    length < 0 ||
    length > maximum
  ) {
    throw new RequestInputError(
      413,
      "Request is too large."
    );
  }

  const reader = request.body?.getReader();

  if (!reader) {
    throw new RequestInputError(
      400,
      "Missing request body."
    );
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const result = await reader.read();

      if (result.done) break;

      total += result.value.byteLength;

      if (total > maximum) {
        await reader.cancel().catch(() => {});

        throw new RequestInputError(
          413,
          "Request is too large."
        );
      }

      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }

  if (declared !== null && length !== total) {
    throw new RequestInputError(400, "Incomplete request body.");
  }
  const bytes = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

export async function readSecureJson(
  request: Request,
  maximum = 8000
): Promise<Record<string, unknown>> {

  if (
    !/^application\/json(?:;|$)/i.test(
      request.headers.get("content-type") ?? ""
    )
  ) {
    throw new RequestInputError(
      415,
      "Use a JSON request."
    );
  }

  const bytes = await readBytes(request, maximum);

  try {
    const parsed: unknown = JSON.parse(
      new TextDecoder("utf-8", {fatal:true}).decode(bytes)
    );

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      throw new Error("Invalid JSON");
    }

    return parsed as Record<string, unknown>;

  } catch {
    throw new RequestInputError(
      400,
      "Invalid request."
    );
  }
}

export async function readSecureForm(
  request: Request,
  maximum: number
): Promise<FormData> {

  const contentType =
    request.headers.get("content-type") ?? "";

  if (
    !/^multipart\/form-data\s*;/i.test(contentType)
  ) {
    throw new RequestInputError(
      415,
      "Invalid multipart request."
    );
  }

  const bytes = await readBytes(request, maximum);

  try {
    return await new Response(bytes, {
      headers: {
        "Content-Type": contentType,
      },
    }).formData();

  } catch {
    throw new RequestInputError(
      400,
      "Invalid upload request."
    );
  }
}

export function sessionRestricted(
  data: FirebaseFirestore.DocumentData | undefined,
  authTime: number
): boolean {

  if (!Number.isSafeInteger(authTime) || authTime <= 0 || authTime > Date.now()/1000 + 60) return true;
  if (!data) return false;

  return (
    data.disabled !== false ||
    !Number.isSafeInteger(data.minAuthTime) ||
    data.minAuthTime < 0 ||
    authTime <= data.minAuthTime
  );
}

// A write may have committed even if the caller timed out. Do not resubmit it here.
export function transientStoreFailure(error:unknown) {
  if (!error || typeof error!=="object" || !("code" in error)) return false;
  return [4,10,14,"deadline-exceeded","aborted","unavailable"].includes(error.code as number|string);
}
