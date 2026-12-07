-- Aparência do cardápio (escolha da marca): lista ou categorias em grade, e os destaques no topo.
ALTER TABLE tenant_branding
  ADD COLUMN menu_layout text NOT NULL DEFAULT 'list' CHECK (menu_layout IN ('list', 'grid')),
  ADD COLUMN show_promos boolean NOT NULL DEFAULT true,
  ADD COLUMN show_popular boolean NOT NULL DEFAULT true;

-- Foto da categoria (cartão da grade). Vazio = usa a foto do primeiro produto da categoria.
ALTER TABLE categories ADD COLUMN image_url text CHECK (char_length(image_url) <= 1500000);
