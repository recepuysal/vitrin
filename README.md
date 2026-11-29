# Vitrin

Film ve dizi keşfetmek için Windows masaüstü uygulaması. Koyu, sinema tadında bir arayüz; ne izleyeceğini önerir, nerede izlenebileceğini gösterir, yasal ücretsiz kaynakları kendi oynatıcısında açar.

## Özellikler

- **Ana sayfa** — günün trendleri, haftanın Top 10'u, popüler diziler, vizyondakiler, yerli yapımlar, mini diziler
- **✨ Bana Öner** — moduna göre (gülmek, gerilim, korku, romantik, düşündürsün…) tür, dönem, puan, platform ve "kısa olsun" filtreleriyle tek bir öneri; "İzledim" dediklerin bir daha önerilmez
- **Detay** — uygulama içinde fragman, bölgendeki platformlar, oyuncular, benzer yapımlar, Google'da ara, IMDb'de aç
- **Oyuncu sayfası** — biyografi, en bilinen yapımları, yıllara göre filmografi
- **Diziler** — sezon ve bölüm listesi; bölüme tıklayınca resmi kanalın yüklediği tam bölüm oynar
- **Ücretsiz izle** — yalnızca yasal kaynaklar:
  - Internet Archive'daki kamu malı / Creative Commons lisanslı filmler (doğrudan video, kalite ve altyazı seçimi)
  - YouTube'da **onaylı** hak sahibi kanallarının yüklediği tam film ve bölümler (ör. Yeşilçam filmleri, TV kanallarının dizileri)
- **Üyelik** — açılışta giriş / üye ol; her üyenin Listem'i, izledikleri ve ayarları ayrı (bilgisayarda tutulur, şifreler PBKDF2 ile saklanır)
- **Profil resmi** — karakter ara ("Örümcek Adam" → filmin görselleri) ya da kendi fotoğrafını yükle
- **Canlı TV** — 125+ Türk kanalı (TRT, ulusal, haber, spor, çocuk, belgesel, müzik, dini, yerel), kategori sekmeleri ve arama, kanal logoları, şimdi/sonra bilgisi ve tam gün yayın akışı; yayınlar kanalların kendi sitelerinden, resmi CDN adreslerinden ve resmi YouTube canlı yayınlarından
- **Yeni bölüm bildirimi** — Listem'deki dizilerin yeni bölümü çıkınca Windows bildirimi ve kartta YENİ BÖLÜM rozeti
- **Dizi bölümleri** — Kanal D, ATV, Show TV gibi kanalların sitelerindeki resmi yayınlar doğrudan oynatıcıda
- **Reklam engelleyici** — uygulama içinde açılan sitelerde reklam/takip adresleri engellenir
- **Ayarlar** — içerik dili, bölge, görünüm, yedekle / geri yükle

## Kurulum

Gereken: Windows 10/11 ve Microsoft Edge WebView2 Runtime (Windows 11'de hazır gelir).

```powershell
git clone https://github.com/recepuysal/vitrin.git
cd vitrin
powershell -ExecutionPolicy Bypass -File build.ps1
.\Vitrin.exe
```

İlk açılışta ücretsiz bir [TMDB API anahtarı](https://www.themoviedb.org/settings/api) istenir; afiş ve bilgiler oradan gelir.

## Yapı

| Dosya | Ne işe yarar |
|---|---|
| `Vitrin.cs` | WinForms + WebView2 kabuğu: çerçevesiz pencere, reklam engelleyici, uygulama içi tarayıcı, YouTube arama aracısı |
| `app/index.html` | Arayüzün tamamı (HTML/CSS/JS) |
| `app/free.js` | Ücretsiz kaynak bulma (Internet Archive, YouTube onaylı kanallar) ve dahili oynatıcı |
| `app/player.js` | Uygulama içi tarayıcıda videoyu bulup oynatan yardımcı betik |
| `app/live.js` | Canlı TV, yayın akışı (XMLTV), yeni bölüm bildirimleri |
| `app/channels.json` | Canlı TV kanal kataloğu (iptv-org verisinden, test edilmiş herkese açık yayınlar) |
| `app/logos/` | Kanal logoları (iptv-org veritabanından) |
| `app/hls.min.js` | [hls.js](https://github.com/video-dev/hls.js) (Apache 2.0) |
| `app/adhosts.txt` | Reklam/takip alan adı listesi (StevenBlack + yoyo) |
| `build.ps1` | WebView2 SDK'sını indirip `Vitrin.exe`'yi derler |

## Lisans

MIT — bkz. [LICENSE](LICENSE). Kanal logoları ve adları ilgili yayıncılara aittir.

## Notlar

Bu ürün TMDB API'sini kullanır ancak TMDB tarafından onaylanmamış ya da desteklenmemektedir. Platform bilgileri JustWatch kaynaklıdır. Yayın akışı open-epg.com, kanal listesi ve logolar [iptv-org](https://github.com/iptv-org) kaynaklıdır. Vitrin herhangi bir video barındırmaz; yalnızca kamu malı içerikleri, hak sahiplerinin kendi yayınladığı videoları ve kanalların herkese açık resmi yayınlarını oynatır.
