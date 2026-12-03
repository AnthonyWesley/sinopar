import { describe, expect, it, vi } from "vitest";
import { correiosConfigFromEnv, createCorreios, toCents, type CorreiosConfig } from "./correios";

const cfg: CorreiosConfig = { usuario: "u", codigoAcesso: "c", contrato: "9912769994", cepOrigem: "78550001", diasPostagem: 2 };
const pack = { weightG: 1000, lengthCm: 30, widthCm: 20, heightCm: 10 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** API falsa: token, preço (PAC 60,59 / SEDEX 72,16) e prazo (8 / 4) */
function fakeApi(over: { token?: () => Response; preco?: (code: string) => Response } = {}) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === "/token/v1/autentica/contrato")
      return over.token?.() ?? json({ token: "tk", expiraEm: "2026-12-01T12:00:00", contrato: { numero: cfg.contrato, dr: 24 } }, 201);
    const code = url.pathname.split("/").pop()!;
    if (url.pathname.startsWith("/preco/")) return over.preco?.(code) ?? json({ pcFinal: code === "03298" ? "60,59" : "72,16" });
    if (url.pathname.startsWith("/prazo/")) return json({ prazoEntrega: code === "03298" ? 8 : 4 });
    return json({}, 404);
  });
}
const NOW = () => Date.parse("2026-11-30T12:00:00-03:00");

describe("correios", () => {
  it("lê a configuração das variáveis; sem elas, null", () => {
    expect(correiosConfigFromEnv({})).toBeNull();
    expect(correiosConfigFromEnv({ CORREIOS_USUARIO: "u", CORREIOS_CODIGO_ACESSO: "c", CORREIOS_CONTRATO: "1", CORREIOS_CEP_ORIGEM: "78.550-001" })).toEqual({
      usuario: "u", codigoAcesso: "c", contrato: "1", cepOrigem: "78550001", diasPostagem: 2,
    });
  });

  it("converte o preço dos Correios em centavos", () => {
    expect(toCents("60,59")).toBe(6059);
    expect(toCents("1.234,50")).toBe(123450);
    expect(toCents(72.16)).toBe(7216);
  });

  it("cota PAC e SEDEX com o prazo + dias de postagem", async () => {
    const f = fakeApi();
    const quotes = await createCorreios(cfg, { fetch: f as never, now: NOW }).quote("01310100", [pack]);
    expect(quotes).toEqual([
      { id: "pac", label: "PAC", price: 6059, estimate: "Até 10 dias úteis" },
      { id: "sedex", label: "SEDEX", price: 7216, estimate: "Até 6 dias úteis" },
    ]);
    const preco = f.mock.calls.map(([u]) => new URL(String(u))).find((u) => u.pathname.endsWith("/03298") && u.pathname.startsWith("/preco"))!;
    expect(Object.fromEntries(preco.searchParams)).toMatchObject({ cepOrigem: "78550001", cepDestino: "01310100", psObjeto: "1000", nuContrato: "9912769994", nuDR: "24" });
  });

  it("volumes iguais são cotados uma vez e multiplicados", async () => {
    const f = fakeApi();
    const [pac] = await createCorreios(cfg, { fetch: f as never, now: NOW }).quote("01310100", [pack, pack, pack]);
    expect(pac.price).toBe(6059 * 3);
    expect(f.mock.calls.filter(([u]) => String(u).includes("/preco/v1/nacional/03298"))).toHaveLength(1);
  });

  it("reaproveita o token e a cotação", async () => {
    const f = fakeApi();
    const c = createCorreios(cfg, { fetch: f as never, now: NOW });
    await c.quote("01310100", [pack]);
    await c.quote("01310100", [pack]);
    await c.quote("69900000", [pack]);
    expect(f.mock.calls.filter(([u]) => String(u).includes("/token/"))).toHaveLength(1);
    expect(f.mock.calls.filter(([u]) => String(u).includes("/preco/"))).toHaveLength(4);
  });

  it("um serviço com erro fica de fora; os dois com erro, falha", async () => {
    const soPac = fakeApi({ preco: (code) => (code === "03220" ? json({ msgs: ["x"] }, 400) : json({ pcFinal: "60,59" })) });
    expect((await createCorreios(cfg, { fetch: soPac as never, now: NOW }).quote("01310100", [pack])).map((q) => q.id)).toEqual(["pac"]);
    const nenhum = fakeApi({ preco: () => json({ msgs: ["x"] }, 400) });
    await expect(createCorreios(cfg, { fetch: nenhum as never, now: NOW }).quote("01310100", [pack])).rejects.toThrow();
  });

  it("resposta parcial (um serviço falhou) não fica em cache: a próxima consulta tenta de novo", async () => {
    let falhaSedex = true;
    const f = fakeApi({ preco: (code) => (code === "03220" && falhaSedex ? json({}, 503) : json({ pcFinal: code === "03298" ? "60,59" : "72,16" })) });
    const c = createCorreios(cfg, { fetch: f as never, now: NOW });
    expect((await c.quote("01310100", [pack])).map((q) => q.id)).toEqual(["pac"]);
    falhaSedex = false;
    expect((await c.quote("01310100", [pack])).map((q) => q.id)).toEqual(["pac", "sedex"]);
  });

  it("código de acesso errado: erro", async () => {
    const f = fakeApi({ token: () => json({ msgs: ["não autorizado"] }, 401) });
    await expect(createCorreios(cfg, { fetch: f as never, now: NOW }).quote("01310100", [pack])).rejects.toThrow(/401/);
  });
});
