-- ============================================================================
-- Migration 0004: Supabase Storage Bucket & Realtime Publication
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'menu-media',
  'menu-media',
  TRUE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/svg+xml']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public view menu media" ON storage.objects;
CREATE POLICY "Public view menu media"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'menu-media');

DROP POLICY IF EXISTS "Owner and manager upload menu media" ON storage.objects;
CREATE POLICY "Owner and manager upload menu media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'menu-media'
    AND public.has_staff_role(ARRAY['owner', 'manager'])
  );

DROP POLICY IF EXISTS "Owner and manager delete menu media" ON storage.objects;
CREATE POLICY "Owner and manager delete menu media"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'menu-media'
    AND public.has_staff_role(ARRAY['owner', 'manager'])
  );

-- Enable Realtime on operational tables
DO $$
DECLARE
  r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY[
    'orders',
    'order_items',
    'table_sessions',
    'dining_tables',
    'bills',
    'payments'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = r
    ) THEN
      EXECUTE format(
        'ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',
        r
      );
    END IF;
  END LOOP;
END;
$$;
