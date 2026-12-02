import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const origin = new URL(process.env.CASH_TEST_ORIGIN ?? "http://127.0.0.1:3025");
const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid.invalid/invalid");
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
assert(loopback.has(origin.hostname) && loopback.has(database.hostname), "La prueba requiere aplicación y PostgreSQL locales");
const db = new PrismaClient();
const password = "caja-integracion-local";
const salt = randomBytes(16).toString("hex");
const passwordHash = salt + ":" + scryptSync(password, salt, 64).toString("hex");
const slug = "caja-e2e-" + Date.now();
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
  const tenant = await db.tenant.create({ data: { slug, name: slug, settings: {} } });
  const otherTenant = await db.tenant.create({ data: { slug: slug + "-otro", name: "Restaurante ajeno" } });
  const [store, north, isolated] = await Promise.all([
    db.store.create({ data: { tenantId: tenant.id, name: "Centro" } }),
    db.store.create({ data: { tenantId: tenant.id, name: "Norte" } }),
    db.store.create({ data: { tenantId: otherTenant.id, name: "Local ajeno" } }),
  ]);
  const category = await db.category.create({ data: { tenantId: tenant.id, slug: "carta", name: "Carta" } });
  const product = await db.product.create({ data: { tenantId: tenant.id, categoryId: category.id, slug: "mollete", name: "Mollete", basePriceCents: 1000 } });
  const manager = await db.user.create({ data: { tenantId: tenant.id, role: "TENANT_ADMIN", name: "Gerente", email: slug + "@example.test", password: passwordHash, seesTakings: true } });
  const employee = await db.user.create({ data: {
    tenantId: tenant.id, storeId: store.id, role: "STORE_MANAGER", position: "CAJA", name: "Ana", password: passwordHash,
    employeePermissions: { cobrar: false, refunds: false, drawer: false, cierreDia: false },
  } });
  const login = (jar = cookies) => call("/api/auth/login", { tenant: slug, email: manager.email, password }, jar);
  check(await login());
  const cash = prefix + "/caja";
  const till = cash + "/sesion?store=" + store.id;
  check(await call(cash + "/sesion?store=" + isolated.id), 403);
  check(await call("/api/admin/" + otherTenant.slug + "/caja/historico"), 403);
  await db.tenant.update({ where: { id: tenant.id }, data: { settings: { printing: {
    agentToken: "integration-only", autoKitchen: false, autoReceipt: false, printers: [
      { id: "barra", host: "192.168.1.10", name: "Barra", storeId: store.id, roles: ["receipt"], drawer: true },
      { id: "norte", host: "192.168.1.11", name: "Norte", storeId: north.id, roles: ["receipt"], drawer: true },
    ],
  } } } });
  check(await call(till, { action: "createRegister", name: "No permitida", printerId: "norte" }), 403);
  const register = check(await call(till, { action: "createRegister", name: "Barra", printerId: "barra" })).id;
  const registerUrl = till + "&register=" + register;
  check(await call(cash + "/sesion?store=" + north.id + "&register=" + register), 403);

  const orderBody = { items: [{ productId: product.id, quantity: 1 }], paymentMethod: "CARD_TERMINAL",
    cashPartCents: 400, cashTenderedCents: 400, storeId: store.id, registerId: register, requestId: randomUUID() };
  check(await call(cash, orderBody), 409);
  check(await call(registerUrl, { action: "open", floatCents: 5000, denominations: { 2000: 2 } }), 400);
  const openings = await Promise.all([1, 2].map(() => call(registerUrl, { action: "open", floatCents: 5000, blindCount: true, denominations: { 5000: 1 } })));
  assert.deepEqual(openings.map((opening) => opening.status).sort(), [200, 409]);
  const opened = check(openings.find((opening) => opening.status === 200));
  assert.equal(opened.figures, null);
  check(await call(registerUrl, { action: "drawer" }));
  const drawer = await db.printJob.findFirstOrThrow({ where: { tenantId: tenant.id, kind: "RECEIPT" } });
  assert.equal(drawer.printerId, "barra");
  assert.deepEqual([...drawer.data.slice(-5)], [27, 112, 0, 25, 250]);
  const journey = opened.open.id;
  check(await call(registerUrl, { action: "partial" }), 403);

  const sold = await Promise.all([1, 2].map(() => call(cash, orderBody)));
  check(sold.find((sale) => sale.status === 200));
  assert(sold.every((sale) => sale.status === 200 || sale.status === 409));
  const sale = check(await call(cash, orderBody));
  assert.equal(await db.order.count({ where: { tenantId: tenant.id } }), 1);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: sale.orderId } })).cashSessionId, journey);
  assert.equal(sale.askReceipt, true);
  assert.equal(await db.printJob.count({ where: { orderId: sale.orderId, kind: "RECEIPT" } }), 0, "No se imprime antes de confirmar");
  const receipt = check(await call(prefix + "/print/" + sale.orderId, { kind: "RECEIPT" }));
  assert.equal(receipt.jobs.length, 1);
  assert.equal(await db.printJob.count({ where: { orderId: sale.orderId, kind: "RECEIPT" } }), 1, "Solo se encola al confirmar");

  check(await call(till, { action: "open", floatCents: 0 }));
  assert.equal(check(await call(till)).figures.cashSalesCents, 0);

  const withdrawal = { action: "move", sessionId: journey, kind: "WITHDRAWAL", amountCents: 200, reason: "Banco", requestId: randomUUID() };
  for (const result of await Promise.all([1, 2].map(() => call(registerUrl, withdrawal)))) check(result);
  assert.equal(await db.cashMovement.count({ where: { sessionId: journey } }), 1);
  const refund = { sessionId: journey, orderId: sale.orderId, cashCents: 100, otherCents: 200, reason: "Devolución parcial", requestId: randomUUID() };
  for (const result of await Promise.all([1, 2].map(() => call(cash + "/devoluciones", refund)))) check(result);
  assert.equal(await db.cashRefund.count({ where: { sessionId: journey } }), 1);
  check(await call(cash + "/devoluciones", { ...refund, cashCents: 301, requestId: randomUUID() }), 409);
  check(await call(cash + "/devoluciones", { ...refund, cashCents: 0, otherCents: 401, requestId: randomUUID() }), 409);
  assert.equal(await db.cashRefund.count({ where: { orderId: sale.orderId } }), 1);
  const competing = await Promise.all([1, 2].map(() => call(cash + "/devoluciones", { ...refund, cashCents: 300, otherCents: 400, requestId: randomUUID() })));
  assert.deepEqual(competing.map((attempt) => attempt.status).sort(), [200, 409]);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: sale.orderId } })).paymentStatus, "REFUNDED");
  check(await call(cash + "/devoluciones", { ...refund, cashCents: 1, otherCents: 0, requestId: randomUUID() }), 409);
  const totals = await db.cashRefund.aggregate({ where: { orderId: sale.orderId }, _sum: { cashCents: true, otherCents: true } });
  assert.deepEqual(totals._sum, { cashCents: 400, otherCents: 600 });
  assert.equal(await db.invoice.count({ where: { tenantId: tenant.id } }), 0);

  const mismatch = check(await call(registerUrl, { action: "shift", sessionId: journey, shiftNumber: 1, countedCents: 4750 }), 400);
  assert.equal(mismatch.needNote, true);
  assert.equal(mismatch.differenceCents, undefined);
  const shift = check(await call(registerUrl, { action: "shift", sessionId: journey, shiftNumber: 1, countedCents: 4750, notes: "Faltan 50 céntimos", denominations: { 2000: 2, 500: 1, 200: 1, 50: 1 } }));
  assert.equal(shift.closed.expectedCashCents, 4800);
  assert.equal(shift.closed.differenceCents, -50);
  assert.equal(shift.closed.figures.byPayment.CARD_TERMINAL, 600);
  check(await call(registerUrl, { action: "shift", sessionId: journey, shiftNumber: 1, countedCents: 4750 }), 400);
  const closeBody = { action: "close", sessionId: journey, shiftNumber: 2, countedCents: 4825, notes: "Sobran 75 céntimos" };
  const concurrentCloses = await Promise.all([call(registerUrl, closeBody, new Map(cookies)), call(registerUrl, closeBody, new Map(cookies))]);
  assert.deepEqual(concurrentCloses.map((result) => result.status).sort(), [200, 400]);
  const closed = check(concurrentCloses.find((result) => result.status === 200));
  assert.equal(await db.cashShift.count({ where: { sessionId: journey, number: 2 } }), 1);
  assert.equal(await db.employeeOperation.count({ where: { tenantId: tenant.id, targetId: journey, action: "CASH_CLOSE_DAY" } }), 1);
  assert.equal(closed.closed.differenceCents, 75);
  assert.equal(closed.closed.dayDifferenceCents, 25);
  const history = cash + "/historico?store=" + store.id + "&register=" + register + "&employee=" + manager.id;
  assert.equal(check(await call(history)).rows[0].id, journey);
  const activity = check(await call(history + "&session=" + journey));
  assert.equal(activity.movements.length, 1);
  assert.equal(activity.refunds.length, 2);
  assert.equal(activity.collections.length, 1);
  assert.deepEqual(activity.openingDenominations, { 5000: 1 });
  assert.match(check(await call(history + "&format=csv")), /Descuadre/);
  check(await call(registerUrl, { action: "reopen", sessionId: journey, floatCents: 0 }));
  const reopened = await db.cashSession.findFirstOrThrow({ where: { registerId: register, closedAt: null } });
  assert.equal(reopened.reopenedFromId, journey);
  const [moveAtClose, closeWithMove] = await Promise.all([
    call(registerUrl, { action: "move", sessionId: reopened.id, kind: "IN", amountCents: 100, reason: "Cambio", requestId: randomUUID() }),
    call(registerUrl, { action: "close", sessionId: reopened.id, shiftNumber: 1, countedCents: 0, notes: "Prueba concurrente" }),
  ]);
  const last = check(closeWithMove);
  assert.equal(last.closed.expectedCashCents, moveAtClose.status === 200 ? 100 : 0);

  check(await call(prefix + "/users", { id: employee.id, cashPin: "0042" }, cookies, "PATCH"));
  const terminal = cash + "/terminal";
  const device = new Map();
  check(await login(device));
  check(await call(terminal, { action: "setup", storeId: store.id }, device));
  check(await call(terminal, { action: "unlock", employeeId: employee.id, pin: "0042" }, device));
  check(await call(cash, { ...orderBody, requestId: randomUUID() }, device), 403);
  check(await call(cash + "/devoluciones", refund, device), 403);
  check(await call(till, { action: "drawer" }, device), 403);
  check(await call(till, { action: "close", countedCents: 0 }, device), 403);
  check(await call(history, undefined, device), 403);
  check(await call(cash + "/sesion?store=" + north.id, undefined, device), 403);
  const firstSession = new Map(device);
  const operator = await db.user.create({ data: {
    tenantId: tenant.id, storeId: store.id, role: "STORE_MANAGER", position: "CAJA", name: "Luis", password: passwordHash,
  } });
  check(await call(prefix + "/users", { id: operator.id, cashPin: "0051" }, cookies, "PATCH"));
  check(await call(terminal, { action: "unlock", employeeId: operator.id, pin: "0051" }, device));
  const principal = check(await call(till, undefined, device)).open;
  const handoverMove = { action: "move", sessionId: principal.id, kind: "IN", amountCents: 100, reason: "Cambio de operador", requestId: randomUUID() };
  check(await call(till, handoverMove, firstSession), 401);
  check(await call(till, handoverMove, device));
  const handover = await db.cashMovement.findUniqueOrThrow({ where: { sessionId_requestId: { sessionId: principal.id, requestId: handoverMove.requestId } } });
  assert.equal(handover.userId, operator.id);
  assert.equal(await db.employeeOperation.count({ where: { tenantId: tenant.id, storeId: store.id, employeeId: operator.id, targetId: handover.id, action: "CASH_MOVE_IN" } }), 1);

  const currentSettings = (await db.tenant.findUniqueOrThrow({ where: { id: tenant.id } })).settings;
  await db.tenant.update({ where: { id: tenant.id }, data: { settings: {
    ...currentSettings,
    business: { taxId: "00000000T", legalName: "Caja E2E - uso exclusivamente local" },
    verifactu: { enabled: true, mode: "NO_VERIFACTU", environment: "PRUEBAS" },
  } } });
  const fiscalSale = check(await call(cash, { ...orderBody, registerId: null, requestId: randomUUID() }));
  const invoice = await db.invoice.findFirstOrThrow({ where: { orderId: fiscalSale.orderId, invoiceType: "F2" } });
  const main = check(await call(till)).open;
  const fiscalFirst = { sessionId: main.id, orderId: fiscalSale.orderId, cashCents: 123, otherCents: 210, reason: "Primera rectificación", requestId: randomUUID() };
  const fiscalRefund = check(await call(cash + "/devoluciones", fiscalFirst));
  assert.equal(check(await call(cash + "/devoluciones", fiscalFirst)).invoiceNumber, fiscalRefund.invoiceNumber);
  const fiscalSecond = { ...fiscalFirst, cashCents: 277, otherCents: 390, reason: "Importe restante", requestId: randomUUID() };
  check(await call(cash + "/devoluciones", fiscalSecond));
  const credits = await db.invoice.findMany({ where: { orderId: fiscalSale.orderId, invoiceType: "R5" }, orderBy: { chainIndex: "asc" } });
  assert.equal(credits.length, 2);
  assert.deepEqual(credits.map((credit) => credit.totalCents), [-333, -667]);
  assert(credits.every((credit) => credit.rectifiedInvoiceId === invoice.id && credit.environment === "PRUEBAS"));
  assert.equal(credits[0].prevHash, invoice.hash);
  assert.equal(credits[1].prevHash, credits[0].hash);
  assert.equal(credits[1].number, credits[0].number + 1);
  assert.equal(credits.reduce((total, credit) => total + credit.baseCents, 0), -invoice.baseCents);
  assert.equal(credits.reduce((total, credit) => total + credit.taxCents, 0), -invoice.taxCents);
  assert.deepEqual(await db.invoice.findUnique({ where: { id: invoice.id } }), invoice);

  const fullSale = check(await call(cash, { ...orderBody, registerId: null, requestId: randomUUID() }));
  const full = check(await call(prefix + "/facturas", { orderId: fullSale.orderId, nif: "12345678Z", name: "Cliente local", address: "Calle de pruebas 1" }));
  const firstOfFull = { sessionId: main.id, orderId: fullSale.orderId, cashCents: 100, otherCents: 0, reason: "Primera devolución de factura completa", requestId: randomUUID() };
  check(await call(cash + "/devoluciones", firstOfFull));
  check(await call("/api/orders/status/" + fullSale.orderId, { status: "CANCELLED" }, cookies, "PATCH"));
  const fullCredits = await db.invoice.findMany({ where: { orderId: fullSale.orderId, invoiceType: "R1" }, orderBy: { chainIndex: "asc" } });
  assert.deepEqual(fullCredits.map((credit) => credit.totalCents), [-100, -900]);
  assert(fullCredits.every((credit) => credit.rectifiedInvoiceId === full.id));
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: fullSale.orderId } })).paymentStatus, "REFUNDED");


  assert(await db.employeeOperation.count({ where: { tenantId: tenant.id, storeId: store.id, employeeId: manager.id } }) >= 9);
  const mesas = prefix + "/mesas";
  const courtesyTable = await db.diningTable.create({ data: { tenantId: tenant.id, storeId: store.id, name: "Mesa de cortesía" } });
  const welcome = check(await call(mesas, { action: "open", tableId: courtesyTable.id, guests: 2 }));
  const detail = mesas + "/" + welcome.orderId;
  check(await call(detail, { action: "round", requestId: randomUUID(), items: [{ productId: product.id, quantity: 2 }] }));
  const initial = await db.order.findUniqueOrThrow({ where: { id: welcome.orderId }, include: { items: true } });
  const when = new Date();
  await db.orderLine.updateMany({ where: { orderId: welcome.orderId }, data: { readyAt: when, servedAt: when } });
  const before = check(await call(detail));
  assert.equal(before.canInvite, true);
  assert.equal(before.order.totalCents, 2000);
  const request = { action: "inviteRound", round: 1, expectedCents: 2000, reason: "Detalle de la casa" };
  check(await call(detail, request, device), 403);
  check(await call(detail, { ...request, reason: " " }), 400);
  check(await call(detail, { ...request, expectedCents: 1000 }), 409);
  check(await call(detail, { action: "closeCourtesy" }), 409);
  const results = await Promise.all([call(detail, request), call(detail, request)]);
  assert.deepEqual(results.map(result => check(result).alreadyInvited).sort(), [false, true]);
  const after = check(await call(detail));
  assert.equal(after.order.totalCents, 0);
  assert.equal(after.rounds[0].lines[0].courtesy, true);
  const item = await db.orderLine.findUniqueOrThrow({ where: { id: initial.items[0].id } });
  assert.equal(item.totalCents, 0);
  assert.equal(item.discountCents, 2000);
  assert.deepEqual(item.servedAt, when);
  assert.deepEqual(item.readyAt, when);
  const audit = await db.employeeOperation.findMany({ where: { action: "TABLE_ROUND_COURTESY", targetId: welcome.orderId } });
  assert.equal(audit.length, 1);
  assert.equal(audit[0].employeeId, manager.id);
  assert.deepEqual(audit[0].details, { round: 1, orderNumber: initial.orderNumber, reason: request.reason, roundCents: 2000, balanceBeforeCents: 2000, balanceAfterCents: 0 });
  const courtesyActivity = check(await call(prefix + "/users?activity=recent"));
  assert(courtesyActivity.activity.some(row => row.action === "TABLE_ROUND_COURTESY" && row.details?.reason === request.reason));
  check(await call(detail, { action: "pay", method: "CARD_TERMINAL", requestId: randomUUID() }), 409);
  check(await call(detail, { action: "closeCourtesy" }));
  const completed = await db.order.findUniqueOrThrow({ where: { id: welcome.orderId } });
  assert.equal(completed.status, "DELIVERED");
  assert.notEqual(completed.paymentStatus, "PAID");
  assert.equal(completed.cashSessionId, null);
  assert.equal(await db.invoice.count({ where: { orderId: completed.id } }), 0);
  check(await call(detail, request), 409);
  console.log("Cortesías OK: permisos, motivo e importe, concurrencia, estado de servicio, trazabilidad y cierre a cero sin cobro.");
  console.log("Caja local OK: concurrencia, reintentos, mixto, devoluciones, retiros, arqueos, permisos PIN, aislamiento, cajón, histórico y rectificativas locales.", slug);
} finally {
  await db.$disconnect();
}
