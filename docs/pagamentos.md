# Pagamentos

Decisão de 03/12/2026: o pagamento não fica preso ao Asaas. A Sinopar ainda vai escolher quem
processa os pagamentos (Asaas, Mercado Pago, Stripe...). O site segue um contrato próprio, e trocar de
provedor é escrever um arquivo novo, sem mexer em pedidos, estoque ou painel.

## Como funciona

1. **Checkout** (`src/lib/actions/checkout.ts`): grava o pedido, reserva o estoque e chama
   `createCharge`. O provedor devolve o id da cobrança e o link da página de pagamento, e o comprador
   paga lá. O site nunca recebe dados de cartão.
2. **Webhook** (`POST /api/pagamentos/webhook`): o provedor avisa. `readWebhook` autentica e traduz o
   aviso para `confirmed`, `expired` ou `refunded`. `src/lib/server/payment-webhook.ts` aplica no
   pedido e no estoque:
   - `confirmed` dá baixa uma vez só, porque o id do evento é guardado;
   - `expired` cancela o pedido não pago e libera a reserva;
   - `refunded` marca o aviso de estorno.
3. **Sem a chave do provedor**: modo demonstração. O pedido é gravado e nada é cobrado. No painel
   aparece o botão "Marcar como pago". Em produção, isso só vale com `PAYMENTS_DEMO=1`; sem a
   variável, o checkout recusa para a loja não vender sem cobrar.
4. **Cancelar no painel** um pedido não pago também cancela a cobrança no provedor (`cancelCharge`),
   para o link de pagamento parar de valer.

| Arquivo | Papel |
|---|---|
| `src/lib/payments/types.ts` | O contrato (`PaymentProvider`, `PaymentEvent`, `Charge`) |
| `src/lib/payments/index.ts` | Escolhe o provedor por `PAYMENT_PROVIDER` (padrão `asaas`) |
| `src/lib/payments/asaas.ts` | Implementação do Asaas |
| `src/lib/payments/webhook-response.ts` | Resposta HTTP do webhook, igual para todos |
| `src/app/api/pagamentos/webhook/route.ts` | Webhook do provedor configurado |
| `src/app/api/asaas/webhook/route.ts` | Endereço antigo, só Asaas, mantido para webhooks já cadastrados |

O pedido guarda quem cobrou (`payment_provider`) e o id da cobrança (`payment_id`). O painel mostra
o nome do provedor ("Ver fatura no Asaas", "O estorno do dinheiro é feito no painel do Asaas"). A loja
usa textos neutros ("página de pagamento segura"), porque as páginas são geradas no build.

## Acrescentar um provedor (ex.: Mercado Pago)

1. Crie `src/lib/payments/mercadopago.ts` exportando um `PaymentProvider`:
   - `id: "mercadopago"`, `name: "Mercado Pago"`;
   - `configured()`: tem a chave (ex.: `MERCADOPAGO_ACCESS_TOKEN`);
   - `cancelCharge(paymentId)`: cancela a preferência/pagamento pendente;
   - `createCharge(order, method)`: cria a preferência do Checkout Pro com
     `external_reference = order.id` e `notification_url = <site>/api/pagamentos/webhook`, e
     devolve `{ paymentId, invoiceUrl: init_point }`;
   - `readWebhook(request)`: confere a assinatura (`x-signature` com a chave secreta do webhook).
     O aviso traz só o id do pagamento: consulte `GET /v1/payments/{id}` e traduza `status`
     (`approved` = `confirmed`, `cancelled`/`expired` = `expired`, `refunded`/`charged_back` =
     `refunded`, o resto = `kind: null`). O `eventId` precisa ser único por mudança de estado, por
     exemplo `${paymentId}:${status}`.
2. Registre em `PROVIDERS` (`src/lib/payments/index.ts`).
3. Testes no mesmo formato de `asaas.test.ts`: assinatura, tradução dos eventos e cobrança.
4. Em produção: `PAYMENT_PROVIDER=mercadopago`, a chave e o webhook cadastrado no painel do provedor.

O método de pagamento do pedido continua `PIX` ou `CREDIT_CARD`. Cada provedor traduz para o que a
API dele espera. Estoque, pedidos, painel e varredura não mudam.
