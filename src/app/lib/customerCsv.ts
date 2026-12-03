export const MAX_CSV_BYTES = 1024 * 1024;
export const MAX_CSV_ROWS = 2000;

export const CUSTOMER_COLUMNS = {
  phone: ["Teléfono", "phone", "phone number", "mobile", "móvil", "telefono cliente", "customer phone"],
  name: ["Nombre", "name", "first name", "full name", "nombre completo", "customer name"],
  surname: ["Apellidos", "surname", "last name", "apellido"],
  email: ["Correo electrónico", "email", "e-mail", "mail", "correo"],
  address: ["Dirección", "address", "street", "domicilio"],
  details: ["Complemento de dirección", "details", "address 2", "address2", "complemento"],
  postalCode: ["Código postal", "postal code", "zip", "zip code", "cp"],
  city: ["Ciudad", "city", "municipio", "localidad"],
  source: ["Procedencia", "source", "origen", "canal"],
  consent: ["Consentimiento comercial explícito", "marketing communication", "marketing consent", "accepts marketing"],
} as const;

export type CustomerColumn = keyof typeof CUSTOMER_COLUMNS;
export type ColumnMapping = Partial<Record<CustomerColumn, number>>;
export const CSV_SEPARATORS = [",", ";", "\t"] as const;
export type CsvSeparator = (typeof CSV_SEPARATORS)[number];

function parse(text: string, separator: CsvSeparator, headerOnly = false) {
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let value = "";
  let state: "plain" | "quoted" | "closed" = "plain";
  let line = 1;
  let startLine = 1;

  function endCell() {
    cells.push(value.trim());
    value = "";
    state = "plain";
  }

  function endRecord() {
    endCell();
    if (cells.some(Boolean)) records.push({ line: startLine, cells });
    cells = [];
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (state === "quoted") {
      if (char === '"' && text[i + 1] === '"') {
        value += '"';
        i++;
      } else if (char === '"') {
        state = "closed";
      } else {
        value += char;
        if (char === "\n" || (char === "\r" && text[i + 1] !== "\n")) line++;
      }
      continue;
    }
    if (char === separator) {
      endCell();
    } else if (char === "\n" || char === "\r") {
      endRecord();
      if (headerOnly && records.length) return records;
      if (records.length > MAX_CSV_ROWS + 1) throw new Error("El CSV admite hasta 2.000 clientes por carga");
      if (char === "\r" && text[i + 1] === "\n") i++;
      startLine = ++line;
    } else if (state === "closed") {
      if (char !== " ") throw new Error(`Hay texto después de cerrar las comillas en la línea ${line}`);
    } else if (char === '"' && value === "") {
      state = "quoted";
    } else {
      value += char;
    }
  }
  if (state === "quoted") throw new Error(`Faltan comillas de cierre en la línea ${line}`);
  endRecord();
  if (records.length > MAX_CSV_ROWS + 1) throw new Error("El CSV admite hasta 2.000 clientes por carga");
  return records;
}

export function readCustomerCsv(raw: string, separator?: CsvSeparator) {
  const text = raw.replace(/^\uFEFF/, "");
  const selected = separator ?? CSV_SEPARATORS.map((candidate) => {
    try {
      return { candidate, columns: parse(text, candidate, true)[0]?.cells.length ?? 0 };
    } catch {
      return { candidate, columns: 0 };
    }
  }).sort((a, b) => b.columns - a.columns)[0].candidate;

  const [header, ...rows] = parse(text, selected);
  if (!header || !rows.length) throw new Error("El CSV debe tener una cabecera y al menos una fila de clientes");
  if (header.cells.length > 200) throw new Error("El CSV admite hasta 200 columnas");
  return { headers: header.cells, rows, separator: selected };
}

export function suggestCustomerColumns(headers: string[]): ColumnMapping {
  const key = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const mapping: ColumnMapping = {};
  const used = new Set<number>();
  for (const field of Object.keys(CUSTOMER_COLUMNS) as CustomerColumn[]) {
    const aliases = CUSTOMER_COLUMNS[field].map(key);
    const index = headers.findIndex((header, i) => !used.has(i) && aliases.includes(key(header)));
    if (index >= 0) {
      mapping[field] = index;
      used.add(index);
    }
  }
  return mapping;
}

// The stored value retains the source's national/international format.
// An optional country code is used only to compare both formats for duplicates.
export function phoneKey(phone: string, countryCode: string) {
  const digits = phone.replace(/\D/g, "");
  if (phone.startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  if (countryCode === "34" && /^[6789]\d{8}$/.test(digits)) return "34" + digits;
  if (countryCode && digits.startsWith(countryCode) && digits.length >= 10) return digits;
  return countryCode && countryCode !== "34" ? countryCode + digits : digits;
}
