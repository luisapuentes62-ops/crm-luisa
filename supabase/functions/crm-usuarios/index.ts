// Usuarios del CRM: solo un administrador (tabla crm_admins) puede ver, crear, quitar
// o cambiar la contraseña de las personas que entran al CRM.
// No envía correos: crea una contraseña temporal que el administrador le pasa a la persona.
// Al entrar por primera vez, el CRM le pide crear su propia contraseña.
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ORIGENES = [/^https:\/\/crm-personalized\.netlify\.app$/, /^https:\/\/luisapuentes62-ops\.github\.io$/, /^http:\/\/localhost(:\d+)?$/];

function cors(req: Request) {
  const o = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENES.some((r) => r.test(o)) ? o : "https://crm-personalized.netlify.app",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function claveTemporal() {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(b, (x) => abc[x % abc.length]).join("");
}
const correoOk = (e: unknown): e is string => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json" };
  const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  if (req.method !== "POST") return res({ error: "Método no permitido" }, 405);

  // ¿Quién llama? Debe tener sesión y estar en crm_admins
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who, error: e0 } = await admin.auth.getUser(jwt);
  if (e0 || !who?.user?.email) return res({ error: "Inicia sesión de nuevo" }, 401);
  const yo = who.user.email.toLowerCase();
  const { data: esAdmin } = await admin.from("crm_admins").select("email").ilike("email", yo).maybeSingle();
  if (!esAdmin) return res({ error: "Solo un administrador puede gestionar usuarios" }, 403);

  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* vacío */ }
  const accion = String(b.accion ?? "");

  const admins = async () => {
    const { data } = await admin.from("crm_admins").select("email");
    return new Set((data ?? []).map((r) => String(r.email).toLowerCase()));
  };
  const lectores = async () => {
    const { data } = await admin.from("crm_lectores").select("email");
    return new Set((data ?? []).map((r) => String(r.email).toLowerCase()));
  };
  const buscar = async (id: unknown) => {
    if (typeof id !== "string") return null;
    const { data } = await admin.auth.admin.getUserById(id);
    return data?.user ?? null;
  };

  try {
    if (accion === "listar") {
      const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      if (error) throw error;
      const ad = await admins();
      const lec = await lectores();
      const usuarios = data.users.map((u) => ({
        id: u.id, email: u.email, nombre: u.user_metadata?.nombre ?? "",
        creado: u.created_at, ultimo: u.last_sign_in_at ?? null,
        admin: ad.has(String(u.email).toLowerCase()), lector: lec.has(String(u.email).toLowerCase()), pendiente: !!u.user_metadata?.cambiar_clave,
        yo: String(u.email).toLowerCase() === yo,
      })).sort((a, b) => String(a.email).localeCompare(String(b.email)));
      return res({ usuarios });
    }

    if (accion === "crear") {
      const email = String(b.email ?? "").trim().toLowerCase();
      if (!correoOk(email)) return res({ error: "Ese correo no es válido" }, 400);
      const nombre = String(b.nombre ?? "").trim().slice(0, 80);
      const clave = claveTemporal();
      const { data, error } = await admin.auth.admin.createUser({
        email, password: clave, email_confirm: true, user_metadata: { nombre, cambiar_clave: true },
      });
      if (error) return res({ error: /already|registered|exists/i.test(error.message) ? "Ese correo ya tiene acceso" : error.message }, 400);
      if (b.admin === true) await admin.from("crm_admins").upsert({ email });
      if (b.lector === true) await admin.from("crm_lectores").upsert({ email });
      return res({ id: data.user.id, email, clave });
    }

    if (accion === "clave") {
      const u = await buscar(b.id);
      if (!u) return res({ error: "No encontré ese usuario" }, 404);
      const clave = claveTemporal();
      const { error } = await admin.auth.admin.updateUserById(u.id, {
        password: clave, user_metadata: { ...u.user_metadata, cambiar_clave: true },
      });
      if (error) throw error;
      return res({ email: u.email, clave });
    }

    if (accion === "admin") {
      const u = await buscar(b.id);
      if (!u?.email) return res({ error: "No encontré ese usuario" }, 404);
      const email = u.email.toLowerCase();
      if (b.valor === true) await admin.from("crm_admins").upsert({ email });
      else {
        if (email === yo) return res({ error: "No puedes quitarte a ti misma como administradora" }, 400);
        await admin.from("crm_admins").delete().ilike("email", email);
      }
      return res({ ok: true });
    }

    if (accion === "lector") {
      const u = await buscar(b.id);
      if (!u?.email) return res({ error: "No encontré ese usuario" }, 404);
      const email = u.email.toLowerCase();
      const { error } = b.valor === true
        ? await admin.from("crm_lectores").upsert({ email })
        : await admin.from("crm_lectores").delete().ilike("email", email);
      if (error) return res({ error: "Falta activar esta opción en la base de datos (sql/lectores.sql)" }, 400);
      return res({ ok: true });
    }

    if (accion === "quitar") {
      const u = await buscar(b.id);
      if (!u?.email) return res({ error: "No encontré ese usuario" }, 404);
      if (u.email.toLowerCase() === yo) return res({ error: "No puedes quitarte el acceso a ti misma" }, 400);
      await admin.from("crm_admins").delete().ilike("email", u.email.toLowerCase());
      await admin.from("crm_lectores").delete().ilike("email", u.email.toLowerCase());
      const { error } = await admin.auth.admin.deleteUser(u.id);
      if (error) throw error;
      return res({ ok: true });
    }

    return res({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return res({ error: (e as Error).message ?? "Error" }, 500);
  }
});
