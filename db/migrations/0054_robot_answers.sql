-- Robô do WhatsApp: perguntas de toque no lugar de escrever instruções.
-- Guarda { pergunta: { v: opção, d: detalhe } }; as frases para a I.A. são montadas na API.
ALTER TABLE whatsapp_settings ADD COLUMN answers jsonb NOT NULL DEFAULT '{}';
