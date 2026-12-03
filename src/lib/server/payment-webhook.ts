import type { PaymentEvent } from "../payments/types";
import type { Db } from "./db";
import { confirmPayment, expireOrder, flagRefund } from "./stock";

// Aplica no pedido e no estoque um evento de pagamento já traduzido pelo provedor (payments/).
// Evento que a loja não usa ou pedido inexistente respondem 200 e são ignorados: o provedor
// reenvia em erro e não queremos loop. `source`: nome do provedor, para logs e linha do tempo.

/** Tira quebras de linha e limita o tamanho, para o que vem de fora não forjar linhas de log. */
const clean = (v: unknown, max = 60) => String(v).replace(/[\r\n]+/g, " ").slice(0, max);

// Inclui os códigos estendidos (SQLITE_BUSY_SNAPSHOT, SQLITE_BUSY_RECOVERY, SQLITE_LOCKED_SHAREDCACHE...).
const isTransient = (e: unknown) => {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" && (code.startsWith("SQLITE_BUSY") || code.startsWith("SQLITE_LOCKED"));
};

/**
 * handlePaymentEvent sem deixar uma falha determinística travar a fila do provedor: erro
 * transitório do SQLite sobe (a rota responde 500 e o provedor tenta de novo); qualquer outro vira
 * 200 com um aviso na linha do tempo do pedido, para a equipe ver.
 */
export function processPaymentEvent(db: Db, event: PaymentEvent, now: Date, source: string): { status: number; slugs: string[] } {
  try {
    return handlePaymentEvent(db, event, now, source);
  } catch (e) {
    if (isTransient(e)) throw e;
    const type = clean(event.type);
    const orderId = clean(event.orderId, 200);
    const message = clean(e instanceof Error ? e.message : e, 200);
    console.log(`[pagamento] ${source} ${type} ${clean(orderId)}: erro ${message}`);
    try {
      db.transaction(() => {
        const o = db.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string } | undefined;
        if (!o) return;
        db.prepare("INSERT INTO order_events (order_id, from_status, to_status, note, user_id, at) VALUES (?,?,?,?,NULL,?)")
          .run(orderId, o.status, o.status, `Aviso do ${source} não processado (${type}): ${message}`, now.toISOString());
      }).immediate();
    } catch (e2) {
      if (isTransient(e2)) throw e2;
    }
    return { status: 200, slugs: [] };
  }
}

export function handlePaymentEvent(db: Db, event: PaymentEvent, now: Date, source: string): { status: number; slugs: string[] } {
  const { eventId, orderId, type, kind } = event;
  const log = (what: string) => console.log(`[pagamento] ${source} ${clean(type)} ${clean(orderId)}: ${what}`);
  if (!kind) {
    log("ignorado (evento desconhecido)");
    return { status: 200, slugs: [] };
  }
  if (!db.prepare("SELECT 1 FROM orders WHERE id = ?").get(orderId)) {
    log("ignorado (pedido inexistente)");
    return { status: 200, slugs: [] };
  }
  if (kind === "confirmed") {
    const r = confirmPayment(db, orderId, eventId, now, type);
    log(r.duplicate ? "duplicado" : r.status);
    return { status: 200, slugs: r.slugs };
  }
  if (kind === "expired") {
    const r = expireOrder(db, orderId, event.note ?? `Pagamento expirado no ${source}`, now);
    log(r.slugs.length ? "cancelado" : "sem efeito");
    return { status: 200, slugs: r.slugs };
  }
  flagRefund(db, orderId, eventId, now, type, source);
  log("estorno sinalizado");
  return { status: 200, slugs: [] };
}
