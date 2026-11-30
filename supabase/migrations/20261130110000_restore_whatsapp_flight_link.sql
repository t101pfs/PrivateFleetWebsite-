-- 20261020120000 (fixing a real phone-whitespace bug) accidentally dropped
-- the flight_id field from this trigger's payload when it rewrote the
-- function - it was added one migration earlier (20261004120000) so
-- WhatsApp messages could carry a clickable link to the flight. Since
-- then every WhatsApp notification has silently lost its link (the Edge
-- Function only appends one when flight_id is present in the payload).
-- Restoring it, keeping the phone-normalization fix.
CREATE OR REPLACE FUNCTION public.notify_whatsapp_on_notification_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  recipient_phone text;
  webhook_secret text;
BEGIN
  IF NEW.type = 'chat_message' THEN
    RETURN NEW;
  END IF;

  SELECT regexp_replace(phone_number, '\s+', '', 'g') INTO recipient_phone
  FROM public.profiles WHERE user_id = NEW.user_id;
  IF recipient_phone IS NULL OR recipient_phone = '' THEN
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO webhook_secret
  FROM vault.decrypted_secrets WHERE name = 'notifications_webhook_secret';
  IF webhook_secret IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := 'https://qipvpijztuqeacfayumd.functions.supabase.co/send-notification-whatsapp',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', webhook_secret
    ),
    body := jsonb_build_object(
      'to', recipient_phone,
      'title', NEW.title,
      'message', NEW.message,
      'flight_id', NEW.flight_id
    )
  );

  RETURN NEW;
END;
$function$;
