-- Flight Briefing only ever unlocked for Operations once status_sales hit
-- 'confirmed' - which itself requires BOTH contracts signed through the
-- full in-app flow (enforced by the flight_confirmation_requires_contracts
-- trigger, 2026-09-22). Deliberately not bypassing that trigger here - it
-- exists to stop the flight being marked legally/financially Confirmed
-- (which also converts the lead to a client) without both contracts
-- actually done. Flight Briefing itself (handling agents, times, permits)
-- carries none of that weight - it's pure operational prep Ops needs to
-- start on as soon as a Super Admin can personally vouch the contract is
-- genuinely signed (e.g. it came back by email/WhatsApp and just hasn't
-- been run through the upload flow yet), without waiting on the rest of
-- the paperwork chain. A separate, narrow override column for exactly that,
-- instead of touching status_sales or faking contract-signed timestamps.
ALTER TABLE public.flight_requests
  ADD COLUMN IF NOT EXISTS briefing_unlocked_at timestamptz,
  ADD COLUMN IF NOT EXISTS briefing_unlocked_by uuid REFERENCES auth.users(id);
