-- Formas de pagamento que cada loja aceita no cardápio online (e no robô do WhatsApp).
-- O padrão são as quatro que já apareciam para todo mundo: nada muda para quem não mexer.
ALTER TABLE stores ADD COLUMN payment_methods text[] NOT NULL DEFAULT '{pix,cash,credit_card,debit_card}'
  CHECK (cardinality(payment_methods) > 0 AND payment_methods <@ '{pix,cash,credit_card,debit_card,voucher}'::text[]);
-- bandeiras de vale-refeição aceitas (vazio = o cliente não escolhe a bandeira)
ALTER TABLE stores ADD COLUMN voucher_brands text[] NOT NULL DEFAULT '{}';

-- bandeira do vale que o cliente escolheu: o entregador leva a maquininha certa
ALTER TABLE orders ADD COLUMN payment_brand text CHECK (char_length(payment_brand) <= 40);

-- quem já tinha respondido ao robô que aceita vale não precisa informar de novo
UPDATE stores s
   SET payment_methods = s.payment_methods || '{voucher}'::text[],
       voucher_brands = ARRAY(
         SELECT b FROM unnest('{Alelo,Pluxee,Ticket,VR,Caju,Flash,Swile}'::text[]) b
          WHERE w.answers->'vale'->>'d' ~* ('\m' || b || '\M')
             OR (b = 'Pluxee' AND w.answers->'vale'->>'d' ~* 'sodexo'))
  FROM whatsapp_settings w
 WHERE w.store_id = s.id AND w.answers->'vale'->>'v' = 'sim';
