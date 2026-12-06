# راه‌اندازی فروشگاه مشترک Inventro

ویندوز، آیفون و اندروید از یک آدرس HTTPS و یک پایگاه داده استفاده می‌کنند. مدیر از همان آدرس وارد پنل می‌شود. مشتری با مسیر `/#shop` فروشگاه را باز می‌کند. پرداخت در این نسخه شبیه‌سازی‌شده است.

## آماده‌کردن آدرس و سرور

برای بک‌اند Python/Flask در Hostinger، یک VPS لینوکسی با Docker و Docker Compose لازم است. یک دامنه یا زیردامنه را انتخاب کن و رکورد DNS آن را به IP سرور وصل کن. پورت‌های ۸۰ و ۴۴۳ باید به این سرور برسند. اگر روی VPS وب‌سایت دیگری از این پورت‌ها استفاده می‌کند، پروکسی همان سرور باید برای دامنهٔ جدید تنظیم شود. دستورهای زیر برای VPS اختصاص‌یافته به Inventro هستند. [پشتیبانی Flask در Hostinger](https://www.hostinger.com/support/which-programming-languages-and-frameworks-are-supported-at-hostinger/) · [اتصال دامنه به VPS](https://www.hostinger.com/support/1583227-how-to-point-a-domain-to-your-vps-at-hostinger/)

## اولین اجرا

فایل `Inventro-Hostinger.zip` را روی سرور در یک پوشهٔ اختصاصی استخراج کن. از درون پوشهٔ استخراج‌شده اجرا کن.

```sh
cd deployment
cp .env.example .env
nano .env
```

به‌جای `shop.example.com` نام واقعی دامنه را بدون `https://` و بدون اسلش وارد کن. سپس در همان پوشه اجرا کن.

```sh
docker compose build app
docker compose run --rm --no-deps app python accounts.py admin
docker compose up -d
docker compose ps
```

فرمان دوم نام، ایمیل و رمز مدیر را در ترمینال می‌پرسد. برای ساخت حساب کارمند، از `docker compose exec app python accounts.py staff` استفاده کن. مشتریان می‌توانند از خود فروشگاه ثبت‌نام کنند. پایگاه دادهٔ جدید از ابتدا خالی است؛ مدیر می‌تواند از پنل، دسته‌بندی و محصولات را وارد کند.

پس از آماده‌شدن DNS، پراکسی Caddy گواهی HTTPS را درخواست و تمدید می‌کند. برای بررسی، مسیر `/api/health` روی دامنه باید پاسخ `{"status":"ok"}` بدهد. سپس با حساب مدیر وارد شو و با دو دستگاه بررسی کن که سفارش مشتری در پنل همان فروشگاه ظاهر می‌شود. [راهنمای HTTPS در Caddy](https://caddyserver.com/docs/automatic-https)

## نصب روی دستگاه کاربران

- **ویندوز ۱۰ و ۱۱ با پردازندهٔ x64** — نصب‌کنندهٔ نسخهٔ ۲ فروشگاه آفلاین را همراه موتور نمایش و پایگاه داده روی رایانه نصب می‌کند. برای خرید در فروشگاه مشترک، کاربر نشانی HTTPS سرور را در مرورگر باز می‌کند.
- **اندروید** — کاربر `/#shop/install` را در Chrome باز می‌کند و از گزینهٔ نصب برنامه یا افزودن به صفحهٔ اصلی استفاده می‌کند. [راهنمای Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)
- **آیفون** — کاربر `/#shop/install` را در Safari باز می‌کند. از منوی اشتراک‌گذاری، **Add to Home Screen** را انتخاب می‌کند، اگر **Open as Web App** نمایش داده شد آن را فعال می‌کند و **Add** را می‌زند. [راهنمای Apple](https://support.apple.com/guide/iphone/turn-a-website-into-an-app-iphea86e5236/ios)

برای ارائهٔ مستقل روی دستگاه، مسیر `/demo/` را باز کن و راهنمای `UNIVERSITY-FA.md` را ببین. نسخهٔ نمایشی سفارش و موجودی خودش را روی دستگاه ذخیره می‌کند. عملیات فروشگاه مشترک به اتصال به سرور نیاز دارد.

## نگهداری داده و به‌روزرسانی

Compose پایگاه داده را در حجم دائمی `inventro_store` نگه می‌دارد. برای تهیهٔ نسخهٔ پشتیبان سازگار از SQLite، از پوشهٔ `deployment` فرمان زیر را اجرا کن و فایل خروجی را خارج از VPS نیز نگه دار.

```sh
docker compose exec -T app python -c "import sqlite3; a=sqlite3.connect('/data/store.db'); b=sqlite3.connect('/tmp/inventro-backup.db'); a.backup(b); b.close(); a.close()"
docker compose cp app:/tmp/inventro-backup.db ./inventro-backup.db
```

برای به‌روزرسانی، فایل‌های بستهٔ جدید را در همان محل قرار بده و فایل `.env` و حجم‌های داده را حفظ کن. سپس از پوشهٔ `deployment` دستور `docker compose up -d --build` را اجرا کن. فرمان `docker compose down -v` حجم‌های داده را حذف می‌کند.

GitHub جای نگهداری کد و نسخه‌هاست. GitHub Pages فایل‌های استاتیک را ارائه می‌دهد؛ بک‌اند Flask و پایگاه دادهٔ این فروشگاه به سرور اجرایی نیاز دارند. [راهنمای GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
