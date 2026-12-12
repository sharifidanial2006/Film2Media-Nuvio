# افزونه و پلاگین Film2Media برای Nuvio (و Stremio)

این پروژه سایت **Film2Media** (`https://www.myf2ms.top`) را به دو شکل استاندارد برای **Nuvio** آماده می‌کند:

1. **Stremio/Nuvio Add-on** (مناسب بخش **Settings → Addons** در Nuvio و Stremio) — شامل استریم‌های فیلم و سریال (دوبله فارسی، زیرنویس چسبیده و نسخه اصلی) + کاتالوگ جدیدترین فیلم‌ها و سریال‌ها + جستجو.
2. **Nuvio Native Plugin** (مناسب بخش **Settings → Plugins / Providers** در Nuvio) — اسکریپت بومی داخل پوشه [`plugin/`](plugin/) که مستقیماً روی دستگاه کاربر اجرا می‌شود و نیازی به سرور دائمی ندارد.

---

## روش ۱: اجرا روی سیستم خودتان (تست فوری روی شبکه محلی)

```bash
npm start
```

سپس داشبورد روی `http://127.0.0.1:7000/` باز می‌شود و لینک دقیق شبکه محلی (مثلاً `http://192.168.1.x:7000/manifest.json`) را برای کپی کردن در Nuvio به شما نشان می‌دهد.

- در **Nuvio → Settings → Addons**: لینک `/manifest.json` را وارد کنید.
- در **Nuvio → Settings → Plugins**: لینک `/plugin/manifest.json` را وارد کنید.

---

## روش ۲: استفاده همیشگی بدون سرور با GitHub (برای بخش Plugins در Nuvio)

1. محتوای پوشه `plugin/` (شامل `manifest.json` و `providers/film2media.js`) را در یک مخزن عمومی گیت‌هاب آپلود کنید.
2. لینک Raw فایل `manifest.json` را بردارید:
   `https://raw.githubusercontent.com/<USER>/<REPO>/main/manifest.json`
3. در **Nuvio → Settings → Plugins** اضافه کنید.

---

## روش ۳: دیپلوی دائمی Add-on روی Vercel یا Cloudflare Workers

- **Vercel:** پروژه را به Vercel وصل کنید (فایل‌های `vercel.json` و `api/index.js` آماده هستند). سپس `https://your-app.vercel.app/manifest.json` را در Nuvio وارد کنید.
- **Cloudflare Workers:** با دستور `npx wrangler deploy` (با فایل‌های `wrangler.toml` و `worker.js`) دیپلوی کنید و `https://your-worker.workers.dev/manifest.json` را در Nuvio وارد کنید.

---

## تست خودکار

```bash
npm test
```
