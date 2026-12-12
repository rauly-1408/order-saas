import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import {
  CSV_SEPARATORS, CUSTOMER_COLUMNS, MAX_CSV_BYTES, phoneKey, readCustomerCsv,
  type ColumnMapping, type CsvSeparator, type CustomerColumn,
} from "@/app/lib/customerCsv";
import { prisma } from "@/app/lib/prisma";
import { normalizePhone } from "@/app/lib/retention";
import { retentionTenant } from "@/app/lib/retentionApi";

export const runtime = "nodejs";

const fields = Object.keys(CUSTOMER_COLUMNS) as CustomerColumn[];
const consentYes = /^(true|yes|sí|si|1)$/i;
const consentNo = /^(false|no|0)$/i;

class CsvError extends Error {}

function getMapping(raw: FormDataEntryValue | null, columnCount: number): ColumnMapping {
  const unknownMapping: unknown = JSON.parse(typeof raw === "string" ? raw : "{}");
  if (!unknownMapping || typeof unknownMapping !== "object" || Array.isArray(unknownMapping)) {
    throw new CsvError("El mapeo de columnas no es válido");
  }
  const mapping = Object.fromEntries(fields.flatMap((field) => {
    const index = (unknownMapping as Record<string, unknown>)[field];
    if (index === undefined) return [];
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= columnCount) {
      throw new CsvError("Selecciona columnas válidas del CSV");
    }
    return [[field, index]];
  })) as ColumnMapping;
  if (mapping.phone === undefined) throw new CsvError("Asigna la columna de teléfono");
  const columns = Object.values(mapping);
  if (columns.length !== new Set(columns).size) throw new CsvError("Cada columna puede asignarse a un solo campo");
  return mapping;
}

type RowIssue = { line: number; reason: string };

export async function POST(req: NextRequest) {
  const ctx = await retentionTenant(req);
  if ("error" in ctx) return ctx.error;

  if (Number(req.headers.get("content-length")) > MAX_CSV_BYTES + 16 * 1024) {
    return NextResponse.json({ error: "El archivo supera 1 MB" }, { status: 413 });
  }

  let rows: ReturnType<typeof readCustomerCsv>["rows"];
  let mapping: ColumnMapping;
  let commit: boolean;
  let countryCode: string;
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > MAX_CSV_BYTES) {
      throw new CsvError("Selecciona un CSV de hasta 1 MB");
    }
    const mode = form.get("mode");
    if (mode !== "preview" && mode !== "commit") throw new CsvError("Selecciona una acción válida");
    commit = mode === "commit";
    countryCode = String(form.get("countryCode") ?? "").trim().replace(/^\+/, "");
    if (countryCode && !/^[1-9]\d{0,2}$/.test(countryCode)) throw new CsvError("El prefijo de país debe tener entre 1 y 3 dígitos");
    const separator = form.get("separator") as CsvSeparator;
    if (!CSV_SEPARATORS.includes(separator)) throw new CsvError("Selecciona un separador válido");
    let csv: string;
    try {
      csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      throw new CsvError("Guarda el archivo como CSV UTF-8 y vuelve a subirlo");
    }
    const parsed = readCustomerCsv(csv, separator);
    rows = parsed.rows;
    mapping = getMapping(form.get("mapping"), parsed.headers.length);
    if (csv.includes("\0")) throw new CsvError("El CSV contiene caracteres nulos");
  } catch (error) {
    return NextResponse.json({
      error: error instanceof CsvError ? error.message : error instanceof Error && /CSV|comillas/.test(error.message) ? error.message : "El archivo o el formulario no se pudo leer",
    }, { status: 400 });
  }

  const tenantId = ctx.tenant.id;
  const invalid: RowIssue[] = [];
  const warnings: RowIssue[] = [];
  const candidates = rows.flatMap(({ line, cells }) => {
    if (Object.values(mapping).some((index) => index >= cells.length)) {
      invalid.push({ line, reason: "Faltan columnas en esta fila" });
      return [];
    }
    const read = (field: CustomerColumn) => cells[mapping[field] ?? -1] || "";
    const rawPhone = read("phone");
    const phone = normalizePhone(rawPhone).replace(/^00/, "+");
    const validPhone = phone.startsWith("+") ? /^\+[1-9]\d{6,14}$/.test(phone) : /^\d{7,15}$/.test(phone);
    if (!/^\+?[\d\s().-]+$/.test(rawPhone) || !validPhone || /^0+$/.test(phone)) {
      invalid.push({ line, reason: "Teléfono ausente o inválido" });
      return [];
    }
    const rawEmail = read("email");
    const email = rawEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawEmail) ? rawEmail : null;
    if (rawEmail && !email) warnings.push({ line, reason: "Correo inválido. Se omitirá el correo." });
    const consent = read("consent");
    if (consent && !consentYes.test(consent) && !consentNo.test(consent)) {
      warnings.push({ line, reason: "Consentimiento no reconocido. Se importará sin permiso comercial." });
    }
    const notes = ([["Dirección", "address"], ["Complemento", "details"], ["Código postal", "postalCode"], ["Ciudad", "city"]] as const)
      .flatMap(([label, field]) => read(field) ? [`${label}: ${read(field)}`] : []).join("\n") || null;
    const source = read("source");
    return [{ line, data: {
      tenantId,
      phone,
      name: [read("name"), read("surname")].filter(Boolean).join(" ") || null,
      email,
      notes,
      tags: source ? [source] : [],
      marketingConsent: consentYes.test(consent),
    } satisfies Prisma.CustomerCreateManyInput }];
  });

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.customer.findMany({ where: { tenantId }, select: { phone: true, email: true } });
        const phones = new Set(existing.map((customer) => phoneKey(customer.phone, countryCode)));
        const emails = new Set(existing.flatMap((customer) => customer.email ? [customer.email.trim().toLowerCase()] : []));
        const duplicates: RowIssue[] = [];
        const eligible = candidates.flatMap(({ line, data }) => {
          const key = phoneKey(data.phone, countryCode);
          const email = data.email?.toLowerCase();
          if (phones.has(key) || (email && emails.has(email))) {
            duplicates.push({ line, reason: "Teléfono o correo duplicado" });
            return [];
          }
          phones.add(key);
          if (email) emails.add(email);
          return [data];
        });
        const inserted = commit && eligible.length
          ? (await tx.customer.createMany({ data: eligible, skipDuplicates: true })).count
          : 0;
        return { total: rows.length, eligible: eligible.length, inserted, duplicates: duplicates.length + (commit ? eligible.length - inserted : 0), invalid: invalid.length, issues: [...invalid, ...duplicates, ...warnings].sort((a,b) => a.line - b.line) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
      return NextResponse.json(result);
    } catch (error) {
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
      if (conflict && attempt < 2) continue;
      return NextResponse.json({
        error: conflict ? "Hubo otra importación al mismo tiempo. Revisa la vista previa y vuelve a intentarlo." : "No se pudo procesar la importación. Vuelve a revisar la vista previa.",
      }, { status: conflict ? 409 : 500 });
    }
  }
  return NextResponse.json({ error: "No se pudo completar la importación" }, { status: 409 });
}
