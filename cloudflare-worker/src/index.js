const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const TOTAL_CAP_BYTES = 10 * 1024 * 1024 * 1024;
const ALLOWED_ORIGINS = new Set([
  "https://taithai.app",
  "https://www.taithai.app",
  "https://taith.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
]);

function cors(request) {
  const origin = request.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://taithai.app",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(request, value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors(request) }
  });
}

function safeMeta(value, max = 180) {
  return String(value || "").replace(/[\u0000-\u001f]/g, "").slice(0, max);
}

async function readPage(env, cursor) {
  const page = await env.FILES.list({ limit: 500, cursor, include: ["customMetadata"] });
  const now = Date.now();
  const files = [];
  const expired = [];
  for (const object of page.objects) {
    const meta = object.customMetadata || {};
    const uploadedAt = Number(meta.uploadedAt || object.uploaded.getTime());
    if (now - uploadedAt >= MAX_AGE_MS) {
      expired.push(object.key);
    } else {
      files.push({ id: object.key, name: meta.name || object.key,
        type: meta.type || "application/octet-stream", size: Number(meta.originalSize || object.size),
        protected: meta.protected === "true", salt: meta.salt || "", iv: meta.iv || "", uploadedAt });
    }
  }
  if (expired.length) await env.FILES.delete(expired);
  return { files, cursor: page.truncated ? page.cursor : null, truncated: page.truncated };
}

async function listFiles(request, env) {
  const cursor = new URL(request.url).searchParams.get("cursor") || undefined;
  const page = await readPage(env, cursor);
  return json(request, page);
}

