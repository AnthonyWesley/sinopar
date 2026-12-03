import { afterEach, describe, expect, it, vi } from "vitest";
import { asaasProvider, parseAsaasEvent, tokenMatches } from "./asaas";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ev = (id: unknown, event: unknown, order: unknown) => ({ id, event, payment: { id: "pay_1", externalReference: order } });
const req = (token: string | null, body = "{}") =>
  new Request("http://x/api/pagamentos/webhook", {
    method: "POST", body, headers: token == null ? {} : { "asaas-access-token": token },
  });

describe("tokenMatches", () => {
  it("rejeita token errado, ausente e env não configurada", () => {
    vi.stubEnv("ASAAS_WEBHOOK_TOKEN", "segredo");
    expect(tokenMatches("segredo")).toBe(true);
    expect(tokenMatches("segredo2")).toBe(false);
    expect(tokenMatches("errado!")).toBe(false);
    expect(tokenMatches(null)).toBe(false);
    vi.stubEnv("ASAAS_WEBHOOK_TOKEN", "");
    expect(tokenMatches("")).toBe(false);
    expect(tokenMatches("x")).toBe(false);
  });
});

describe("parseAsaasEvent", () => {
  it("traduz os eventos do Asaas para o contrato", () => {
    expect(parseAsaasEvent(ev("e1", "PAYMENT_CONFIRMED", "SP-1"))).toEqual({ eventId: "e1", orderId: "SP-1", type: "PAYMENT_CONFIRMED", kind: "confirmed" });
    expect(parseAsaasEvent(ev("e2", "PAYMENT_RECEIVED", "SP-1"))?.kind).toBe("confirmed");
    expect(parseAsaasEvent(ev("e3", "PAYMENT_OVERDUE", "SP-1"))).toMatchObject({ kind: "expired", note: "Pagamento vencido no Asaas" });
    expect(parseAsaasEvent(ev("e4", "PAYMENT_DELETED", "SP-1"))).toMatchObject({ kind: "expired", note: "Cobrança removida no Asaas" });
    for (const t of ["PAYMENT_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED", "PAYMENT_CHARGEBACK_DISPUTE"])
      expect(parseAsaasEvent(ev("e5", t, "SP-1"))?.kind).toBe("refunded");
    expect(parseAsaasEvent(ev("e6", "PAYMENT_CREATED", "SP-1"))).toEqual({ eventId: "e6", orderId: "SP-1", type: "PAYMENT_CREATED", kind: null });
  });

  it("corpo inválido: null", () => {
    for (const body of [null, "x", 42, [], {}, { id: "e", event: "PAYMENT_CONFIRMED" },
      { id: "e", event: "PAYMENT_CONFIRMED", payment: {} }, ev("", "PAYMENT_CONFIRMED", "SP-1"),
      ev("e", "", "SP-1"), ev(1, "PAYMENT_CONFIRMED", "SP-1"), ev("e", "PAYMENT_CONFIRMED", "")]) {
      expect(parseAsaasEvent(body)).toBeNull();
    }
  });
});

describe("asaasProvider.readWebhook", () => {
  it("401 sem env ou com token errado; 400 com JSON inválido ou incompleto", async () => {
    vi.stubEnv("ASAAS_WEBHOOK_TOKEN", "");
    expect(await asaasProvider.readWebhook(req("x"))).toEqual({ ok: false, status: 401 });
    vi.stubEnv("ASAAS_WEBHOOK_TOKEN", "segredo");
    expect(await asaasProvider.readWebhook(req("outro"))).toEqual({ ok: false, status: 401 });
    expect(await asaasProvider.readWebhook(req(null))).toEqual({ ok: false, status: 401 });
    expect(await asaasProvider.readWebhook(req("segredo", "não é json"))).toEqual({ ok: false, status: 400 });
    expect(await asaasProvider.readWebhook(req("segredo", "{}"))).toEqual({ ok: false, status: 400 });
  });

  it("autenticado: devolve o evento traduzido", async () => {
    vi.stubEnv("ASAAS_WEBHOOK_TOKEN", "segredo");
    const r = await asaasProvider.readWebhook(req("segredo", JSON.stringify(ev("e1", "PAYMENT_CONFIRMED", "SP-1"))));
    expect(r).toEqual({ ok: true, event: { eventId: "e1", orderId: "SP-1", type: "PAYMENT_CONFIRMED", kind: "confirmed" } });
  });
});

