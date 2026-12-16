-- Allow Edge Functions using the Supabase service-role client to read setup
-- state and manage server-side staff records. Public, anon, and authenticated
-- browser roles remain excluded from owner_setup_state and invitation writes.

INSERT INTO public.owner_setup_state (singleton_key)
VALUES (TRUE)
ON CONFLICT (singleton_key) DO NOTHING;

GRANT SELECT ON TABLE public.owner_setup_state TO service_role;
GRANT ALL ON TABLE public.staff_invitations TO service_role;
GRANT ALL ON TABLE public.audit_logs TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO service_role;
