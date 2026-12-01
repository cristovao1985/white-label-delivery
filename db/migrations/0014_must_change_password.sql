-- Senha de primeiro acesso: o usuário precisa trocar a senha antes de usar o painel.
-- Ligado quando a plataforma define a senha (novo cliente, aprovação, "Redefinir senha").
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
