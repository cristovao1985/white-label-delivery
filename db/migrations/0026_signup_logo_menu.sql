-- Solicitação de acesso: logo e o cardápio que o cliente já usa (link e plataforma), para adiantar a importação.
ALTER TABLE signup_requests
  ADD COLUMN logo_url text CHECK (char_length(logo_url) <= 1500000),
  ADD COLUMN menu_url text CHECK (char_length(menu_url) <= 500),
  ADD COLUMN menu_platform text CHECK (char_length(menu_platform) <= 40);
