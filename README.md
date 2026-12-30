# هم‌آهنگ — فضای موسیقی گروهی

سایت کامل با بک‌اند واقعی: Node.js + Express + SQLite + WebSocket، آپلود فایل روی دیسک، احراز هویت با نشست سرور و پخش زنده هم‌زمان بین چند کاربر و چند دستگاه.

## اجرا

```bash
npm install
npm start
```

سپس `http://localhost:8080` را باز کن.

- پورت پیش‌فرض: `8080` (قابل تغییر با متغیر محیطی `PORT`).
- محل ذخیره‌سازی داده‌ها و فایل‌های آپلودی: پوشه `data/` (با `DATA_DIR` قابل تغییر است). در اولین اجرا، داده‌های نمایشی ساخته می‌شوند.
- حساب‌های نمایشی: `nova`، `arman`، `sara` — رمز همه: `demo123`.
- در محیط Docker (مثل پیش‌نمایش FreeMilk) دیتابیس و فایل‌ها داخل کانتینر هستند و با ری‌استارت کانتینر پاک می‌شوند؛ برای استفاده دائمی پوشه `data` را روی دیسک پایدار نگه دار.

## امکانات

- **گروه‌ها**: عمومی (قابل کشف و عضویت آزاد) و خصوصی (فقط با کد/لینک دعوت)، نقش مالک/مدیر/عضو، مدیریت کانال‌ها، تنظیمات گروه، ترک و حذف گروه.
- **استیج پخش زنده**: هر عضو می‌تواند میزبان شود؛ بقیه هم‌زمان و هماهنگ با میزبان گوش می‌دهند، واکنش شناور می‌فرستند و در استیج حاضرند.
- **کتابخانه آهنگ‌های گروه**: افزودن با لینک یا آپلود فایل صوتی (تا ۲۵ مگابایت)، ویرایش، حذف، جستجو، مرتب‌سازی و علاقه‌مندی.
- **پلیر کامل**: پخش/توقف، قبلی/بعدی، جابه‌جایی زمان، صدا و بی‌صدا، تصادفی، تکرار، سرعت و صف پخش.
- **چت زنده**: ری‌اکشن، پاسخ، ویرایش، حذف، سنجاق، منشن، نشانگر تایپ و ارسال تصویر.
- **حساب کاربری**: نام کاربری یکتا، رمز عبور هش‌شده (scrypt)، پروفایل، وضعیت و تغییر رمز.

## ساختار پروژه

```
index.html          صفحه اصلی (لایه نمایش)
css/styles.css      استایل‌ها
js/db.js            کلاینت API + کش محلی + سوکت
js/player.js        موتور پخش شخصی و زنده
js/ui-*.js          رابط کاربری (پوسته، چت، کتابخانه، استیج)
js/main.js          راه‌اندازی و مسیریابی
server/index.js     سرور HTTP، مسیرهای API، WebSocket، فایل‌ها و media
server/store.js     لایه داده SQLite و منطق برنامه
server/zip.js       سازنده zip برای خروجی سورس
Dockerfile          اجرای سرور در کانتینر
```

## API (خلاصه)

احراز هویت با کوکی HttpOnly (`hh_session`). همه مسیرهای زیر `/api` به ورود نیاز دارند (به‌جز `auth/*`، `health` و `source.zip`).

| متد | مسیر | کار |
| --- | --- | --- |
| POST | `/api/auth/register` | ساخت حساب و ورود |
| POST | `/api/auth/login` | ورود |
| POST | `/api/auth/logout` | خروج |
| GET | `/api/me` | کاربر فعلی |
| PATCH | `/api/me` | ویرایش پروفایل |
| POST | `/api/me/password` | تغییر رمز |
| GET | `/api/bootstrap` | کل وضعیت کاربر (گروه‌ها، کاربران، آهنگ‌ها، خوانده‌شده‌ها، علاقه‌مندی‌ها، پخش‌های زنده) |
| GET | `/api/groups/:gid/data` | اطلاعات یک گروه (اعضا، کانال‌ها، پیام‌ها، آهنگ‌ها) |
| POST | `/api/groups` | ساخت گروه |
| PATCH/DELETE | `/api/groups/:gid` | ویرایش/حذف گروه |
| POST | `/api/groups/:gid/join` | عضویت در گروه عمومی |
| POST | `/api/groups/join` | عضویت با کد دعوت |
| POST | `/api/groups/:gid/invite/regenerate` | کد دعوت جدید |
| POST | `/api/groups/:gid/leave` | ترک گروه |
| POST | `/api/groups/:gid/channels` | ساخت کانال |
| PATCH/DELETE | `/api/groups/:gid/channels/:cid` | ویرایش/حذف کانال |
| GET/POST | `/api/channels/:cid/messages` | خواندن/ارسال پیام |
| PATCH/DELETE | `/api/channels/:cid/messages/:mid` | ویرایش/حذف پیام |
| POST | `/api/channels/:cid/messages/:mid/reactions` | واکنش |
| POST | `/api/channels/:cid/messages/:mid/pin` | سنجاق |
| POST | `/api/groups/:gid/tracks` | افزودن آهنگ |
| PATCH/DELETE | `/api/groups/:gid/tracks/:tid` | ویرایش/حذف آهنگ |
| POST | `/api/upload` | آپلود فایل (بدنه خام، نام در هدر `x-file-name`) |
| GET | `/media/:key` | پخش فایل آپلودی (با پشتیبانی Range) |
| POST | `/api/reads` | علامت‌گذاری کانال به‌عنوان خوانده‌شده |
| POST | `/api/favs` | افزودن/حذف علاقه‌مندی |
| POST/DELETE | `/api/stages/:sid/live` | شروع/به‌روزرسانی و پایان پخش زنده |
| GET | `/api/source.zip` | دانلود zip سورس پروژه |

### WebSocket (`/ws`)

اتصال با همان کوکی نشست. پیام‌های سرور: `presence`، `typing`، `event` (پیام/آهنگ/گروه/کاربر)، `live:update`، `live:end`، `live:reaction`. پیام‌های کلاینت: `presence`، `typing`، `live:update`، `live:end`، `live:reaction`، `ping`.
