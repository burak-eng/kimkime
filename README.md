# 💸 Kimkime — Kim kime ne kadar borçlu?

Ev arkadaşları, tatil grupları ve yurt odaları için **ortak masraf bölüşme** uygulaması. Türkiye'deki kullanım alışkanlıklarına göre tasarlandı: IBAN tek dokunuşla kopyalanır, borç hatırlatmaları WhatsApp'tan gider, kira ve aidat her ay kendiliğinden eklenir.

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

**Hesaplaşma**
- **Borç sadeleştirme:** bütün borçlar en az sayıda ödemeyle kapatılır (istenirse kapatılabilir)
- Alacaklının **IBAN'ı** tek dokunuşla kopyalanır (TR IBAN mod-97 doğrulamalı)
- **WhatsApp ile hatırlatma** ve grup özeti paylaşma
- Ödeme kaydı ve geri alma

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
- Telefona uygulama gibi kurulabilir (PWA)

## Teknolojiler
Node.js · Express 5 · SQLite (Node'un yerleşik `node:sqlite` modülü) · kütüphanesiz JavaScript/CSS · PWA

Para tutarları veritabanında **kuruş cinsinden tam sayı** olarak tutulur, bu yüzden kayan nokta hatası olmaz.

## Çalıştırma
Node.js 22.13 veya üstü gerekir.

```bash
npm install
npm run demo     # isteğe bağlı: örnek veriler (demo@kimkime.app / demo1234)
npm start        # http://localhost:3200
```

Windows'ta `BASLAT.bat` dosyasına çift tıklaman yeterli. Aynı Wi-Fi'deki telefondan açmak için sunucunun yazdığı yerel IP adresini kullan.

## Testler
```bash
npm test
```
Bölüşme algoritması, borç sadeleştirme, IBAN doğrulama ve uçtan uca API akışı (kayıt, grup, masraf, ödeme, davetle katılma, yetki kontrolleri) test edilir.

## Proje yapısı
```
server.js          sunucuyu başlatır
lib/app.js         API uç noktaları
lib/db.js          veritabanı şeması
lib/split.js       bölüşme algoritması
lib/balance.js     bakiye + borç sadeleştirme
lib/util.js        IBAN, şifre, kategori, tarih yardımcıları
public/            arayüz (index.html, app.js, app.css, PWA dosyaları)
scripts/demo.js    örnek veri
tests/             testler
```
