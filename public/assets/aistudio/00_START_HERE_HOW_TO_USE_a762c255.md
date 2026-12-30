# FOR DP STUDIO ONLY — Exact Parity Execution Pack (Start Here)

> **Purpose:** Replace the single giant 156 KB prose document with a **strict, phase-by-phase, zero-guesswork parity pack** verified directly against the live reference codebase (**22 SQL migrations · 20 tables · 1 view · 18 SQL functions · 4 triggers · 2 buckets · 13 Admin tabs · 8 inline upload previews · 170/170 passing tests**).

---

## কেন এই ফোল্ডারটা এভাবে বানানো হলো?

আগের ১৫৬ KB-এর একটা বড় ডকুমেন্ট একবারে AI Studio-কে দিলে সে অনেক ছোটখাটো গুরুত্বপূর্ণ জিনিস (টেবিলের অ্যালাইনমেন্ট, সিমেট্রি, ফাঁকা জায়গার ফিক্স, আপলোড প্রিভিউ থাম্বনেইল, অপ্রয়োজনীয় নাম্বারিং বাদ দেওয়া, ছোট বাগফিক্স) মিস করে ফেলত।

**এই ফোল্ডারে প্রতিটা কাজ ছোট ছোট আলাদা ফাইলে ভাগ করা আছে।** আপনি **একবারে মাত্র একটা ফাইল** DP Studio-র AI Studio-কে দেবেন, নিচের Ready Prompt-টা কপি-পেস্ট করবেন, আর ওই ধাপের **PASS/FAIL চেকলিস্ট** মিলে গেলে পরের ফাইলে যাবেন।

---

## THE GOLDEN RULE (সব ফাইলের জন্য বাধ্যতামূলক)

**DP Studio-তে শুধু এই ৩টা জিনিস DP Studio-র নিজের থাকবে:**
1. **Brand Identity:** নাম (`DP Studio`), লোগো, ডোমেইন, ফোন/ইমেইল/সোশ্যাল লিংক, নিজের ছবি।
2. **Design Philosophy:** DP Studio-র নিজের **Layout, Visual Aesthetic, Color Palette এবং Font feel** (অন্য কোনো স্টোরের কালার বা ভিজ্যুয়াল লুক কপি করা **নিষেধ**)।
3. **Single Product Category:** এখানে **১টা ক্যাটাগরি** থাকবে (৩টা নয়)। কোনো অপ্রাসঙ্গিক মাল্টি-ক্যাটাগরি হার্ডকোডিং বা অপ্রয়োজনীয় সাইজ/গার্মেন্ট/কসমেটিক টেক্সট থাকবে না।

**বাকি সবকিছু — ১০০% হুবহু সেইম হবে:**
- Database schema, 22 migrations, exact table/column names, RPCs, triggers, RLS, storage buckets
- Backend Worker APIs, auth cache, login speed fix, caching (`ETag`/`304`), security, Turnstile, privacy `404` boundary, bounded alert retries
- UI structure, **symmetrical product card**, **zero numbering prefixes**, **floating rounded header**, **symmetrical bottom FABs**, **mobile clearance (`pb-28 sm:pb-16`)**, **table alignment (`tabular-nums`)**, **Bengali `letter-spacing: 0`**, **overscroll glow**, **two-layer toasts**
- All **13 Admin tabs**, **8 inline `AdminUploadThumb` upload previews**, progressive catalog flow, delete confirmation modal, risk flags, glowing `Review & Action` tab
- Post-delivery COD **Settlement (`Payment Received`)** & **Return to Sender** lifecycle, auto-yellow risk flags, daily KPIs, History toggle
- **Dual-AI** separation, visible **`8B → 70B → Gemini`** failover, **isolated 15-message memory**, server-enforced `read_only` / scope permissions, **mandatory two-button confirmation gate**, `23505` slug safety, JSON truncation repair
- All **bugfixes** (React `#31`, React `#310`, `42804`, password popup, mic `Permissions-Policy`, clear-key badge, empty-state guardrails, stale `promoPageId` fallback)

---

## EXACT EXECUTION ORDER (একবারে মাত্র ১টা ফাইল দিন!)

