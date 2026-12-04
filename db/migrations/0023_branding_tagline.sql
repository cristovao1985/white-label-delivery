-- Frase curta da marca, abaixo do nome no catálogo (ex.: "Feito com carinho, para adoçar seus dias.").
ALTER TABLE tenant_branding ADD COLUMN tagline text CHECK (char_length(tagline) BETWEEN 1 AND 80);
