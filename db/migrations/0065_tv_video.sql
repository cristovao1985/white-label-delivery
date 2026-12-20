-- Oxe TV: vídeo da loja (um por loja). O arquivo fica no servidor de arquivos, fora do banco;
-- aqui só o caminho dele.
ALTER TABLE tv_slides ADD COLUMN video_file text;
ALTER TABLE tv_slides ADD COLUMN video_bytes int;

-- cada linha é uma coisa só: produto, arte ou vídeo
ALTER TABLE tv_slides DROP CONSTRAINT tv_slides_check;
ALTER TABLE tv_slides ADD CONSTRAINT tv_slides_one_kind CHECK (num_nonnulls(product_id, image, video_file) = 1);
CREATE UNIQUE INDEX tv_slides_one_video ON tv_slides (store_id) WHERE video_file IS NOT NULL;

-- Vídeo trocado, retirado ou de loja excluída: entra nesta fila e a API apaga o arquivo
-- (tenta de novo se o servidor de arquivos estiver fora do ar).
CREATE TABLE tv_video_trash (
  id          bigserial PRIMARY KEY,
  file        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, DELETE ON tv_video_trash TO app_user;

CREATE FUNCTION tv_video_to_trash() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.video_file IS NOT NULL AND (TG_OP = 'DELETE' OR NEW.video_file IS DISTINCT FROM OLD.video_file) THEN
    INSERT INTO tv_video_trash (file) VALUES (OLD.video_file);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER tv_video_trash AFTER DELETE OR UPDATE OF video_file ON tv_slides
  FOR EACH ROW EXECUTE FUNCTION tv_video_to_trash();
