-- Categorias em grade para todas as lojas: as novas já nascem assim e as que existem passam para ela.
-- Roda uma vez só: quem voltar para a lista em Identidade visual continua na lista.
ALTER TABLE tenant_branding ALTER COLUMN menu_layout SET DEFAULT 'grid';
UPDATE tenant_branding SET menu_layout = 'grid' WHERE menu_layout <> 'grid';
