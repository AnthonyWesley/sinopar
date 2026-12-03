// Cotação de frete na API dos Correios (contrato da Sinopar). Só roda no servidor: o código de
// acesso nunca vai para o navegador. Ver docs/integracao-frete.md.
//
// - Token pelo contrato (POST /token/v1/autentica/contrato, Basic usuário:código), reaproveitado
//   até 30 min antes de expirar.
// - Preço (GET /preco/v1/nacional/{serviço}) e prazo (GET /prazo/v1/nacional/{serviço}) de PAC e
//   SEDEX, em paralelo. Volumes iguais são cotados uma vez e multiplicados.
// - Cotações ficam 30 min em memória por CEP + volumes.

import type { ShippingQuote } from "../shipping";
import type { Pack } from "./package";

export type CorreiosConfig = {
  usuario: string;
  codigoAcesso: string;
  contrato: string;
  cepOrigem: string;
  /** dias úteis somados ao prazo dos Correios para separar e postar */
  diasPostagem: number;
};

export const SERVICES = [
  { id: "pac", code: "03298", label: "PAC" },
  { id: "sedex", code: "03220", label: "SEDEX" },
] as const;

const API = "https://api.correios.com.br";
const TOKEN_MARGIN_MS = 30 * 60_000;
const QUOTE_TTL_MS = 30 * 60_000;
const TIMEOUT_MS = 8_000;

/** null = Correios não configurado (variáveis ausentes) */
export function correiosConfigFromEnv(env: Record<string, string | undefined> = process.env): CorreiosConfig | null {
  const usuario = env.CORREIOS_USUARIO?.trim();
  const codigoAcesso = env.CORREIOS_CODIGO_ACESSO?.trim();
  const contrato = env.CORREIOS_CONTRATO?.trim();
  if (!usuario || !codigoAcesso || !contrato) return null;
  const dias = Number(env.CORREIOS_DIAS_POSTAGEM ?? 2);
  return {
    usuario,
    codigoAcesso,
    contrato,
    cepOrigem: (env.CORREIOS_CEP_ORIGEM ?? "78550001").replace(/\D/g, ""),
    diasPostagem: Number.isInteger(dias) && dias >= 0 ? dias : 2,
  };
}

/** "1.234,56" ou 1234.56 → centavos */
export function toCents(value: unknown): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0) throw new Error(`preço inválido dos Correios: ${String(value)}`);
  return Math.round(n * 100);
}

/** "2026-11-27T14:17:47" (horário de Brasília, sem fuso) → epoch ms */
function parseExpiry(value: unknown): number {
  const s = String(value ?? "");
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}-03:00`);
  return Number.isFinite(t) ? t : 0;
}

type Deps = { fetch?: typeof fetch; now?: () => number };

export class CorreiosError extends Error {}

export function createCorreios(cfg: CorreiosConfig, deps: Deps = {}) {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  type Token = { value: string; dr: number; expires: number };
  let token: Token | null = null;
  const cache = new Map<string, { at: number; quotes: ShippingQuote[] }>();

  // PAC e SEDEX pedem o token ao mesmo tempo: os dois esperam o mesmo pedido
  let pending: Promise<Token> | null = null;
  function auth(): Promise<Token> {
    if (token && now() < token.expires - TOKEN_MARGIN_MS) return Promise.resolve(token);
    pending ??= fetchToken().finally(() => (pending = null));
    return pending;
  }

  async function fetchToken(): Promise<Token> {
    const basic = Buffer.from(`${cfg.usuario}:${cfg.codigoAcesso}`).toString("base64");
    const res = await doFetch(`${API}/token/v1/autentica/contrato`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ numero: cfg.contrato }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new CorreiosError(`token dos Correios: HTTP ${res.status}`);
    const data = (await res.json()) as { token?: string; expiraEm?: string; contrato?: { dr?: number } };
    if (!data.token) throw new CorreiosError("token dos Correios sem token");
    token = { value: data.token, dr: Number(data.contrato?.dr ?? 0), expires: parseExpiry(data.expiraEm) || now() + 60 * 60_000 };
    return token;
  }

  async function get(path: string, retry = true): Promise<Record<string, unknown>> {
    const t = await auth();
    const res = await doFetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${t.value}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401 && retry) {
      token = null; // token revogado ou expirado antes da hora
      return get(path, false);
    }
    if (!res.ok) throw new CorreiosError(`${path.split("?")[0]}: HTTP ${res.status} ${await res.text().catch(() => "")}`);
    return (await res.json()) as Record<string, unknown>;
  }

  async function quoteService(service: (typeof SERVICES)[number], cep: string, groups: { pack: Pack; count: number }[]): Promise<ShippingQuote> {
    const { dr } = await auth();
    const prices = await Promise.all(
      groups.map(async ({ pack, count }) => {
        const q = new URLSearchParams({
          cepOrigem: cfg.cepOrigem,
          cepDestino: cep,
          psObjeto: String(pack.weightG),
          tpObjeto: "2",
          comprimento: String(pack.lengthCm),
          largura: String(pack.widthCm),
          altura: String(pack.heightCm),
          nuContrato: cfg.contrato,
          nuDR: String(dr),
        });
        const data = await get(`/preco/v1/nacional/${service.code}?${q}`);
        return toCents(data.pcFinal) * count;
      }),
    );
    const prazo = await get(`/prazo/v1/nacional/${service.code}?${new URLSearchParams({ cepOrigem: cfg.cepOrigem, cepDestino: cep })}`);
    const dias = Number(prazo.prazoEntrega);
    if (!Number.isFinite(dias)) throw new CorreiosError(`prazo inválido: ${String(prazo.prazoEntrega)}`);
    return { id: service.id, label: service.label, price: prices.reduce((a, b) => a + b, 0), estimate: `Até ${dias + cfg.diasPostagem} dias úteis` };
  }

  /** PAC e SEDEX para o CEP; o serviço que falhar fica de fora; se os dois falharem, erro */
  async function quote(cep: string, packages: Pack[]): Promise<ShippingQuote[]> {
    if (!packages.length) return [];
    const groups = new Map<string, { pack: Pack; count: number }>();
    for (const p of packages) {
      const key = `${p.weightG}:${p.lengthCm}x${p.widthCm}x${p.heightCm}`;
      groups.set(key, { pack: p, count: (groups.get(key)?.count ?? 0) + 1 });
    }
    const key = `${cep}|${[...groups.entries()].map(([k, g]) => `${k}*${g.count}`).sort().join(",")}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < QUOTE_TTL_MS) return hit.quotes;

    const results = await Promise.allSettled(SERVICES.map((s) => quoteService(s, cep, [...groups.values()])));
    const quotes = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (!quotes.length) {
      const reason = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      throw reason?.reason instanceof Error ? reason.reason : new CorreiosError("Correios sem cotação");
    }
    // só guarda quando todos os serviços responderam: uma falha passageira não esconde o SEDEX por 30 min
    if (quotes.length === SERVICES.length) {
      if (cache.size > 500) cache.clear();
      cache.set(key, { at: now(), quotes });
    }
    return quotes;
  }

  return { quote };
}
