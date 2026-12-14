# 💸 Kimkime — Kim kime ne kadar borçlu?

Ev arkadaşları, tatil grupları ve yurt odaları için **ortak masraf bölüşme** uygulaması. Türkiye'deki kullanım alışkanlıklarına göre tasarlandı: IBAN tek dokunuşla kopyalanır, borç hatırlatmaları WhatsApp'tan gider, kira ve aidat her ay kendiliğinden eklenir.

İki şekilde çalışır:
- **Android uygulaması (APK):** İnternet ya da hesap gerekmez. Bütün veriler telefonda saklanır, açar açmaz kullanılır.
- **Web uygulaması:** Node.js sunucusu üzerinde, hesaplar ve davet linkleriyle çok kullanıcılı.

<p align="center">
  <img src="docs/masraflar.png" width="24%" alt="Masraflar">
  <img src="docs/bakiye.png" width="24%" alt="Bakiyeler">
  <img src="docs/grafik.png" width="24%" alt="Grafikler">
  <img src="docs/koyu.png" width="24%" alt="Koyu tema">
</p>

## Özellikler

**Masraflar**
- 4 bölüşme türü: **eşit**, **tutar**, **yüzde**, **pay** (ör. biri 2 pay, diğerleri 1 pay). Kuruşlar hiç kaybolmaz.
- Tutar alanı hesap makinesi gibi çalışır: `450+120`, `1.200/3`
- Açıklamadan **otomatik kategori** tahmini (Migros → Market, elektrik → Fatura…)
- **Tekrarlayan masraflar:** kira, aidat ve internet her ay aynı gün otomatik eklenir
- Masraflara yorum yazma, arama ve kategori filtresi

- **Döviz:** masraf € / $ / £ gibi 20'den fazla para biriminde girilebilir, güncel kur otomatik gelir (elle de değiştirilebilir)
- **Kalem kalem bölüşme:** "pizzayı ikimiz, kolayı Can" gibi; her kalem seçilen kişiler arasında bölünür
- **Fiş fotoğrafı:** kameradan çek ya da galeriden seç; otomatik küçültülür

**Bütçe (v1.3)**
- Grup için **aylık ya da haftalık** toplam bütçe ve **kategori bütçeleri** (market, fatura, ulaşım…)
- Limit, harcanan, kalan, kullanım yüzdesi ve bu ayın kategori dağılımı
- Uyarılar: %50 bilgi, %80 uyarı, %100 doldu, aşımda aşım tutarı. Eşikler değiştirilebilir, her uyarı dönemde **bir kez** gelir
- Her masraf bütçeye bir kez sayılır, **iadeler** düşülür, silinen masraflar sayılmaz

**Şablonlar (v1.3)**
- "Ev kirası", "Haftalık market" gibi sık masrafları şablon yap: ad, açıklama, kategori, tutar (isteğe bağlı), para birimi, ödeyen, kişiler ve 4 bölüşme türü
- Oluştur, düzenle, kopyala, sil. **Kullan** masraf ekranını doldurur, **⚡** tek dokunuşla ekler

**Ödeme takvimi (v1.3)**
- Ay, hafta ve "yaklaşanlar" görünümü: kira, aidat, fatura, taksitler ve planlanan masraflar
- Durumlar: bekliyor, yaklaşıyor, gecikmiş, ödendi, iptal. Elle hatırlatma ekleme, tek dokunuşla **masrafa çevirme**
- Tekrarlayan masrafların gelecek tarihleri gösterilir ama bakiyeye eklenmez. Vadesi gelince masraf **tek kez** oluşur
- Ana sayfada yaklaşan ve gecikmiş ödemeler. Android'de yerel bildirim (vadeden bir gün önce ve vade günü), web'de izin varsa tarayıcı bildirimi

