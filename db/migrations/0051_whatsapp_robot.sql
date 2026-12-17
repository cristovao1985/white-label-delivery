-- Robô do WhatsApp que responde sozinho: quem ele atende e o que a loja ensinou a ele.
-- Começa só nas conversas de teste: ninguém recebe resposta automática sem a loja escolher.

ALTER TABLE whatsapp_settings
  ADD COLUMN robot_audience text NOT NULL DEFAULT 'test' CHECK (robot_audience IN ('test', 'all')),
  ADD COLUMN test_chats     jsonb NOT NULL DEFAULT '[]',  -- [{ phone, name }], mesma regra de whatsapp_chats
  ADD COLUMN robot_name     text,
  ADD COLUMN knowledge      text NOT NULL DEFAULT '',     -- o que não está no cardápio: estacionamento, vale, prazos…
  ADD COLUMN style          text NOT NULL DEFAULT '',     -- jeito de falar e o que não fazer
  -- só um computador responde por vez (dois com o plugin aberto mandariam em dobro)
  ADD COLUMN robot_client   text,
  ADD COLUMN robot_seen_at  timestamptz;