async function tokenHash(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function beginUpload(request, env) {
  const body = await request.json();
  if (!Number.isSafeInteger(body.size) || body.size < 0 || !safeMeta(body.name)) return json(request, { error: "INVALID_FILE" }, 400);
  const requestedSize = Math.max(0, Number(body.size) || 0) + (body.protected ? 16 : 0);
  let usedBytes = 0;
  let cursor;
  do {
    const page = await env.FILES.list({ limit: 1000, cursor });
    usedBytes += page.objects.reduce((total, object) => total + object.size, 0);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  if (requestedSize > TOTAL_CAP_BYTES || usedBytes + requestedSize > TOTAL_CAP_BYTES) {
    return json(request, {
      error: "STORAGE_LIMIT_EXCEEDED",
      limit: TOTAL_CAP_BYTES,
      used: usedBytes,
      requested: requestedSize
    }, 507);
  }
  const id = crypto.randomUUID();
  const key = `${Date.now()}_${id}`;
  const deleteToken = crypto.randomUUID() + crypto.randomUUID();
  const metadata = {
    ownerProof: await tokenHash(deleteToken),
    name: safeMeta(body.name),
    type: safeMeta(body.type, 160) || "application/octet-stream",
    originalSize: String(Math.max(0, Number(body.size) || 0)),
    protected: body.protected ? "true" : "false",
    salt: safeMeta(body.salt, 32),
    iv: safeMeta(body.iv, 24),
    deleteVerifier: safeMeta(body.deleteVerifier, 64),
    uploadedAt: String(Date.now())
  };
  const upload = await env.FILES.createMultipartUpload(key, { customMetadata: metadata });
  return json(request, { key, uploadId: upload.uploadId, deleteToken });
}

async function uploadPart(request, env, key, uploadId, partNumber) {
  const upload = env.FILES.resumeMultipartUpload(key, uploadId);
  const part = await upload.uploadPart(partNumber, request.body);
  return json(request, { partNumber: part.partNumber, etag: part.etag });
}

async function completeUpload(request, env, key) {
  const body = await request.json();
  const upload = env.FILES.resumeMultipartUpload(key, safeMeta(body.uploadId, 2048));
  const object = await upload.complete(body.parts);
  return json(request, { key: object.key, size: object.size });
}

async function getFile(request, env, key) {
  const object = await env.FILES.get(key);
  if (!object) return json(request, { error: "FILE_NOT_FOUND" }, 404);
  const uploadedAt = Number(object.customMetadata?.uploadedAt || object.uploaded.getTime());
  if (Date.now() - uploadedAt >= MAX_AGE_MS) {
    await env.FILES.delete(key);
    return json(request, { error: "FILE_EXPIRED" }, 410);
  }
  const headers = new Headers(cors(request));
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", object.customMetadata?.protected === "true"
    ? "application/octet-stream"
    : object.customMetadata?.type || "application/octet-stream");
  headers.set("X-Content-Type-Options", "nosniff");
  const type = headers.get("Content-Type").split(";")[0].toLowerCase();
  const activeDocument = ["text/html", "image/svg+xml", "text/xml", "application/xml", "application/xhtml+xml"].includes(type);
  if (activeDocument) headers.set("Content-Security-Policy", "sandbox; default-src 'none'");
  if (activeDocument || new URL(request.url).searchParams.has("download")) {
    const name = safeMeta(object.customMetadata?.name || "file").replace(/[\uD800-\uDFFF]/gu, "_");
    headers.set("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(name).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16)));
  }
  headers.set("Cache-Control", "private, max-age=0, no-store");
  headers.set("ETag", object.httpEtag);
  return new Response(object.body, { headers });
}

function decodeBase64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function makeDeleteVerifier(password, salt) {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: decodeBase64(salt), iterations: 100000, hash: "SHA-256" },
    base,
    256
  );
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

function sameValue(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function deleteFile(request, env, key) {
  const object = await env.FILES.head(key);
  if (!object) return json(request, { error: "FILE_NOT_FOUND" }, 404);
  const body = await request.json().catch(() => ({}));
  const meta = object.customMetadata || {};
  const ownsUpload = typeof body.deleteToken === "string" && body.deleteToken.length === 72 &&
    typeof meta.ownerProof === "string" && sameValue(await tokenHash(body.deleteToken), meta.ownerProof);
  if (!ownsUpload) {
    if (meta.protected !== "true" || !meta.deleteVerifier) return json(request, { error: "OWNER_REQUIRED" }, 403);
    if (typeof body.password !== "string" || !body.password || body.password.length > 128) return json(request, { error: "INVALID_PASSWORD" }, 401);
    const actual = await makeDeleteVerifier(body.password, meta.salt);
    if (!sameValue(actual, meta.deleteVerifier)) return json(request, { error: "INVALID_PASSWORD" }, 401);
  }
  await env.FILES.delete(key);
  return json(request, { deleted: true });
}

export default {
  async scheduled(_event, env) {
    let cursor;
    do {
      const page = await readPage(env, cursor);
      cursor = page.cursor;
    } while (cursor);
  },
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request) });
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);
    try {
      if (request.method === "GET" && url.pathname === "/health") {
        await env.FILES.list({limit:1});
        return json(request,{ready:true});
      }
      if (request.method === "GET" && url.pathname === "/files") return listFiles(request, env);
      if (request.method === "POST" && url.pathname === "/files/init") return beginUpload(request, env);
      if (request.method === "PUT" && parts[0] === "files" && parts[2] === "parts") {
        return uploadPart(request, env, parts[1], url.searchParams.get("uploadId") || "", Number(parts[3]));
      }
      if (request.method === "POST" && parts[0] === "files" && parts[2] === "complete") {
        return completeUpload(request, env, parts[1]);
      }
      if (request.method === "GET" && parts[0] === "files" && parts.length === 2) return getFile(request, env, parts[1]);
      if (request.method === "DELETE" && parts[0] === "files" && parts.length === 2) return deleteFile(request, env, parts[1]);
      return json(request, { error: "NOT_FOUND" }, 404);
    } catch (error) {
      console.error(error);
      return json(request, { error: "REQUEST_FAILED" }, 500);
    }
  }
};
