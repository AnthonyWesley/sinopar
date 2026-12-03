# Frete: Correios (PAC e SEDEX)

A loja vende para o **Brasil todo**. O frete é cotado na **API dos Correios**, pelo contrato da
Sinopar, sempre **no servidor**: o código de acesso nunca vai para o navegador.

## Decisões (cliente, 30/11/2026)

- Opções no site: **PAC** e **SEDEX**, com o prazo ao lado. Sem retirada na loja (09/11/2026).
- Valor: **exatamente o dos Correios** (sem margem nem taxa de embalagem).
- Prazo: o dos Correios **+ 2 dias úteis** para separar e postar (`CORREIOS_DIAS_POSTAGEM`).
- Origem: **CEP 78550-001** (`CORREIOS_CEP_ORIGEM`).
- Produto sem peso e medidas no painel: **caixa padrão de 1 kg, 30×20×10 cm**
  (`DEFAULT_PACK` em `src/lib/server/package.ts`). A Sinopar ainda vai validar a caixa.
- Frete grátis (decidido em 02/12/2026): **PAC grátis** a partir de **R$ 99** em produtos para
  Mato Grosso (CEP 78000-000 a 78899-999) e a partir de **R$ 499** para o resto do Brasil.
  **SEDEX sempre pago.** Valores em `src/lib/free-shipping.ts`.

## Como funciona

| Parte | Arquivo |
|---|---|
| Volumes do pedido (soma peso e volume; acima de 30 kg divide em mais caixas) | `src/lib/server/package.ts` |
| API dos Correios: token pelo contrato, preço e prazo de PAC (03298) e SEDEX (03220) | `src/lib/server/correios.ts` |
| Frete do carrinho: peso e medidas do banco + Correios | `src/lib/server/shipping-quote.ts` |
| Frete grátis: zera o PAC pelo subtotal (preços do banco) e diz quanto falta | `src/lib/free-shipping.ts` |
| Rota da calculadora: `GET /api/frete?cep=…&itens=[{"sku":…,"qty":…}]` | `src/app/api/frete/route.ts` |
| Calculadora, carrinho e checkout (busca na rota, "Calculando o frete…") | `src/lib/use-shipping-quotes.ts`, `src/components/shipping-calculator.tsx` |

- O token é reaproveitado até 30 min antes de expirar (dura cerca de 24 h). As cotações ficam
  30 min em memória por CEP e volumes.
- **No checkout, o servidor cota de novo** ao fechar o pedido. O valor do navegador não vale.
- Se um serviço falhar (por exemplo, SEDEX não atende aquele CEP), só ele some. Se os dois
  falharem, ou os Correios estiverem fora do ar, o site mostra "Não foi possível calcular o frete
  agora" e o checkout não fecha. Nunca cai em valores de exemplo em produção.
- Fora de produção, sem as variáveis, a loja usa valores de exemplo (`mockQuotes`) para
  desenvolvimento e testes.

## Variáveis (Coolify em produção, `.env.local` no desenvolvimento)

`CORREIOS_USUARIO`, `CORREIOS_CODIGO_ACESSO`, `CORREIOS_CONTRATO`, `CORREIOS_CEP_ORIGEM`,
`CORREIOS_DIAS_POSTAGEM`. Ver `.env.example`.

O código de acesso é gerado no portal CWS (cws.correios.com.br). Gerar um novo invalida o anterior
e leva alguns minutos para valer: troque no Coolify e faça o redeploy.

## Pendências

- **Peso e medidas**: a Sinopar precisa preencher no painel ("Frete: peso e medidas" de cada
  variação). A lista de produtos mostra quantos ainda estão sem.
- **Cartão de postagem**: não é necessário para cotar, mas será para postar e, mais adiante,
  gerar etiquetas (API de pré-postagem).
- **Mini Envios** (04227), para peças pequenas e leves: dá para incluir depois.