**Hesaplaşma**
- **Borç sadeleştirme:** bütün borçlar en az sayıda ödemeyle kapatılır (istenirse kapatılabilir)
- Alacaklının **IBAN'ı** tek dokunuşla kopyalanır (TR IBAN mod-97 doğrulamalı)
- **WhatsApp ile hatırlatma** ve grup özeti paylaşma
- Ödeme kaydı ve geri alma. Geri alınan ödeme silinmez, "geri alındı" olarak geçmişte kalır
- **Kısmi ödeme (v1.3):** borç detayında toplam, ödenen ve kalan borç; kalan borçtan fazla ödeme engellenir
- **Taksitli borç kapatma (v1.3):** borcu aylık ya da haftalık taksitlere böl. Plan yeni borç oluşturmaz. Kısmen ödenen taksitin kalanı ve ödeme tarihi görünür, son taksit ödenince plan kapanır
- **İade:** para geri geldiğinde (ürün iadesi, depozito) masraf "iade" olarak girilir, borçlardan ve bütçeden düşülür

**Arkadaşlar ve bildirimler**
- **Arkadaşlar sekmesi:** bütün gruplarda kişi kişi kim kime ne kadar borçlu
- **Bildirimler:** başkaları masraf ya da ödeme eklediğinde zil rozeti, uygulama içi bildirim ve (izin verilirse) telefon bildirimi
- **Canlı güncelleme:** biri masraf eklediğinde açık olan ekran kendiliğinden yenilenir

**Grup**
- **Davet linki** ile katılma, linki yenileme
- **Misafir üyeler:** uygulamayı kullanmayan arkadaşlar da eklenebilir. Sonradan davet linkiyle katılıp kendi kayıtlarını üstlenebilirler.
- **Ortak alışveriş listesi:** alınan ürünler tek dokunuşla masrafa çevrilir
- **Grafikler:** kategori dağılımı, aylık harcama, kim ne ödedi
- Etkinlik akışı, **Excel'e (CSV) aktarma**

**Hesap ve gizlilik (KVKK)**
- Aydınlatma metni ve açık rıza
- Verilerimi indir (JSON), hesabımı sil
- Şifreler `scrypt` ile özetlenir. Oturum çerezleri `HttpOnly` ve `SameSite=Lax`. Bütün grup işlemlerinde üyelik kontrolü yapılır.

**Arayüz**
- Mobil öncelikli, sakin renkler, **koyu tema**
- Yumuşak geçiş animasyonları, sayarak artan tutarlar, yükleme iskeletleri, herkes ödeşince konfeti
- İlk açılışta kısa tanıtım; ana sayfada hızlı erişim (masraf ekle, arkadaşlar, bildirimler)
- Telefona uygulama gibi kurulabilir (PWA)

**Android uygulaması**
- Sunucusuz çalışır: veritabanı telefonun içinde (SQLite / WebAssembly)
- İlk açılışta sadece adın sorulur, arkadaşlar isimleriyle gruba eklenir
- **Yedek al / geri yükle:** yedek dosyası Android paylaş menüsüyle WhatsApp'a ya da Drive'a gönderilir
- Excel (CSV) dosyasını paylaşma, grubu silme

