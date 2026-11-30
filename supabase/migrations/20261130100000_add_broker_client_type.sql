-- New client/lead category: individual brokers. Unlike B-B/B-G/B-C they
-- have no company or separate contact person - just a name, a phone number,
-- and an optional email - but they still need to be classified the same
-- way the other three categories are.
--
-- Finds each CHECK constraint by inspecting the catalog instead of
-- assuming its name, since one of the two was declared inline on the
-- column (ADD COLUMN ... CHECK (...)) and Postgres's auto-generated name
-- for that isn't worth guessing wrong. The loop variable is named
-- con_rec (not con) - naming it the same as the "con" table alias inside
-- its own query confuses PL/pgSQL into resolving con.conname against the
-- not-yet-assigned loop record instead of the SQL alias.
DO $$
DECLARE
  con_rec record;
BEGIN
  FOR con_rec IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
    WHERE rel.relname = 'clients' AND att.attname = 'client_type' AND con.contype = 'c'
  LOOP
    EXECUTE format('ALTER TABLE public.clients DROP CONSTRAINT %I', con_rec.conname);
  END LOOP;
END $$;

ALTER TABLE public.clients ADD CONSTRAINT clients_type_check
  CHECK (client_type IN ('B-B', 'B-G', 'B-C', 'Broker'));

DO $$
DECLARE
  con_rec record;
BEGIN
  FOR con_rec IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
    WHERE rel.relname = 'leads' AND att.attname = 'lead_type' AND con.contype = 'c'
  LOOP
    EXECUTE format('ALTER TABLE public.leads DROP CONSTRAINT %I', con_rec.conname);
  END LOOP;
END $$;

ALTER TABLE public.leads ADD CONSTRAINT leads_lead_type_check
  CHECK (lead_type IN ('B-B', 'B-G', 'B-C', 'Broker'));
