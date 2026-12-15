# DP Fashion — Production-Ready Email Configuration (Resend + Supabase Auth)

This document details the production email architecture, environment configuration, Resend integration, Supabase Auth SMTP setup, and custom domain DNS records (SPF, DKIM, DMARC) for **DP Fashion**.

---

## 1. Architecture Overview
- **Transactional Emails (Orders, Invoices, Status Updates):** Dispatched server-side via Cloudflare Workers (`workers/emailService.ts`) utilizing the **Resend REST API** (`https://api.resend.com/emails`).
- **Supabase Auth Emails (Signup Confirmations, Password Resets, Magic Links):** Routed through **Supabase Auth SMTP** configured to use Resend's SMTP relay.
- **Security:** `RESEND_API_KEY` is stored strictly as a secure backend environment secret (`wrangler secret put RESEND_API_KEY` or Cloudflare Pages/Workers environment variables). It is never exposed in frontend code, browser bundles, client environment variables (`VITE_*`), or GitHub commits.

---

## 2. Environment Variables & Secret Configuration

Configure the following variables in your Cloudflare Workers deployment environment and Supabase project settings:

### Cloudflare Workers Environment (`wrangler.jsonc` / production secrets)
```json
{
  "vars": {
    "APP_URL": "https://dpfashion.com",
    "EMAIL_FROM": "orders@dpfashion.com",
    "ADMIN_ALERT_EMAIL": "admin@dpfashion.com"
  }
}
```
* **`RESEND_API_KEY`**: Set via secure CLI command (do not commit to git):
  ```bash
  npx wrangler secret put RESEND_API_KEY
  ```

---

## 3. Supabase Auth SMTP Setup (Dashboard Configuration)

To route Supabase Authentication emails (signup verification, password reset) through Resend:

1. Log in to your **Supabase Dashboard** (`app.supabase.com`).
2. Navigate to **Authentication** → **Email Templates** / **SMTP Settings**.
3. Enable **Custom SMTP** and enter Resend's SMTP credentials:
   * **SMTP Host:** `smtp.resend.com`
   * **SMTP Port:** `465` (SSL) or `587` (TLS)
   * **SMTP User:** `resend`
   * **SMTP Password:** `<YOUR_RESEND_API_KEY>`
   * **Sender Email:** `noreply@dpfashion.com` (or your verified domain sender)
   * **Sender Name:** `DP Fashion Auth`
4. Save settings and test by triggering a test password reset or signup confirmation.

---

## 4. Custom Domain DNS Configuration (SPF, DKIM, DMARC)

When using `dpfashion.com` as your custom domain with Resend, configure the following DNS records in your domain registrar (Cloudflare DNS, Namecheap, GoDaddy, etc.) for high deliverability and zero spam flagging:

### 1. SPF (Sender Policy Framework) Record
* **Type:** `TXT`
* **Name / Host:** `@` (or root domain)
* **Value:** `v=spf1 include:amazonses.com ~all` (or Resend's designated SPF include value provided in your Resend dashboard).

### 2. DKIM (DomainKeys Identified Mail) Records
Resend provides unique CNAME records for DKIM signing when you add your domain in the Resend dashboard. Typically 3 CNAME records:
* **Type:** `CNAME`
* **Name:** `resend._domainkey.dpfashion.com` → **Value:** `resend._domainkey.resend.com`
* **Type:** `CNAME`
* **Name:** `rs1._domainkey.dpfashion.com` → **Value:** `rs1.dkim.resend.com`
* **Type:** `CNAME`
* **Name:** `rs2._domainkey.dpfashion.com` → **Value:** `rs2.dkim.resend.com`

### 3. DMARC (Domain-based Message Authentication, Reporting, and Conformance) Record
* **Type:** `TXT`
* **Name / Host:** `_dmarc.dpfashion.com`
* **Value:** `v=DMARC1; p=reject; sp=reject; rua=mailto:dmarc-reports@dpfashion.com; pct=100`

---

## 5. Separation of Auth & Transactional Emails
* **Auth Emails:** Handled entirely by Supabase Auth engine using Resend SMTP.
* **Transactional Emails (`workers/emailService.ts`):** Handled by Cloudflare Workers via Resend REST API (`POST https://api.resend.com/emails`) for:
  - Order Received (`order_placed`)
  - Payment Confirmed (`payment_confirmed`)
  - Order Confirmed (`order_confirmed`)
  - Order Shipped (`order_shipped`)
  - Order Delivered (`order_delivered`)
  - Order Cancelled (`order_cancelled`)
