import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { products } from "../catalog";
import { openDb, type Db } from "./db";
import { seedIfEmpty } from "./seed";
import { quoteForCart, SHIPPING_UNAVAILABLE } from "./shipping-quote";

let db: Db;
const sku = products[0].variants[0].sku;

beforeEach(() => {
  db = openDb(":memory:");
  seedIfEmpty(db);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("quoteForCart", () => {
  it("sem CEP válido ou sem itens, nenhuma opção", async () => {
    expect(await quoteForCart(db, "123", [{ sku, qty: 1 }])).toEqual({ quotes: [] });
    expect(await quoteForCart(db, "01310-100", [])).toEqual({ quotes: [] });
  });

  it("em produção sem as variáveis dos Correios: erro, nunca valores de exemplo", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CORREIOS_USUARIO", "");
    expect(await quoteForCart(db, "01310-100", [{ sku, qty: 1 }])).toEqual({ quotes: [], error: SHIPPING_UNAVAILABLE });
  });

  it("usa o peso e as medidas cadastrados da variação", async () => {
    db.prepare("UPDATE variants SET weight_g=2500, length_cm=40, width_cm=30, height_cm=20 WHERE sku=?").run(sku);
    vi.stubEnv("CORREIOS_USUARIO", "u");
    vi.stubEnv("CORREIOS_CODIGO_ACESSO", "c");
    vi.stubEnv("CORREIOS_CONTRATO", "999");
    const calls: URL[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      const url = new URL(input);
      calls.push(url);
      if (url.pathname.includes("/token/")) return json({ token: "t", expiraEm: "2099-01-01T00:00:00", contrato: { dr: 24 } }, 201);
      if (url.pathname.includes("/preco/")) return json({ pcFinal: "50,00" });
      return json({ prazoEntrega: 5 });
    });
    const { quotes } = await quoteForCart(db, "01310-100", [{ sku, qty: 2 }]);
    expect(quotes.map((q) => q.label)).toEqual(["PAC", "SEDEX"]);
    const preco = calls.find((u) => u.pathname.includes("/preco/"))!;
    expect(preco.searchParams.get("psObjeto")).toBe("5000");
    expect(Number(preco.searchParams.get("comprimento"))).toBeGreaterThanOrEqual(40);
  });

  it("frete grátis pelo subtotal com os preços do banco (nunca do navegador)", async () => {
    vi.stubEnv("CORREIOS_USUARIO", "u3");
    vi.stubEnv("CORREIOS_CODIGO_ACESSO", "c");
    vi.stubEnv("CORREIOS_CONTRATO", "999");
    vi.stubGlobal("fetch", async (input: string) => {
      const url = new URL(input);
      if (url.pathname.includes("/token/")) return json({ token: "t", expiraEm: "2099-01-01T00:00:00", contrato: { dr: 24 } }, 201);
      if (url.pathname.includes("/preco/")) return json({ pcFinal: "60,00" });
      return json({ prazoEntrega: 5 });
    });
    db.prepare("UPDATE variants SET price=25000 WHERE sku=?").run(sku);
    const um = await quoteForCart(db, "01310-100", [{ sku, qty: 1 }]);
    expect(um.quotes.find((q) => q.id === "pac")?.price).toBe(6000);
    expect(um.freeShippingMissing).toBe(24_900);
    const dois = await quoteForCart(db, "01310-100", [{ sku, qty: 2 }]);
    expect(dois.quotes.find((q) => q.id === "pac")?.price).toBe(0);
    expect(dois.quotes.find((q) => q.id === "sedex")?.price).toBe(6000);
  });

  it("Correios fora do ar: mensagem de erro", async () => {
    vi.stubEnv("CORREIOS_USUARIO", "u2");
    vi.stubEnv("CORREIOS_CODIGO_ACESSO", "c");
    vi.stubEnv("CORREIOS_CONTRATO", "999");
    vi.stubGlobal("fetch", async () => json({}, 503));
    expect(await quoteForCart(db, "01310-100", [{ sku, qty: 1 }])).toEqual({ quotes: [], error: SHIPPING_UNAVAILABLE });
  });
});
