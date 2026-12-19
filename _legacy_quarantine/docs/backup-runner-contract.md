# DP Fashion — External Backup & R2 Offsite Runner Contract

**Scope:** Phase 4 governance deliverable aligned with `DP-FASHION-EXECUTION-MASTER-v1.4.md` (Architecture Freeze v1.4).  
**Rule:** Synchronous multi-megabyte ZIP archive creation or full-database dump bundling inside Cloudflare Workers is **prohibited** due to Worker CPU, subrequest, and memory ceiling constraints. All scheduled and on-demand backups execute through an external CLI or scheduled GitHub Actions / container runner.

---

## 1. Architecture & Execution Topology

```text
[Scheduled Cron / Manual Operator Dispatch (GitHub Actions / CLI)]
   ├──► 1. Supabase PostgreSQL Logical Dump (`pg_dump --format=custom --no-owner`)
   ├──► 2. Supabase Storage Inventory & Changed Object Sync (`fuglu-media` + private buckets)
   ├──► 3. SHA-256 Checksum & Envelope Encryption (AES-256-GCM / age)
   └──► 4. Offsite Upload via S3-Compatible API ──► Cloudflare R2 Private Bucket (`dp-fashion-backups`)
```

---

## 2. Required Secrets & Environment Variables (Runner Only — Never in Client or Public Repo)

| Variable | Storage Location | Purpose |
|---|---|---|
| `SUPABASE_DB_URL` | GitHub Actions / Runner Secret | Direct Postgres connection string (`postgres://...`) for `pg_dump` |
| `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` | GitHub Actions / Runner Secret | Authenticated Storage object listing & sync for media buckets |
| `R2_ACCOUNT_ID` | Runner Secret | Cloudflare account ID hosting the private R2 bucket |
| `R2_BUCKET_NAME` | Runner Config (`dp-fashion-backups`) | Private R2 bucket (no public `r2.dev` or custom public domain) |
| `R2_ACCESS_KEY_ID` & `R2_SECRET_ACCESS_KEY` | Runner Secret | Scoped R2 Object Read/Write S3 token |
| `BACKUP_ENCRYPTION_PASSPHRASE` | Runner Secret / Vault | Symmetric passphrase or `age` public key for encrypting dump artifacts before upload |

---

## 3. Backup Artifact Layout & Manifest Schema

Each run writes under a deterministic UTC prefix in Cloudflare R2:

```text
s3://dp-fashion-backups/
  └── YYYY-MM-DDTHH-MM-SSZ/
        ├── db-tyeebvrgypbjcuivyezz.dump.enc
        ├── storage-sync/
        │     └── ... (mirrored media files)
        └── manifest.json
```

### `manifest.json` Contract
```json
{
  "schemaVersion": "1.0",
  "project": "dp-fashion",
  "supabaseProjectRef": "tyeebvrgypbjcuivyezz",
  "timestampUtc": "2026-12-18T02:00:00Z",
  "gitCommit": "<sha>",
  "databaseDump": {
    "filename": "db-tyeebvrgypbjcuivyezz.dump.enc",
    "format": "pg_dump_custom_aes256",
    "sha256": "<hex>",
    "bytes": 0
  },
  "storageSync": {
    "buckets": ["fuglu-media"],
    "objectCount": 0,
    "totalBytes": 0
  },
  "retentionPolicy": {
    "dailyDays": 30,
    "weeklyWeeks": 12
  }
}
```

---

## 4. Reference CLI / Runner Sequence

```bash
set -euo pipefail
STAMP="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
WORKDIR="/tmp/dp-backup-${STAMP}"
mkdir -p "${WORKDIR}"

# 1. Logical Postgres dump (authoritative database)
pg_dump --format=custom --no-owner --no-privileges --file="${WORKDIR}/db.dump" "${SUPABASE_DB_URL}"

# 2. Encrypt before network upload
openssl enc -aes-256-cbc -pbkdf2 -salt \
  -in "${WORKDIR}/db.dump" \
  -out "${WORKDIR}/db-tyeebvrgypbjcuivyezz.dump.enc" \
  -pass env:BACKUP_ENCRYPTION_PASSPHRASE
rm -f "${WORKDIR}/db.dump"

# 3. Checksum & upload to private R2 endpoint
sha256sum "${WORKDIR}/db-tyeebvrgypbjcuivyezz.dump.enc" > "${WORKDIR}/SHA256SUMS"
aws s3 cp "${WORKDIR}/" "s3://${R2_BUCKET_NAME}/${STAMP}/" \
  --recursive \
  --endpoint-url "https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

rm -rf "${WORKDIR}"
```

---

## 5. Monthly Non-Production Restore Drill Checklist

1. Download the latest encrypted dump and `SHA256SUMS` from `s3://dp-fashion-backups/<stamp>/` and verify `sha256sum -c`.
2. Decrypt into an isolated temporary file and restore into a **disposable staging Postgres instance** (`pg_restore --clean --if-exists --no-owner`). Never run restore drills directly against production (`tyeebvrgypbjcuivyezz`).
3. Verify row counts across `categories`, `products`, `product_stock`, `orders`, `customers`, `promo_codes`, `admin_users`, and `site_settings`.
4. Confirm RLS policies (`001`–`009`) and trigger functions (`place_order_atomic`, `initialize_first_super_admin`, etc.) remain intact.
5. Record drill date, RPO/RTO timings, and pass/fail status in ops log.
