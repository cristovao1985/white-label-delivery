-- Login pelo WhatsApp: o usuário pode entrar com o número (só dígitos, com o 55 do Brasil)
-- e o e-mail passa a ser opcional (cliente que não tem e-mail). Precisa ter pelo menos um dos dois.
ALTER TABLE users ADD COLUMN phone text CHECK (phone ~ '^[0-9]{12,13}$');
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_login_check CHECK (email IS NOT NULL OR phone IS NOT NULL);
CREATE UNIQUE INDEX users_tenant_phone_key ON users (tenant_id, phone) WHERE phone IS NOT NULL;

-- cliente sem e-mail também fica no histórico de solicitações
ALTER TABLE signup_requests ALTER COLUMN email DROP NOT NULL;

-- segmento digitado livremente (até 60 letras)
ALTER TABLE signup_requests DROP CONSTRAINT IF EXISTS signup_requests_segment_check;
ALTER TABLE signup_requests ADD CONSTRAINT signup_requests_segment_check CHECK (char_length(segment) <= 60);

-- clientes que já existem: o dono passa a entrar também pelo WhatsApp informado no cadastro
WITH owner AS (
  SELECT DISTINCT ON (u.tenant_id) u.id, u.tenant_id
  FROM users u
  WHERE u.role = 'owner' AND u.is_active
  ORDER BY u.tenant_id, u.created_at
), phone AS (
  SELECT DISTINCT ON (r.tenant_id) r.tenant_id, regexp_replace(r.phone, '[^0-9]', '', 'g') AS digits
  FROM signup_requests r
  WHERE r.tenant_id IS NOT NULL
  ORDER BY r.tenant_id, r.created_at DESC
)
UPDATE users u
SET phone = CASE WHEN length(p.digits) IN (10, 11) THEN '55' || p.digits ELSE p.digits END
FROM owner o
JOIN phone p ON p.tenant_id = o.tenant_id
WHERE u.id = o.id
  AND u.phone IS NULL
  AND (length(p.digits) IN (10, 11) OR (length(p.digits) IN (12, 13) AND p.digits LIKE '55%'));