## Teknolojiler
Node.js · Express 5 · SQLite (Node'un yerleşik `node:sqlite` modülü) · kütüphanesiz JavaScript/CSS · PWA · Capacitor (Android) · sql.js (WebAssembly SQLite) · esbuild

Para tutarları veritabanında **kuruş cinsinden tam sayı** olarak tutulur, bu yüzden kayan nokta hatası olmaz.

## Mimari: tek kod, iki çalışma şekli
Sunucu ve Android uygulaması **aynı API kodunu** (`lib/app.js`) kullanır, iş mantığı iki kez yazılmadı.

```
Web:      tarayıcı ──fetch /api──▶ Express (lib/app.js) ──▶ node:sqlite (dosya)
Android:  WebView  ──fetch /api──▶ mobile/local.js ──▶ lib/app.js ──▶ sql.js (telefon hafızası)
```

- `mobile/local.js`, uygulamanın `/api` isteklerini telefonun içinde yakalar ve `lib/app.js`'teki rotalara yönlendirir.
- `mobile/shims/` küçük uyarlayıcılar içerir: Express rotalarını sunucu olmadan çalıştıran bir yönlendirici, `node:sqlite` arayüzünü sql.js ile sağlayan bir katman ve tarayıcıda `node:crypto` karşılıkları.
- `scripts/build-mobile.js`, esbuild ile bunları tek bir dosyada paketler. Veritabanı her değişiklikten sonra telefonda kaydedilir.
- Bölüşme, borç sadeleştirme ve IBAN doğrulama kodları `public/shared/core.js` dosyasında, sunucu ve telefon ortak kullanır.

## Çalıştırma
Node.js 22.13 veya üstü gerekir.

```bash
npm install
npm run demo     # isteğe bağlı: örnek veriler (demo@kimkime.app / demo1234)
npm start        # http://localhost:3200
```

Windows'ta `BASLAT.bat` dosyasına çift tıklaman yeterli. Aynı Wi-Fi'deki telefondan açmak için sunucunun yazdığı yerel IP adresini kullan.

## İnternete açma (ücretsiz tünel)
Windows'ta `YAYINLA.bat` dosyasına çift tıkla. Sunucu başlar ve Cloudflare'in ücretsiz tüneliyle `https://….trycloudflare.com` şeklinde bir adres verilir. Bilgisayar açık olduğu sürece arkadaşların bu adresten girebilir. Adres her açılışta değişir.

## Android APK'yı derleme
Android Studio (JDK ve Android SDK) kurulu olmalı.

```bash
npm install
npm run apk      # mobile-dist/ hazırlanır, Capacitor eşitlenir, Gradle APK'yı derler
```
APK şurada oluşur: `android/app/build/outputs/apk/debug/app-debug.apk`

Sadece web dosyalarını hazırlamak için: `npm run build:mobile`

## Testler
```bash
npm test
```
Bölüşme algoritması, borç sadeleştirme, IBAN doğrulama ve uçtan uca API akışı (kayıt, grup, masraf, ödeme, davetle katılma, grup silme, yetki kontrolleri) test edilir.

v1.3 senaryoları (bütçe, kısmi ödeme, taksit, şablon, takvim) **iki kez** çalışır:
- `tests/features.web.test.js`: Express sunucusu + `node:sqlite`
- `tests/features.mobile.test.js`: Android'deki sunucusuz katman (Express taklidi + sql.js)

`tests/v13.test.js` çekirdek hesapları ve veritabanı geçişini test eder: v1.2 veritabanı (`tests/fixtures/v1.2-schema.sql`) hem dosyada hem sql.js yedeğinde veri kaybetmeden yükseltilir ve geçiş iki kez çalıştırılabilir.

## Veritabanı sürümleri
`PRAGMA user_version`: 1 = v1.0, 2 = v1.2, **3 = v1.3**. Geçiş `lib/db.js` içinde her açılışta güvenle çalışır: yalnızca eksik tablo, sütun ve indeksler eklenir. v1.3 tabloları: `budgets`, `budget_alerts`, `debt_plans`, `installments`, `templates`, `reminders`. Yeni sütunlar: `expenses.is_refund`, `expenses.template_id`, `payments.canceled_at`, `payments.canceled_by`, `payments.plan_id`.

## Proje yapısı
```
server.js               sunucuyu başlatır
lib/app.js              API uç noktaları (sunucu ve telefon ortak)
lib/db.js               veritabanı şeması
lib/split.js            bölüşme algoritması
lib/balance.js          bakiye + borç sadeleştirme
lib/util.js             şifre, davet kodu yardımcıları
public/                 arayüz (index.html, app.js, app.css, PWA dosyaları)
public/shared/core.js   bölüşme, sadeleştirme, IBAN, kategori (ortak çekirdek)
mobile/local.js         telefonda sunucusuz çalışma katmanı
mobile/shims/           Express, node:sqlite ve node:crypto için telefon uyarlayıcıları
android/                Capacitor Android projesi
scripts/demo.js         örnek veri
scripts/build-mobile.js telefon paketini hazırlar (esbuild)
scripts/make-icons.py   uygulama simgelerini üretir
tests/                  testler
```