| ধাপ | যে ফাইলটা দেবেন | কাজ |
| :---: | :--- | :--- |
| **1** | `01_PHASE_DATABASE_AND_MIGRATIONS.md` | ২২টা SQL migration, ২০টা table, ১৮টা RPC, view, triggers ও storage buckets হুবহু সেটআপ |
| **2** | `02_PHASE_BACKEND_SECURITY_AND_API.md` | Worker API, ইনস্ট্যান্ট অ্যাডমিন লগইন, `ETag`/`304`, সিকিউরিটি, প্রাইভেসি `404`, retry ও latency gates |
| **3** | `03_PHASE_STOREFRONT_UI_SYMMETRY_AND_SPACING.md` | সিমেট্রিক্যাল কার্ড, টেবিল অ্যালাইনমেন্ট, ফাঁকা স্পেসিং, ফ্লোটিং হেডার/FAB, জিরো নাম্বারিং, ১-ক্যাটাগরি মানানসই করা, বাংলা ফন্ট ও স্ক্রল গ্লো |
| **4** | `04_PHASE_ADMIN_CMS_ALL_13_TABS_AND_PREVIEWS.md` | সব ১৩টা অ্যাডমিন ট্যাব, **৮টা আপলোড প্রিভিউ থাম্বনেইল**, CMS বক্স, ক্যাটালগ ফ্লো, Risk/Review ট্যাব ও টোস্ট |
| **5** | `05_PHASE_ORDER_LIFECYCLE_SETTLEMENT_AND_RISK.md` | ৭-স্টেট অর্ডার ফ্লো, `Payment Received`, `Return to Sender`, Daily KPI, History টগল, অটো-হলুদ ঝুঁকি ফ্ল্যাগ |
| **6** | `06_PHASE_DUAL_AI_MEMORY_APPROVAL_AND_RELIABILITY.md` | Dual-AI (`8B→70B→Gemini`), ১৫-মেসেজ আইসোলেটেড মেমোরি, Read-Only `403`, ২-বাটন অনুমোদন গেট, `23505` slug সেফটি |
| **7** | `07_EXACT_REFERENCE_SNIPPETS_AND_FIX_INDEX.md` | ক্রিটিক্যাল কম্পোনেন্ট/CSS/হেল্পার স্নিপেট + ১৪টা Symptom→Fix রেফারেন্স |
| **8** | `08_FINAL_ACCEPTANCE_AUDIT_AND_ZERO_LEAK_CHECK.md` | চূড়ান্ত PASS/FAIL অডিট, পুরনো নাম্বার/অন্য ব্র্যান্ডের লিক চেক, বিল্ড + লিন্ট + টেস্ট ভেরিফিকেশন |

---

## প্রতিটা ধাপে ব্যবহার করার Master Prompt

যখনই আপনি একটি ফাইল দেবেন, নিচের কথাগুলো কপি করে সাথে পেস্ট করুন (শুধু ফাইলের নাম বদলান):

```text
Attached is ONE phase specification file: <FILE_NAME>.

STRICT EXECUTION RULES:
1. Keep DP Studio's OWN design philosophy (layout aesthetic, color palette, typography feel, logo, domain, brand copy) and SINGLE product category. Do NOT copy another brand's colors, name, logo, or 3-category hardcoding.
2. Implement 100% of EVERY structural, functional, spacing, alignment, symmetry, preview-thumbnail, zero-numbering, database, API, security, and bugfix requirement listed in this file. Do NOT skip small items.
3. Do NOT invent extra numbering prefixes (01, 1A, Step 1, V1, etc.), extra placeholder text, or unrequested changes.
4. Before finishing, run build, TypeScript lint (`tsc --noEmit`), and tests.
5. In your final reply, return a short PASS / FAIL table listing EVERY item in the file's Verification Checklist with the exact file path where it is implemented. Never reply with a vague "Done".
```

---

## Important Note Before Starting Phase 1
- **Backup/Git checkpoint:** DP Studio রেপোতে কাজ শুরুর আগে একবার commit/snapshot রেখে নিন।
- **Never skip a checklist item:** কোনো ধাপে একটা আইটেমও `FAIL` বা `PARTIAL` থাকলে পরের ধাপে যাবেন না — আগে সেটা `PASS` করান।
