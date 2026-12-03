import { describe, it, expect, vi, afterEach } from "vitest";

const { revalidateTag, getDb } = vi.hoisted(() => ({ revalidateTag: vi.fn(), getDb: vi.fn() }));
vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("@/lib/server/db", async (orig) => ({ ...(await orig<typeof import("@/lib/server/db")>()), getDb }));

import { openDb } from "@/lib/server/db";
import { createOrderWithReservation } from "@/lib/server/stock";
import { POST } from "./route";

const req = (token: string | null, body = "{}") =>
  new Request("http://x/api/pagamentos/webhook", {
    method: "POST", body, headers: token == null ? {} : { "asaas-access-token": token },
  });

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("POST /api/pagamentos/webhook", () => {
  it("usa o provedor configurado (Asaas por padrão): token errado é 401", async () => {
    vi.stubEnv("PAYMENT_PROVIDER", "");
    vi.stubEnv("ASAAS_WEBHOOK_TOKEN", "segredo");
    expect((await POST(req("outro"))).status).toBe(401);
    expect(getDb).not.toHaveBeenCalled();
  });

  it("PAYMENT_PROVIDER desconhecido: 500, sem tocar no banco", async () => {
    vi.stubEnv("PAYMENT_PROVIDER", "pagbanco");
    expect((await POST(req("segredo"))).status).toBe(500);
    expect(getDb).not.toHaveBeenCalled();
  });

  it("pagamento confirmado baixa e revalida o produto", async () => {
    vi.stubEnv("PAYMENT_PROVIDER", "asaas");
    vi.stubEnv("ASAAS_WEBHOOK_TOKEN", "segredo");
    const db = openDb(":memory:");
    const now = new Date().toISOString();
    const p = db.prepare("INSERT INTO products (slug,name,category,image,variant_name,unit,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
      .run("produto-a", "Produto A", "Fixação", "/a.webp", "Medida", "un", now, now);
    db.prepare("INSERT INTO variants (product_id,sku,label,price,stock,reserved) VALUES (?,?,?,?,5,0)").run(p.lastInsertRowid, "SKU-A", "6 mm", 1000);
    expect(createOrderWithReservation(db, {
      id: "SP-G1", token: "t", createdAt: now,
      customer: { name: "Ana", email: "a@e.com", phone: "1", document: "0" },
      shipping: { method: "sedex", label: "Sedex", price: 0, estimate: "3", address: "R" },
      paymentMethod: "PIX", lines: [{ sku: "SKU-A", qty: 2 }], subtotal: 0, total: 0,
    }).ok).toBe(true);
    getDb.mockReturnValue(db);
    const body = JSON.stringify({ id: "e1", event: "PAYMENT_CONFIRMED", payment: { externalReference: "SP-G1" } });
    expect((await POST(req("segredo", body))).status).toBe(200);
    expect(db.prepare("SELECT status FROM orders WHERE id='SP-G1'").get()).toEqual({ status: "pago" });
    expect(revalidateTag).toHaveBeenCalled();
  });
});
