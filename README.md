# Vitrin

Film ve dizi keşfetmek için Windows masaüstü uygulaması; Linux'lu bir mini bilgisayarda kumandayla kullanılan **TV kutusu** olarak da çalışır. Koyu, sinema tadında bir arayüz; ne izleyeceğini önerir, nerede izlenebileceğini gösterir, yasal ücretsiz kaynakları kendi oynatıcısında açar.

## Özellikler

- **Ana sayfa** — günün trendleri, haftanın Top 10'u, popüler diziler, vizyondakiler, yerli yapımlar, mini diziler
- **✨ Bana Öner** — moduna göre (gülmek, gerilim, korku, romantik, düşündürsün…) tür, dönem, puan, platform ve "kısa olsun" filtreleriyle tek bir öneri; "İzledim" dediklerin bir daha önerilmez
- **Detay** — uygulama içinde fragman, bölgendeki platformlar, oyuncular, benzer yapımlar, Google'da ara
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
- **Stremio eklentileri** — Stremio eklenti protokolüyle uyumlu: manifest adresini yapıştırıp eklenti kur, sırala, aç/kapat, yapılandır
  - **Kaynaklar** — film detayında ve bölüme basınca eklentilerden gelen yayınlar tek listede; kalite (4K/1080p/720p) ve “yalnızca Türkçe” filtresi, ⚡ hazır (debrid önbelleği), boyut, HDR etiketleri, “En iyisini oynat”
  - **Kişisel kurallar** — sıralama (kalite / boyut / eklenti sırası), en yüksek kalite sınırı, Türkçe kaynakları öne alma, CAM/TS ve torrent gizleme
  - **Altyazı eklentileri** — tercih ettiğin dil kendiliğinden açılır; eski Windows-1254 Türkçe .srt dosyaları da doğru görünür
  - **Harici oynatıcı** — istersen VLC, mpv, PotPlayer ya da MPC-HC ile aç (kuruluysa kendiliğinden bulunur)
