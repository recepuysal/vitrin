# Değişiklikler

## 1.3.7 – 1.3.14 (3–4 Aralık 2026)

### Bütün cihazlar
- **Vitrin hesabı (bulut eşitleme):** Listem, izlediklerin, "İzledim" işaretleri, yarım kalanlar, kaldığın yerler, eklentiler ve izleme istatistikleri bütün cihazlarda eşleşir (Supabase, satır düzeyinde güvenlik)
- İstatistikler cihaz başına tutulur, ekranda toplamı görünür
- Silmeler de eşitlenir: kaldırılan yarım kalan ya da temizlenen geçmiş öbür cihazdan geri gelmez
- Geçmişteki ×, İzlemeye devam et'teki × ve "Geçmişi temizle" düzeltildi; Listem › Yarım kalanlar'a kaldırma düğmesi
- Listem'den çıkarma düzeltildi; Listem kartlarında doğrudan çıkarma düğmesi
- TMDB jetonu uygulamada hazır: anahtar sorulmaz, bütün yapım sayfaları açılır
- Yapım sayfasından "IMDb'de aç" kaldırıldı
- Ayarlar açılırken güncelleme bilgisindeki hata giderildi

### TV kutusu (Linux)
- Vitrin kendi Electron uygulaması olarak, ekran kartında çalışır; video VAAPI ile donanımda, işlemci serin
- TV kenar payı ayarı, fare imlecini gizleme
- Kumanda gezinmesi baştan gözden geçirildi: Ayarlar, arama, profil resmi, canlı TV kanalları, pencereler; gecikme yarıya indi
- Bluetooth kulaklık: Ayarlar › Ses (eşleştir, bağlan, sesi ver, otomatik geçiş, gece modu); Prime Video tuşu kulaklık tuşu
- Oynatıcıda kumandayla alt çubuk (Altyazı, Ses, Kaynaklar, Bölümler…); Geri menüyü kapatır, filmden çıkmaz; seçili düğme okunaklı
- Oynatıcı önbelleği 5 GB
- Odak bekçisi: yabancı pencereler kapanır, kumanda donmaz; oynatıcı açılınca öne gelir
- Ses düzeyi çubuğu ortada, 3 saniye görünür
- Ayrıntılı test planı ve raporu (kumanda, sayfalar, kararlılık, uzun süre çalışma)
