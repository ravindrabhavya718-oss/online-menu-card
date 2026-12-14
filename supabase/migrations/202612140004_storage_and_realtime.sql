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

CREATE POLICY "Public view menu media"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'menu-media');

CREATE POLICY "Owner and manager upload menu media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'menu-media'
    AND public.has_staff_role(ARRAY['owner', 'manager'])
  );

CREATE POLICY "Owner and manager delete menu media"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'menu-media'
    AND public.has_staff_role(ARRAY['owner', 'manager'])
  );

-- Enable Realtime on operational tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
ALTER PUBLICATION supabase_realtime ADD TABLE public.order_items;
ALTER PUBLICATION supabase_realtime ADD TABLE public.table_sessions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.dining_tables;
ALTER PUBLICATION supabase_realtime ADD TABLE public.bills;
ALTER PUBLICATION supabase_realtime ADD TABLE public.payments;
