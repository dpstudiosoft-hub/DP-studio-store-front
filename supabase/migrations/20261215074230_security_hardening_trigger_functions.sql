-- Harden trigger helper: it references no unqualified relations.
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

-- This is a trigger-only SECURITY DEFINER function. Prevent direct RPC execution.
REVOKE EXECUTE ON FUNCTION public.sync_order_tracking_from_orders() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.sync_order_tracking_from_orders() FROM anon, authenticated;

-- Keep the trigger helper non-executable by API roles; triggers continue to invoke it.
REVOKE EXECUTE ON FUNCTION public.touch_updated_at() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.touch_updated_at() FROM anon, authenticated;
