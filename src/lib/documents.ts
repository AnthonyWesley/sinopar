// Validação de CPF e CNPJ pelos dígitos verificadores (o provedor de pagamento recusa documento inválido).
// CNPJ alfanumérico (Receita Federal, a partir de julho de 2026): os 12 primeiros caracteres podem
// ser letras ou números e os 2 últimos (verificadores) são números. O cálculo é o mesmo, com o
// valor de cada caractere = código ASCII − 48 (números continuam valendo o próprio número).

export const onlyDigits = (v: string) => v.replace(/\D/g, "");

/** maiúsculas e só letras e números ("12.abc.345/01de-35" → "12ABC34501DE35") */
export const normalizeDocument = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, "");

export function isValidCpf(value: string) {
  const d = onlyDigits(value);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const check = ((sum * 10) % 11) % 10;
    if (check !== Number(d[len])) return false;
  }
  return true;
}

export function isValidCnpj(value: string) {
  const d = normalizeDocument(value);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(d) || /^(.)\1+$/.test(d)) return false;
  const val = (c: string) => c.charCodeAt(0) - 48;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((s, w, i) => s + val(d[i]) * w, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

/** CPF (11 números) ou CNPJ (14 caracteres, numérico ou alfanumérico), já normalizado */
export function isValidDocument(doc: string) {
  const d = normalizeDocument(doc);
  if (d.length === 11) return /^\d+$/.test(d) && isValidCpf(d);
  return d.length === 14 && isValidCnpj(d);
}

/** 529.982.247-25 / 12.ABC.345/01DE-35; outro tamanho volta como veio */
export function formatDocument(doc: string) {
  const d = normalizeDocument(doc);
  if (d.length === 11) return d.replace(/^(.{3})(.{3})(.{3})(.{2})$/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
  return doc;
}

/** (66) 99999-0000 / (66) 3531-0000; outro tamanho volta como veio */
export function formatPhone(phone: string) {
  const d = onlyDigits(phone);
  if (d.length === 11) return d.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
  if (d.length === 10) return d.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3");
  return phone;
}
