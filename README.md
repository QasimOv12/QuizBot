# Tibbi Quiz — Telegram Mini App (Çoxkateqoriyalı + Admin Panel)

Bu layihə **heç bir server və ya açıq kompüter tələb etməyən**, **\$0/ay pulsuz** Telegram Quiz Mini App-dir.

- **Pulmonologiya**: bütün **423 sual** (1–422, o cümlədən `252a` və `252b`), **73 izah**, **3 çoxcavablı** (`67`, `122`, `210`), **3 xüsusi** (`92`, `260`, `265`).
- **Ftiziatriya**: bütün **1,096 sual** — **1,046 test sualı** (Bölmə 1–10 + Kliniki hallar) və **50 kliniki məsələ alt-sualı** (`Məsələ 1–10`, 3 variantlı).
- **Hər imtahanda təkrarsız və qarışdırılmış cavablar**:
  - Bir imtahan sessiyası daxilində hər sual yalnız **1 dəfə** düşür (`ID` və eyni sual mətninə görə təkrar filtri).
  - Cavab variantlarının yeri (`A/B/C/D/E`) hər imtahanda **avtomatik təsadüfi** seçilir (məs. bir imtahanda düzgün cavab `A`, digərində `D`). Yalnız mətnində birbaşa hərf istinadı olan suallar (məs. Ftiziatriya `#274`: *"C və D cavabları düzgündür"*) təhlükəsiz şəkildə olduğu sırada saxlanılır.
- **Çoxkateqoriyalı struktur**: Kardiologiya, Pediatriya, Nevrologiya və s. istənilən fənni rahat əlavə etmək olur.
- **Daxili Admin Panel (`⚙️`)**:
  - Kateqoriya yaratmaq / redaktə etmək / silmək
  - Sual əlavə etmək / redaktə etmək / silmək (çoxcavablı və izah dəstəyi ilə)
  - Toplu JSON idxalı
  - **1 kliklə `categories.js` və `<fənn>.js` fayllarını endirmək** (GitHub Pages-ə yükləmək üçün hazır)
- **Statistika**: aktiv bölmə və ya **bütün kateqoriyalar üzrə ümumi** dəqiqlik, əhatə, seriya, ən çox səhv edilən suallar, JSON backup/restore.
- **Tarixçə**: sessiyalar və fərdi cavablar (`Bütün kateqoriyalar` / `Aktiv bölmə`, `Hamısı` / `Səhvlər` / `Düzgün`).

---

## GitHub Pages-ə yükləmə (\$0/ay, PC olmadan 24/7)

1. [github.com](https://github.com) saytında yeni **Public** repository yaradın (məs: `pulmonology-quiz`).
2. `webapp/` qovluğunun **içindəki** faylları repo kökünə yükləyin:
   - `index.html`
   - `style.css`
   - `app.js`
   - `categories.js`
   - `questions.js`
   - `.nojekyll`
   - `categories/ftiziatriya.js` (Ftiziatriya — 1,096 sual)
   - `categories/` qovluğu (gələcək kateqoriya faylları üçün)
3. **Settings → Pages → Source: `Deploy from a branch` → `main` / `/ (root)` → Save**.
4. Telegram-da **@BotFather** → `/newbot` → `/mybots` → **Bot Settings → Menu Button → Configure menu button** → HTTPS linki yapışdırın.

---

## Yeni kateqoriya və ya sual necə əlavə edilir?

### Üsul 1: Tətbiqin içindəki Admin Panel (`⚙️`) ilə
> **Vacib qeyd:** Pulsuz statik rejimdə (server/baza olmadan) Admin Paneldə edilən dəyişikliklər dərhal **sizin cihazda** yadda saxlanılır. Bütün Telegram istifadəçilərində görünməsi üçün:
1. Yuxarı sağdakı **`⚙️`** ikonuna toxunun → **Kateqoriyalar** və ya **Suallar** bölməsində dəyişiklik edin.
2. **Yayımla** tabına keçin:
   - **`categories.js endir`** düyməsinə basın → GitHub repo-nun kökünə yükləyin.
   - **`JS faylı endir`** düyməsinə basın → göstərilən yerə yükləyin (məs: `categories/cardiology.js`).
3. 1 dəqiqə sonra bütün Telegram istifadəçilərində yenilənir!

**Admin düyməsini yalnız özünüzə göstərmək üçün:**
`categories.js` faylındakı `adminTelegramIds` massivinə Telegram ID-nizi yazın (`@userinfobot` ilə öyrənə bilərsiniz):
```js
window.QUIZ_CONFIG = {
  adminTelegramIds: [123456789],
  allowAdminInBrowser: true,
};
```
*(Qeyd: statik saytlarda bu yalnız UI görünüşünü məhdudlaşdırır; real təhlükəsizlik tələb olunarsa gələcəkdə backend/Supabase əlavə etmək olar.)*

### Üsul 2: Birbaşa fayl əlavə etməklə
1. `webapp/categories/template.example.js` faylını kopyalayıb məs. `cardiology.js` adı ilə saxlayın.
2. `webapp/categories.js` faylında `cardiology` üçün `available: true` edin.
3. GitHub-a yükləyin.

---

## Telegram Native Poll ixracı
`webapp/telegram-polls-export.txt` faylında Telegram-ın rəsmi poll limitlərinə (`≤300` simvol sual, `≤100` simvol variant, `≤200` simvol izah, 1 cavab) sığan **400 / 423** Pulmonologiya sualı hazırdır.

## Lokal yoxlama
`webapp/index.html` faylına iki dəfə klikləyin — server olmadan birbaşa brauzerdə açılır.
