-- Fiado (venda para pagar depois, ex.: funcionários que descontam no salário). Opcional por loja.
--   stores.accepts_tab:  a loja vende fiado (aparece a forma de pagamento "Fiado" no Novo pedido)
--   orders.tab_*:        baixa do fiado (quando, quem e como foi pago)
ALTER TYPE payment_method ADD VALUE IF NOT EXISTS 'tab';

ALTER TABLE stores ADD COLUMN accepts_tab boolean NOT NULL DEFAULT false;

ALTER TABLE orders
  ADD COLUMN tab_settled_at timestamptz,
  ADD COLUMN tab_settled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN tab_settled_with text CHECK (tab_settled_with IN ('cash', 'pix', 'credit_card', 'debit_card', 'payroll', 'other'));

-- fiado recebido em dinheiro entra na gaveta como reforço
ALTER TABLE cash_movements DROP CONSTRAINT IF EXISTS cash_movements_category_check;
ALTER TABLE cash_movements ADD CONSTRAINT cash_movements_category_check
  CHECK (category IN ('courier', 'waiter', 'supplier', 'expense', 'owner', 'change', 'tab', 'other'));
