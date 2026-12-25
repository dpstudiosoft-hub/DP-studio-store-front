# Hidden Features & Future Add-On Activation Guide

This document catalogs advanced or conditional storefront features that are currently hidden from the live Admin CMS UI pending additional client agreement and addon billing confirmation.

---

## 1. Storefront Layout Preset Switcher (Tab 04 · Layout & Theme)

### Overview
- **Feature Name:** Multi-Layout Storefront Switcher (`editorial`, `minimal`, `atelier`).
- **Purpose:** Allows admins to switch between distinct layout archetypes (Editorial Atelier, Minimal Gallery, and Heritage Loom) directly from the CMS.
- **Why Hidden:** Staged as a future billable addon feature until additional client sign-off and billing terms are agreed upon.

### Technical Implementation Details
- **State Property:** Stored inside `site_settings['public'].cms.layoutVersion` (type: `'editorial' | 'minimal' | 'atelier'`).
- **UI Container:** Located in `src/components/AdminPortal.tsx` under Tab **04 · Site, Logo & CMS** (sub-nav item `06 · Layout & Semantic Theme Tokens`).

---

## 2. How to Re-Enable and Activate This Feature Later

When you are ready to offer this feature to the client after confirming additional charges, follow these simple steps to restore the UI:

### Step 1 — Unhide the UI Component
Open **`src/components/AdminPortal.tsx`** and locate the hidden layout preset container around line 3600:

```tsx
{/* Layout Version Selection UI hidden per client add-on scope policy — see docs/HIDDEN_FEATURES.md */}
<div className="hidden">
  ...
</div>
```

Change `className="hidden"` to `className="space-y-4"` (or remove the wrapper `div` completely) so the 3 preset cards reappear under Tab 04.

### Step 2 — Verify and Deploy
1. Run local typecheck and tests to ensure clean compilation:
   ```bash
   npm run lint
   npm test
   npm run build
   ```
2. Deploy the updated build to Cloudflare Workers:
   ```bash
   npx wrangler deploy
   ```
