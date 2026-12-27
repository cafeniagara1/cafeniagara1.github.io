# مقهى Niagara — مكناس (زنقة الزيتون)

موقع رسمي عصري، متجاوب، وثنائي اللغة (`AR / FR`) لمقهى **Niagara** في مكناس، مربوط بـ **واتساب** و**Supabase**.

## المزايا
- **واجهة ثنائية اللغة (`AR / FR`)** مع دعم `RTL / LTR` والوضع النهاري والمسائي (`Dark Mode`).
- **قائمة طلبات وتخصيص كامل** (الحجم، نوع الحليب، مستوى السكر، الإضافات، الملاحظات).
- **ربط الطلبات بـ Supabase + واتساب (`0657209613`):** يتم حفظ الطلب أولاً في جدول `orders` عبر `submitOrderWithWhatsapp` ثم فتح رابط واتساب في `finally` دائماً حتى في حالة خطأ شبكة.
- **بطاقة الوفاء (`Carte de fidélité` — 6 قهوات = 1 مجاناً):** دوائر `1–6` للقراءة فقط، مع التحقق برقم الهاتف عبر `fetchCustomerLoyaltyCard`.
- **لوحة تحكم الإدارة (`admin.html`):** محمية بـ `supabase.auth.signInWithPassword` مع Realtime على `orders` (تنبيه صوتي وبصري) و`loyalty_cards` (`+1 ختم` و`صرف مجاني (-1)`).

## الملفات الرئيسية
- `index.html`: الموقع الرئيسي للزبائن.
- `admin.html`: لوحة تحكم الإدارة.
- `supabase-config.js`: الإعدادات العامة (المفتاح القابل للنشر فقط — بدون `service_role`).
- `niagara-supabase.js`: وحدة ESM للربط مع `@supabase/supabase-js@2`.
- `assets/`: صور المقهى والمشروبات.
- `.nojekyll`: نشر مباشر على GitHub Pages.

## ملاحظة Supabase (RLS)
إذا ظهر الخطأ `42501 permission denied` على الموقع العام، تأكد في لوحة **Supabase → SQL Editor** من تفعيل الصلاحيات التالية:
- السماح لدور `anon` بـ `INSERT` على `public.orders` فقط (دون `SELECT` أو `UPDATE` لحماية بيانات الزبائن).
- إنشاء دالة `SECURITY DEFINER` مثل `get_loyalty_card_by_phone(p_phone text)` ومنح `EXECUTE` لـ `anon` لقراءة بطاقة واحدة برقم الهاتف فقط (أو سياسة `SELECT` محددة).
- السماح لدور `authenticated` (المشرف المسجّل دخوله) بـ `SELECT/UPDATE` على `public.orders` و`SELECT/INSERT/UPDATE` على `public.loyalty_cards`.
- تفعيل **Realtime** على جدولي `public.orders` و`public.loyalty_cards`.

## التواصل
- **العنوان:** زنقة الزيتون (`Rue Zitoun / VCCQ+Q58`)، مكناس، المغرب
- **خرائط Google:** https://maps.app.goo.gl/Edi6RkpY1WzSz31a8?g_st=ac
- **الهاتف / واتساب:** `0657209613` (`+212 6 57 20 96 13`)
