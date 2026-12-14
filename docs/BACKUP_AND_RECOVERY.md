# Backup and Recovery Guide

## 1. Automated Database Backups
- Enable **Supabase Point-in-Time Recovery (PITR)** and daily automated PostgreSQL backups on your production project.
- Schedule weekly logical backups for immutable financial tables (`bills`, `bill_items`, `payments`, `payment_events`, `refunds`, `audit_logs`):
  ```bash
  pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner -f "aurum_backup_$(date +%F).dump"
  ```

## 2. Storage Media Backup
- Regularly sync the `menu-media` Supabase Storage bucket to cold object storage so dish photography is preserved independently.

## 3. Recovery Verification Drill
1. Restore a dump into a staging database:
   ```bash
   pg_restore --dbname="$STAGING_DB_URL" --clean --if-exists aurum_backup_YYYY-MM-DD.dump
   ```
2. Verify row counts on `bills`, `payments`, and `audit_logs`, and test invoice immutability triggers (`guard_immutable_bill`).
3. Rotate `QR_TOKEN_HMAC_SECRET` and active `qr_tokens` if any table security incident occurs.