- **Vitrin oynatıcısı (libmpv)** — mpv, Vitrin'in kendi penceresinde: MKV, HEVC, DTS, Dolby Vision, gömülü altyazı ve ses izleri; Türkçe dublaj/altyazı tercihi, eklenti altyazıları, kaldığın yerden devam. Ayarları `mpv\mpv.conf`, kısayolları `mpv\input.conf`; kendi Lua betiklerini `mpv\scripts\` klasörüne koyabilirsin
- **Torrent motoru** — [Rivulet Engine](https://github.com/rivulet-kodi/rivulet-engine) (MIT, Stremio uyumlu) yalnızca bu bilgisayardan erişilebilir şekilde (127.0.0.1) arka planda çalışır; açıksa Stremio'nun kendi sunucusu da kullanılır
- **İzlemeye devam et** — yarım kalan film ve bölümler ana sayfanın en üstünde; bölüm bitince dizinin sıradaki bölümü oraya geçer
- **Otomatik sonraki bölüm** — bölüm bitince 8 saniyelik geri sayım, aynı eklentiden ve aynı kalitede devam (N tuşu: hemen geç); izlenen bölümlerde ✓, yarım kalanlarda ilerleme çubuğu
- **Çünkü X izledin** — izleme geçmişine göre öneri satırı
- **Oynatıcı içi menü** — Vitrin oynatıcısında `TAB` kaynak değiştirir (aynı saniyeden sürer), `E` bölüm seçer; tarayıcı oynatıcısında da "Kaynaklar" ve "Sonraki bölüm" düğmeleri. Torrent açılırken eş sayısı, hız ve önbellek gösterilir
- **Anime ve IMDb dışı içerik** — eklentinin kendi bilgisini (meta) kullanan detay sayfası; Kitsu gibi kimliklerle bölüm listesi, kaynaklar ve sonraki bölüm
- **Eklentilerde arama** — arama sayfasında TMDB sonuçlarının altında eklentilerin arama katalogları
- **Stremio hesabından eklentiler** — Stremio e-postan ve şifrenle bir kez giriş, kurulu eklentilerin hepsi gelir (şifre saklanmaz)
- **Trakt** — cihaz koduyla bağlan; izledikleri içe al, izlediklerin Trakt'a işlensin
- **Canlı TV ve resmî ücretsiz kaynaklar da Vitrin oynatıcısında**; ücretsiz izlenenler de "İzlemeye devam et"e girer
- **Vitrin'in kendi oynatıcı çubuğu** — Vitrin renk ve yazı tipiyle ilerleme çubuğu (bölüm işaretleri, önbellek, üzerine gelince zaman), oynat/duraklat, ±10 sn, ses, altyazı ve ses menüleri, Kaynaklar, Bölümler, Sonraki bölüm, TV'ye gönder, tam ekran (`mpv\scripts\vitrin_osc.lua`)
- **İntroyu atla / Sonraki bölüm** — intro başlayınca "İntroyu atla", jenerikte "Sonraki bölüm" düğmesi (Enter da olur). Zamanlar dosyanın bölüm işaretlerinden (Intro, Opening, Credits…), animede [AniSkip](https://aniskip.com)'ten, dizilerde [IntroDB](https://introdb.app)'den; hiçbiri yoksa dizinin son 40 saniyesinde "Sonraki bölüm"
- **İzleme istatistikleri** — Listem › İstatistikler: bu ay / bu hafta kaç saat, kaç gün üst üste, son 30 gün grafiği, en sevdiğin türler, en çok izlediğin diziler ve filmler, günün hangi saatinde izlediğin (ileri sarılan ve duraklatılan süre sayılmaz)
- **Televizyona gönder (DLNA)** — kaynak listesindeki 📺 ya da oynatıcıdaki "TV'ye gönder" ile aynı ağdaki akıllı televizyonda oynat; alttaki çubuktan duraklat, ileri-geri sar, durdur ya da "Bilgisayarda izle" ile kaldığı yerden bilgisayara dön. Televizyon yayını Vitrin'in yalnızca o yayına açılan tek kullanımlık adresinden alır (port 8788)
- **Özet çevirisi** — Cinemeta ve eklentilerden İngilizce gelen film, dizi ve bölüm özetleri Ayarlar › İçerik dili neyse ona otomatik çevrilir; çevrilen yazıya tıklayınca orijinali görünür (Ayarlar › Genel › Özetleri çevir)
- **Bağlantı ve önbellek** — Ayarlar › Oynatma: internet hızını ölç; en yüksek kalite, torrent bağlantı profili (hafif / dengeli / hızlı) ve oynatıcı önbelleği hıza ve RAM'e göre otomatik ayarlanır. Oynatırken öncelik: video açıkken Vitrin ve motor normalin üstü öncelikte, güç kısıtlaması kapalı, uyku engelli. Torrent disk önbelleği sınırı ve tek tuşla önbellek temizleme
- **Telefondan kumanda** — aynı Wi-Fi'deki telefondan oynat/duraklat, ileri-geri, ses, altyazı, sonraki bölüm (PIN'li adres)
- **Vitrin hesabı (bulut eşitleme)** — Ayarlar › Hesaplar › Vitrin hesabı: e-posta ve şifreyle bir kez giriş; Listem, izlediklerin, "İzledim" işaretleri, yarım kalanlar, kaldığın yerler, eklentiler ve izleme istatistikleri bütün cihazlarda (iş, ev, TV) eşleşir. Değişiklik birkaç saniyede gönderilir, öbür cihazlar dakikada bir ve pencereye dönünce çeker. Silmeler de eşitlenir (silinen kayıt öbür cihazdan geri gelmez). İstatistikler cihaz başına tutulur, ekranda toplamı görünür. Veri Supabase'de, her hesap yalnızca kendi satırını görür (satır düzeyinde güvenlik)
- **Yarım kalanları yönet** — İzleme geçmişindeki, İzlemeye devam et'teki ve Listem › Yarım kalanlar'daki ×, yapımı üçünden birden kaldırır; "Geçmişi temizle" hepsini temizler, izlediklerin kalır
- **Senkron klasörü** — Listem, izlediklerin, kaldığın yerler ve eklentiler OneDrive/Dropbox gibi bir klasörle eşitlenir
- **stremio:// bağlantıları** — istersen eklenti sitelerindeki "Install" düğmesi doğrudan Vitrin'e kurar
- **Güncellemeler** — yeni sürüm arka planda iner, Vitrin'i kapattığında (ya da tek tıkla yeniden başlatınca) terminal açmadan kurulur; ayarların, eklentilerin ve mpv ayarların korunur
  - **Eklenti katalogları** ana sayfada satır olarak (IMDb kimlikleri TMDB'de eşleştirilir, afiş ve detay Vitrin'in kendi sayfası)
- **Reklam engelleyici** — uygulama içinde açılan sitelerde reklam/takip adresleri engellenir
- **Ayarlar** — içerik dili, bölge, görünüm, yedekle / geri yükle

## Kurulum

Gereken: Windows 10/11 ve Microsoft Edge WebView2 Runtime (Windows 11'de hazır gelir).

[Releases](https://github.com/recepuysal/vitrin/releases/latest) sayfasından **Vitrin-Kurulum-x.y.z.exe**'yi indirip çalıştır. Yönetici izni gerekmez; `%LOCALAPPDATA%\Programs\Vitrin` klasörüne kurulur, Başlat menüsüne ve masaüstüne kısayol ekler. Kaldırmak için: Ayarlar › Uygulamalar › Vitrin › Kaldır. İmzasız olduğu için Windows "bilinmeyen yayıncı" uyarısı verebilir: Ek bilgi › Yine de çalıştır.

Kaynaktan derlemek için:

```powershell
git clone https://github.com/recepuysal/vitrin.git
cd vitrin
powershell -ExecutionPolicy Bypass -File build.ps1
.\Vitrin.exe
```

Anahtar gerekmez: Vitrin salt okunur bir TMDB jetonuyla gelir; Türkçe başlık ve özetler, Bana Öner, oyuncu sayfaları ve platform bilgisi hazır açılır. İstersen Ayarlar › Veri ve API'den kendi [TMDB API anahtarını](https://www.themoviedb.org/settings/api) girersin, o kullanılır. OpenSubtitles v3 altyazı eklentisi hazır kurulu gelir.

Eklenti mağazası, adresini yapıştırarak eklenti ekleme ve kurulu eklentileri yönetme ekran görüntüleriyle anlatılıyor: [Vitrin Eklenti Rehberi (Word)](docs/Vitrin-Eklenti-Rehberi.docx).

## TV kutusu (Linux)

Ubuntu/Xfce'li bir mini bilgisayar (ör. Ryzen V1605B) televizyona bağlanır, Vitrin açılışta tam ekran gelir ve her şey kumandayla kullanılır.

- **Kurulum** — `linux/install.sh --kiosk`: Electron, kendiliğinden giriş, açılışta Vitrin; `kiosk.sh` uygulamayı çökerse yeniden açar
- **Ekran kartında çalışır** — arayüz GPU ile çizilir, video VAAPI ile donanımda çözülür; 4K HDR'de bile kare kaybı yok, işlemci serin kalır
- **TV kenar payı** — `~/.config/vitrin-tv-kenar` (yüzde): kenarları kesen televizyonlarda arayüz ve video içeri alınır
- **Kumandayla gezinme** — ok tuşları her ekranda (ana sayfa, arama, ayarlar, canlı TV, pencereler) en yakın öğeye gider; satırlar hatırlanır, menüler ve seçim kutuları da kumandayla
- **Oynatıcı** — OK oynat/duraklat, sağ/sol sarma; **Aşağı** alt çubuğa iner (Altyazı, Ses, Kaynaklar, Bölümler, Sonraki…), sağ/sol ile gezilir, OK seçer; **Geri** önce menüyü, sonra çubuğu kapatır, en son oynatıcıdan çıkar. Önbellek 5 GB: durdurunca önden dolar, film kapanınca boşalır
- **Bluetooth kulaklık** — Ayarlar › Ses: kulaklık ara, eşleştir, sesi TV ya da kulaklığa ver; kulaklık açılınca ses kendiliğinden ona geçer, kutusuna konunca TV'ye döner. **Gece modu** yüksek sesleri bastırıp konuşmaları öne çıkarır. Xiaomi kumandada **Prime Video tuşu** kulaklığı bağlar / ayırır (`linux/70-vitrin-kumanda.hwdb`)
- **Ses düzeyi çubuğu** — kumandayla ses açılıp kısılınca ekranın altında ortada (TV kenarında kesilmez)
- **Odak bekçisi** — ekranda yabancı bir pencere açılırsa kapatır, odak kaybolursa Vitrin'e geri verir; kumanda hiç "donmaz". Oynatıcı açılınca Vitrin arkaya geçer, kapanınca öne gelir
- **Telefondan kumanda ve yazı** — aynı Wi-Fi'deki telefonun tarayıcısından

## Yapı

| Dosya | Ne işe yarar |
|---|---|
| `Vitrin.cs` | WinForms + WebView2 kabuğu: çerçevesiz pencere, reklam engelleyici, uygulama içi tarayıcı, YouTube arama aracısı |
| `app/index.html` | Arayüzün tamamı (HTML/CSS/JS) |
| `app/free.js` | Ücretsiz kaynak bulma (Internet Archive, YouTube onaylı kanallar) ve dahili oynatıcı |
| `app/addons.js` | Stremio eklenti desteği, kaynak listesi, altyazılar, katalog satırları, oynatma ayarları; Vitrin oynatıcısı ve torrent köprüsü, izlemeye devam et, sonraki bölüm |
| `app/cloud.js` | Vitrin hesabı: Supabase ile bulut eşitleme (giriş, jeton yenileme, çek → birleştir → gönder) |
| `app/extras.js` | Stremio hesabı, Trakt, anime/meta, eklenti araması, oynatıcı menüleri, kumanda, senkron, stremio:// bağlantıları, güncellemeler |
| `mpv/` | Vitrin oynatıcısının ayarları (`mpv.conf`), kısayolları (`input.conf`) ve menü betiği (`scripts/vitrin.lua`) |
| `.github/workflows/release.yml` | `v*` etiketi gönderilince derleyip paketler, GitHub Releases'e yükler |
| `app/player.js` | Uygulama içi tarayıcıda videoyu bulup oynatan yardımcı betik |
| `app/live.js` | Canlı TV, yayın akışı (XMLTV), yeni bölüm bildirimleri |
| `app/channels.json` | Canlı TV kanal kataloğu (iptv-org verisinden, test edilmiş herkese açık yayınlar) |
| `app/logos/` | Kanal logoları (iptv-org veritabanından) |
| `app/hls.min.js` | [hls.js](https://github.com/video-dev/hls.js) (Apache 2.0) |
| `app/adhosts.txt` | Reklam/takip alan adı listesi (StevenBlack + yoyo) |
| `linux/` | TV kutusu: Node arka tarafı (`vitrin-server.js`), Electron uygulaması (`app/`), kumanda gezinmesi (`tvnav.js`), ses ve Bluetooth kulaklık (`audio.js`, `tvaudio.js`), odak bekçisi ve kulaklık tuşu (`focusguard.py`), fare gizleyici, kurulum (`install.sh`, `kiosk.sh`) |
| `build.ps1` | WebView2 SDK'sını, libmpv'yi (`libmpv-2.dll`) ve torrent motorunu (`engine\`) indirip `Vitrin.exe`'yi derler; libmpv ya da motor indirilemezse Vitrin onlarsız da çalışır |

## Sürüm yayınlamak

1. Kökteki `VERSION` dosyasındaki numarayı artır (ör. `1.3.1` → `1.3.2`), commit et.
2. Aynı numarayla etiket gönder:

```powershell
git tag v1.3.2
git push origin main --tags
```

GitHub Actions Windows'ta derler; Releases'e iki dosya koyar: `Vitrin-1.3.2-win64.zip` (uygulama içi güncelleme bunu kullanır) ve `Vitrin-Kurulum-1.3.2.exe` (ilk kurulum). Kurulu Vitrin açılışta ve 6 saatte bir son sürümün numarasına bakar; yeniyse paketi arka planda indirip hazırlar, sağ altta **Yeniden başlat** bildirimi çıkar. Kullanıcı şimdi istemezse Vitrin kapanırken kurulur. Kurulumu `Vitrin.exe --apply-update` (exe'nin %TEMP%'teki kopyası) penceresiz yapar. Kayıt: `%LOCALAPPDATA%\VitrinPC\vitrin-guncelleme.log`. Elle paket için: `build.ps1 -Package` (çıktı `dist\`).

## Lisans

MIT — bkz. [LICENSE](LICENSE). Kanal logoları ve adları ilgili yayıncılara aittir.

## Notlar

Bu ürün TMDB API'sini kullanır ancak TMDB tarafından onaylanmamış ya da desteklenmemektedir. Platform bilgileri JustWatch kaynaklıdır. Yayın akışı open-epg.com, kanal listesi ve logolar [iptv-org](https://github.com/iptv-org) kaynaklıdır. Vitrin herhangi bir video barındırmaz. Yerleşik ücretsiz bölümler yalnızca kamu malı içerikleri, hak sahiplerinin kendi yayınladığı videoları ve kanalların herkese açık resmi yayınlarını oynatır. Vitrin hiçbir yayın eklentisiyle birlikte gelmez; kullanıcının kendi eklediği Stremio eklentilerinin sunduğu içerikten kullanıcı sorumludur. Vitrin, Stremio eklenti protokolüyle uyumludur ancak Stremio ya da Smart Code OOD ile bağlantılı değildir. libmpv LGPL/GPL, Rivulet Engine MIT lisanslıdır; ikisi de derleme sırasında kendi yayın sayfalarından indirilir.
