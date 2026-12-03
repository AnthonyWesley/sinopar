import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelCharge, createCharge, paymentProvider, paymentsEnabled, providerName } from ".";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const order = { id: "SP-1", customer: { name: "Ana Souza", email: "a@e.com", phone: "66999990000", document: "12345678909" }, total: 1000 };

describe("pagamentos", () => {
  it("sem PAYMENT_PROVIDER, o provedor é o Asaas", () => {
    vi.stubEnv("PAYMENT_PROVIDER", "");
    expect(paymentProvider()).toMatchObject({ id: "asaas", name: "Asaas" });
    vi.stubEnv("PAYMENT_PROVIDER", " Asaas ");
    expect(paymentProvider().id).toBe("asaas");
  });

  it("PAYMENT_PROVIDER desconhecido é erro de configuração, nunca modo demonstração", () => {
    vi.stubEnv("PAYMENT_PROVIDER", "pagbanco");
    expect(() => paymentProvider()).toThrow("PAYMENT_PROVIDER");
  });

  it("sem a chave do provedor: modo demonstração, nada é chamado", async () => {
    vi.stubEnv("ASAAS_API_KEY", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(paymentsEnabled()).toBe(false);
    expect(await createCharge(order, "PIX")).toEqual({ provider: null, paymentId: null, invoiceUrl: null, demo: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("com a chave: a cobrança sai do provedor e guarda quem cobrou", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    vi.stubGlobal("fetch", async (url: string) =>
      new Response(JSON.stringify(url.endsWith("/customers") ? { id: "c" } : { id: "pay_1", invoiceUrl: "https://f" }), { status: 200 }));
    expect(paymentsEnabled()).toBe(true);
    expect(await createCharge(order, "PIX")).toEqual({ provider: "asaas", paymentId: "pay_1", invoiceUrl: "https://f", demo: false });
  });

  it("em produção sem a chave: erro (nunca vende sem cobrar), a menos que PAYMENTS_DEMO=1", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ASAAS_API_KEY", "");
    vi.stubEnv("PAYMENTS_DEMO", "");
    await expect(createCharge(order, "PIX")).rejects.toThrow("ASAAS_API_KEY");
    vi.stubEnv("PAYMENTS_DEMO", "1");
    expect(await createCharge(order, "PIX")).toEqual({ provider: null, paymentId: null, invoiceUrl: null, demo: true });
  });

  it("cancelCharge chama o provedor que cobrou; sem cobrança ou provedor desconhecido, não faz nada", async () => {
    vi.stubEnv("ASAAS_API_KEY", "chave");
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect(await cancelCharge("asaas", "pay_1")).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await cancelCharge(null, null)).toBe(false);
    expect(await cancelCharge("outro", "pay_1")).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("providerName pelo id gravado no pedido; id desconhecido aparece como veio", () => {
    expect(providerName("asaas")).toBe("Asaas");
    expect(providerName("outro")).toBe("outro");
    vi.stubEnv("PAYMENT_PROVIDER", "");
    expect(providerName()).toBe("Asaas");
  });
});
