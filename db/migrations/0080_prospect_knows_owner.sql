-- Prospecção: o super admin conhece o dono (a loja vai para o topo da lista).
ALTER TABLE prospects ADD COLUMN knows_owner boolean NOT NULL DEFAULT false;
