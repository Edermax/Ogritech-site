# Acessos Alpha e Beta — 30/11/2026

Autorização expressa do responsável: Diniz Doces é Beta tester, sem cobrança
até segunda ordem; Bolo no pote da Mah e Pizzagrizio são Alpha testers e nunca
serão cobrados. As opções são exclusivas da administração da plataforma e não
integram o catálogo de planos nem os formulários de contratação.

A migration `tester_billing_exemptions` foi aplicada primeiro em staging e,
após 22 verificações pgTAP com rollback, em produção. Os campos administrativos
`tester_kind` e `tester_note` usam a RLS existente de `platform_subscriptions`,
restrita aos administradores. A RPC `platform_set_tester_access` valida o
administrador no servidor, exige justificativa e registra as alterações em
`platform_billing_audit_log`.

Isenções preservam o plano e seus recursos, com assinatura ativa, valor zero,
sem término de acesso ou próxima cobrança. Alpha não pode ser convertido em
Beta ou removido. A revogação administrativa de Beta suspende o acesso e não
inicia cobranças: uma nova autorização de pagamento continua necessária.

As rotinas de expiração e Pix ignoram testers. Proteções no banco impedem
checkout, novas reservas Pix, intenções de pagamento e faturas com valor a
pagar. A sincronização financeira não pode reintroduzir vencimento ou cobrança.
Assinaturas comerciais existentes conservam suas regras anteriores.

Os três cadastros foram regularizados em uma transação auditada. As duas
reservas antigas de Pix sem pagamento ou recorrência registrados foram
expiradas antes da concessão Alpha. Dois avisos antigos de suspensão ainda não
enviados foram marcados como obsoletos, com auditoria. Nenhum pagamento ou
pedido foi criado e nenhuma mensagem foi enviada nesta operação.

Validação de produção: `public_menu` anônimo passou a retornar HTTP 200 para
`bolo-no-pote-da-mah`, `diniz-doces` e `pizzagrizio`, com 3, 11 e 3 produtos,
respectivamente. As respostas públicas não incluem a classificação de tester.
As filas de cobrança Pix e suspensão ficaram vazias para esses cadastros.

O painel administrativo oferece a gestão em Financeiro → Assinaturas →
Consultar/Configurar isenção. A interface foi verificada em 390 e 1440 pixels:
concessão e revogação Beta, concessão Alpha permanente, bloqueio de remoção
Alpha, ausência de erros JavaScript, botão Abrir painel habilitado e ausência
dessas opções nas páginas de clientes.

Evidências locais: `outputs/tester-access/alpha-390.png`,
`outputs/tester-access/alpha-1440.png` e
`output/tester-access-validation-20261130.log` no workspace de trabalho.
