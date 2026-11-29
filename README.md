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
| `app/adhosts.txt` | Reklam/takip alan adı listesi (StevenBlack + yoyo) |
| `build.ps1` | WebView2 SDK'sını indirip `Vitrin.exe`'yi derler |

## Notlar

Bu ürün TMDB API'sini kullanır ancak TMDB tarafından onaylanmamış ya da desteklenmemektedir. Platform bilgileri JustWatch kaynaklıdır. Vitrin herhangi bir video barındırmaz; yalnızca kamu malı içerikleri ve hak sahiplerinin kendi yayınladığı videoları oynatır.
