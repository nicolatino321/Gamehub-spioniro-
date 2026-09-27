const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PUBLIC_SUPABASE_URL = (Deno.env.get("SUPABASE_PUBLIC_URL") || Deno.env.get("API_EXTERNAL_URL") || "")
  .replace(/\/auth\/v1\/?$/i, "")
  .replace(/\/$/, "");
const BUCKET = "secret-rewards";
const ALLOWED_ORIGINS = new Set([
  "https://spioniro.de",
  "https://www.spioniro.de",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
]);

function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://spioniro.de",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors(req),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function rpc(name: string, body: Record<string, unknown>) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      "apikey": SERVICE_KEY,
      "Authorization": `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.message || "Zugriff verweigert");
  return data;
}

function decodeBase64(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function publicApiOrigin(req: Request) {
  if (PUBLIC_SUPABASE_URL) return PUBLIC_SUPABASE_URL;
  const forwardedHost = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim();
  const forwardedProto = (req.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
  if (forwardedHost && !/^(kong|supabase-kong|edge-runtime)(:\d+)?$/i.test(forwardedHost)) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return "https://api.spioniro.de";
}

function publicSignedUrl(req: Request, value: unknown) {
  const raw = String(value || "");
  const publicOrigin = publicApiOrigin(req);
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) {
    const parsed = new URL(raw);
    if (/^(kong|supabase-kong|edge-runtime|localhost|127\.0\.0\.1)$/i.test(parsed.hostname)) {
      return `${publicOrigin}${parsed.pathname}${parsed.search}`;
    }
    return raw;
  }
  const path = raw.startsWith("/") ? raw : `/${raw}`;
  return path.startsWith("/storage/v1/")
    ? `${publicOrigin}${path}`
    : `${publicOrigin}/storage/v1${path}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Nur POST ist erlaubt" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY) return json(req, { error: "Server-Konfiguration fehlt" }, 500);

  try {
    const body = await req.json();
    if (body?.action === "upload") {
      const adminToken = String(body.admin_token || "");
      if (adminToken.length < 20) return json(req, { error: "Admin-Sitzung ungültig" }, 401);
      await rpc("admin_console_dashboard", { p_token: adminToken });

      const mime = String(body.mime_type || "").toLowerCase();
      const extensions: Record<string, string> = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/webp": "webp",
      };
      const ext = extensions[mime];
      if (!ext) return json(req, { error: "Nur PNG, JPG oder WebP sind erlaubt" }, 400);
      const encoded = String(body.data_base64 || "");
      if (!encoded || encoded.length > 7_100_000) return json(req, { error: "Das Bild fehlt oder ist größer als 5 MB" }, 400);
      const bytes = decodeBase64(encoded);
      if (bytes.byteLength > 5 * 1024 * 1024) return json(req, { error: "Das Bild darf höchstens 5 MB groß sein" }, 400);

      const assetPath = `secret/${crypto.randomUUID()}.${ext}`;
      const upload = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${assetPath}`, {
        method: "POST",
        headers: {
          "apikey": SERVICE_KEY,
          "Authorization": `Bearer ${SERVICE_KEY}`,
          "Content-Type": mime,
          "x-upsert": "false",
          "Cache-Control": "private, max-age=31536000",
        },
        body: bytes,
      });
      if (!upload.ok) throw new Error("Das Bild konnte nicht privat gespeichert werden");
      return json(req, { asset_path: assetPath });
    }

    if (body?.action === "sign") {
      let access;
      try {
        access = await rpc("account_secret_asset_access", {
          p_username: String(body.username || ""),
          p_code: String(body.code || ""),
          p_entitlement_key: String(body.entitlement_key || ""),
        });
      } catch (_) {
        return json(req, { error: "Zugriff auf diesen Hintergrund verweigert" }, 401);
      }
      const bucket = String(access?.bucket || "");
      const path = String(access?.path || "");
      if (bucket !== BUCKET || !/^secret\/[0-9a-f-]{36}\.(png|jpg|webp)$/i.test(path)) {
        return json(req, { error: "Privater Hintergrund nicht verfügbar" }, 404);
      }
      const encodedPath = path.split("/").map(encodeURIComponent).join("/");
      const signed = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/${bucket}/${encodedPath}`, {
        method: "POST",
        headers: {
          "apikey": SERVICE_KEY,
          "Authorization": `Bearer ${SERVICE_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ expiresIn: 90 }),
      });
      const data = await signed.json().catch(() => ({}));
      const signedPath = data?.signedURL || data?.signedUrl || data?.signed_url;
      if (!signed.ok || !signedPath) throw new Error("Privater Hintergrund nicht verfügbar");
      const signedUrl = publicSignedUrl(req, signedPath);
      return json(req, { signed_url: signedUrl, expires_in: 90 });
    }

    return json(req, { error: "Aktion unbekannt" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Anfrage fehlgeschlagen";
    const status = /ungültig|verweigert|gesperrt/i.test(message) ? 401 : 400;
    return json(req, { error: message }, status);
  }
});
