-- Oxe TV: o vídeo da loja passa com som (a loja pode desligar no painel)
ALTER TABLE tv_settings ADD COLUMN video_sound boolean NOT NULL DEFAULT true;
