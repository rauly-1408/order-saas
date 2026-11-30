import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const origin = new URL(process.env.ATTENDANCE_TEST_ORIGIN ?? "http://127.0.0.1:3030");
const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid.invalid/invalid");
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
assert(loopback.has(origin.hostname) && loopback.has(database.hostname), "La prueba requiere aplicación y PostgreSQL locales");
const db = new PrismaClient();
const password = "equipo-integracion-local";
const salt = randomBytes(16).toString("hex");
const passwordHash = salt + ":" + scryptSync(password, salt, 64).toString("hex");
const slug = "equipo-e2e-" + Date.now();
const prefix = "/api/admin/" + slug;
const cookies = new Map();

async function call(path, body, jar = cookies, method = body ? "POST" : "GET") {
  const response = await fetch(new URL(path, origin), {
    method,
    headers: { "Content-Type": "application/json", Origin: origin.origin, Cookie: [...jar].map(([key, value]) => key + "=" + value).join("; ") },
    ...(body && { body: JSON.stringify(body) }),
  });
  for (const cookie of response.headers.getSetCookie()) {
    const entry = cookie.split(";")[0];
    jar.set(entry.slice(0, entry.indexOf("=")), entry.slice(entry.indexOf("=") + 1));
  }
  const data = response.headers.get("content-type")?.includes("json") ? await response.json() : await response.text();
  return { status: response.status, data };
}
function check(result, expected = 200) {
  assert.equal(result.status, expected, JSON.stringify(result.data));
  return result.data;
}

try {
  const tenant = await db.tenant.create({ data: { slug, name: "Equipo integración" } });
  const foreign = await db.tenant.create({ data: { slug: slug + "-ajeno", name: "Otro restaurante" } });
  const store = await db.store.create({ data: { tenantId: tenant.id, name: "Centro" } });
  const otherStore = await db.store.create({ data: { tenantId: tenant.id, name: "Norte" } });
  const manager = await db.user.create({ data: { tenantId: tenant.id, role: "TENANT_ADMIN", name: "Gerente", email: slug + "@example.test", password: passwordHash } });
  const employee = await db.user.create({ data: {
    tenantId: tenant.id, storeId: store.id, role: "STORE_MANAGER", position: "COCINA", name: "=1+2", password: passwordHash,
    employeePermissions: { caja: false, facturas: false },
  } });
  const login = (jar = cookies) => call("/api/auth/login", { tenant: slug, email: manager.email, password }, jar);
  check(await login());
  check(await call(prefix + "/users", { id: employee.id, cashPin: "0042" }, cookies, "PATCH"));
  const device = new Map();
  const terminal = prefix + "/caja/terminal";
  check(await login(device));
  check(await call(terminal, { action: "setup", storeId: store.id }, device));
  check(await call(terminal, { action: "unlock", employeeId: employee.id, pin: "0042" }, device));
  check(await call(prefix + "/caja/sesion", undefined, device), 403);
  check(await call(prefix + "/facturas", undefined, device), 403);
  check(await call(prefix + "/users", undefined, device), 403);

  const endpoint = prefix + "/attendance";
  const history = endpoint + "/history";
  check(await call("/api/admin/" + foreign.slug + "/attendance/history", undefined, device), 403);
  const clock = (action, version, jar = device) => call(endpoint, { action, version }, jar);
  const parallel = await Promise.all([clock("CLOCK_IN", 0, new Map(device)), clock("CLOCK_IN", 0, new Map(device))]);
  assert.deepEqual(parallel.map(result => result.status).sort(), [200, 409]);
  assert.equal(await db.attendanceEvent.count({ where: { tenantId: tenant.id, userId: employee.id, action: "CLOCK_IN" } }), 1);
  check(await clock("START_BREAK", 1));
  check(await clock("CLOCK_OUT", 2));
  check(await clock("CLOCK_IN", 3));
  const report = check(await call(history));
  assert.equal(report.total, 2);
  assert.equal(report.summary.incomplete, 1);
  assert.equal(report.rows[1].events.length, 3);
  check(await call(history + "?store=" + otherStore.id, undefined, device), 403);
  assert.equal(check(await call(history + "?employee=ignored", undefined, device)).total, 2);

  const row = report.rows[0];
  const originalCount = await db.attendanceEvent.count({ where: { tenantId: tenant.id, userId: employee.id } });
  const end = new Date().toISOString();
  const correction = { shiftId: row.id, reason: "Salida olvidada", revision: null, previous: row.events, events: [...row.events, { action: "CLOCK_OUT", occurredAt: end }] };
  check(await call(history, correction, device), 403);
  check(await call(history, { ...correction, reason: " " }), 400);
  check(await call(history, correction));
  check(await call(history, correction), 409);
  assert.equal(await db.attendanceEvent.count({ where: { tenantId: tenant.id, userId: employee.id } }), originalCount);
  const current = check(await call(endpoint, undefined, device));
  assert.equal(current.status, "OFF_SHIFT");
  assert.equal(current.events.at(-1).occurredAt, end);
  const updated = check(await call(history));
  assert.equal(updated.summary.incomplete, 0);
  assert.equal(updated.rows[0].audit[0].actorId, manager.id);
  assert.deepEqual(updated.rows[0].audit[0].previous, row.events);
  assert.match(check(await call(history + "?format=csv")), /"'=1\+2"/);
  assert.match(check(await call(history + "?format=csv")), /Salida olvidada/);
  assert.equal(check(await call(history + "?format=print")).rows.length, 2);
  const base = Date.now() - 2 * 86_400_000;
  const omitted = { employeeId: employee.id, storeId: store.id, reason: "Jornada omitida", events: [
    { action: "CLOCK_IN", occurredAt: new Date(base).toISOString() },
    { action: "CLOCK_OUT", occurredAt: new Date(base + 3_600_000).toISOString() },
  ] };
  check(await call(history, omitted));
  check(await call(history, omitted), 400);
  check(await call(history, { ...omitted, storeId: "inexistente" }), 404);
  const recovered = check(await call(history)).rows.find(item => item.audit[0]?.reason === omitted.reason);
  assert.equal(recovered.work, 3_600_000);
  assert.deepEqual(recovered.audit[0].previous, []);
  const shifts = Array.from({ length: 21 }, (_, i) => {
    const start = base - (i + 2) * 60_000;
    return [ ["CLOCK_IN", start], ["CLOCK_OUT", start + 20_000] ].map(([action, at]) => ({
      tenantId: tenant.id, userId: employee.id, storeId: store.id, action, occurredAt: new Date(at), recordedBy: employee.id,
    }));
  }).flat();
  await db.attendanceEvent.createMany({ data: shifts });
  const second = check(await call(history + "?page=2"));
  assert.equal(second.total, 24);
  assert.equal(second.rows.length, 4);
  assert(second.rows.every(row => row.status === "Cerrada"));
  console.log("Control horario OK: PIN, permisos, aislamiento, concurrencia, pausa, turno partido, corrección auditada, CSV e impresión.", slug);
} finally {
  await db.$disconnect();
}