describe("asaasProvider.createCharge", () => {
  const order = { id: "SP-1", customer: { name: "Ana Souza", email: "a@e.com", phone: "66999990000", document: "12345678909" }, total: 12_990 };
  type Call = { url: string; method: string; body: Record<string, unknown> | null; key: string | null; signal: boolean };
  function stub(existing: { id: string }[] = []) {
    const calls: Call[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null, key: new Headers(init.headers).get("access_token"), signal: init.signal instanceof AbortSignal });
      if (url.includes("/customers?")) return new Response(JSON.stringify({ data: existing }), { status: 200 });
      const data = url.endsWith("/customers") ? { id: "cus_novo" } : url.endsWith("/payments") ? { id: "pay_9", invoiceUrl: "https://fatura/9" } : { deleted: true };
      return new Response(JSON.stringify(data), { status: 200 });
    });
    return calls;
  }

  it("configurado só com ASAAS_API_KEY", () => {
    vi.stubEnv("ASAAS_API_KEY", "");
    expect(asaasProvider.configured()).toBe(false);
    vi.stubEnv("ASAAS_API_KEY", "chave");
    expect(asaasProvider.configured()).toBe(true);
  });

  it("cliente novo: cria o cliente e a cobrança, com tempo limite em toda chamada", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    vi.stubEnv("ASAAS_API_URL", "https://api.teste/v3");
    const calls = stub();
    expect(await asaasProvider.createCharge(order, "PIX")).toEqual({ paymentId: "pay_9", invoiceUrl: "https://fatura/9" });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET https://api.teste/v3/customers?cpfCnpj=12345678909",
      "POST https://api.teste/v3/customers",
      "POST https://api.teste/v3/payments",
    ]);
    expect(calls[2].body).toMatchObject({ customer: "cus_novo", billingType: "PIX", value: 129.9, externalReference: "SP-1" });
    expect(calls.every((c) => c.key === "chave" && c.signal)).toBe(true);
  });

  it("cliente que já existe no Asaas é reaproveitado (sem duplicar)", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    const calls = stub([{ id: "cus_antigo" }]);
    await asaasProvider.createCharge(order, "PIX");
    expect(calls.map((c) => c.method + " " + new URL(c.url).pathname.split("/").pop())).toEqual(["GET customers", "POST payments"]);
    expect(calls[1].body).toMatchObject({ customer: "cus_antigo" });
  });

  it("celular vai em mobilePhone; fixo (10 dígitos) vai em phone", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    let calls = stub();
    await asaasProvider.createCharge(order, "PIX");
    expect(calls[1].body).toMatchObject({ mobilePhone: "66999990000" });
    expect(calls[1].body).not.toHaveProperty("phone");
    calls = stub();
    await asaasProvider.createCharge({ ...order, customer: { ...order.customer, phone: "6635310000" } }, "PIX");
    expect(calls[1].body).toMatchObject({ phone: "6635310000" });
    expect(calls[1].body).not.toHaveProperty("mobilePhone");
  });

  it("em produção sem ASAAS_API_URL usa a API de produção; fora dela, o sandbox", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    vi.stubEnv("ASAAS_API_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    let calls = stub();
    await asaasProvider.createCharge(order, "PIX");
    expect(calls[0].url.startsWith("https://api.asaas.com/v3/")).toBe(true);
    vi.stubEnv("NODE_ENV", "test");
    calls = stub();
    await asaasProvider.createCharge(order, "PIX");
    expect(calls[0].url.startsWith("https://sandbox.asaas.com/api/v3/")).toBe(true);
  });

  it("erro do Asaas vira exceção com a descrição", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ errors: [{ description: "CPF inválido" }] }), { status: 400 }));
    await expect(asaasProvider.createCharge(order, "PIX")).rejects.toThrow("CPF inválido");
  });
});

describe("asaasProvider.cancelCharge", () => {
  it("remove a cobrança (DELETE /payments/{id})", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    vi.stubEnv("ASAAS_API_URL", "https://api.teste/v3");
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url}`);
      return new Response(JSON.stringify({ deleted: true, id: "pay_9" }), { status: 200 });
    });
    await asaasProvider.cancelCharge("pay_9");
    expect(calls).toEqual(["DELETE https://api.teste/v3/payments/pay_9"]);
  });

  it("falha do Asaas vira exceção", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    await expect(asaasProvider.cancelCharge("pay_x")).rejects.toThrow("404");
  });
});
