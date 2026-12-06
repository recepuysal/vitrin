using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("Vitrin")]
[assembly: System.Reflection.AssemblyProduct("Vitrin")]

// Frameless window hosting app\index.html in WebView2. The page draws its own title bar
// (CSS app-region: drag) and window buttons, which talk to us via postMessage.
// Also: an in-app browser/player window with an ad blocker, and free-stream link lookup (JustWatch).
class VitrinForm : Form
{
    const string HOST = "vitrin.app";
    static readonly string AppDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
    WebView2 web;

    // --- YENİ: Akış arama durumu ---

    [STAThread]
    static void Main(string[] args)
    {
        // güncelleme yardımcısı ve kaldırma: ayrı, penceresiz kopyalar (bkz. Updater)
        if (args.Length >= 4 && args[0] == "--apply-update") { Application.EnableVisualStyles(); Updater.Apply(args); return; }
        if (args.Length >= 2 && args[0] == "--uninstall-run") { Application.EnableVisualStyles(); Updater.UninstallRun(args); return; }
        if (args.Length >= 1 && args[0] == "--uninstall") { Application.EnableVisualStyles(); Updater.Uninstall(); return; }
        // tam o sırada güncelleme kuruluyorsa bitmesini bekle
        try { using (var u = System.Threading.Mutex.OpenExisting("VitrinPC.updating")) { try { u.WaitOne(90000); } catch (System.Threading.AbandonedMutexException) { } try { u.ReleaseMutex(); } catch { } } } catch { }
        string arg = args.Length > 0 ? args[0] : null;
        // one Vitrin at a time: a second launch (e.g. a stremio:// link) hands its argument to the running one
        bool first;
        var single = new System.Threading.Mutex(true, "VitrinPC.single", out first);
        if (!first) { SendToFirst(arg ?? "show"); return; }
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        ServicePointManager.DefaultConnectionLimit = 16;
        Application.EnableVisualStyles();
        Application.Run(new VitrinForm(arg));
        GC.KeepAlive(single);
    }

    VitrinForm(string arg)
    {
        pendingArg = arg;
        StartPipe();
        Text = "Vitrin";
        BackColor = Color.FromArgb(11, 11, 16);
        StartPosition = FormStartPosition.CenterScreen;
        var wa = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1440, wa.Width - 80), Math.Min(900, wa.Height - 60));
        MinimumSize = new Size(900, 600);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

        web = new WebView2();
        web.Dock = DockStyle.Fill;
        web.DefaultBackgroundColor = BackColor;
        Controls.Add(web);
        Task.Run(() => LoadAdHosts());
        Load += async (s, e) =>
        {
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x27); // SWP_FRAMECHANGED|NOMOVE|NOSIZE|NOZORDER
            string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VitrinPC", "wv2");
            try
            {
                var opt = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required");
                opt.Language = "tr-TR";
                var env = await CoreWebView2Environment.CreateAsync(null, data, opt);
                await web.EnsureCoreWebView2Async(env);
                try { Diag("başlangıç · Vitrin " + Version + " · Windows " + Environment.OSVersion.Version + " · WebView2 " + env.BrowserVersionString + " · " + AppDir); } catch { }
            }
            catch (Exception ex)
            {
                Diag("WebView2 başlatılamadı: " + ex);
                MessageBox.Show("WebView2 başlatılamadı:\n" + ex.Message, "Vitrin");
                Close();
                return;
            }
            var cw = web.CoreWebView2;
            cw.Settings.IsNonClientRegionSupportEnabled = true;
            cw.Settings.IsStatusBarEnabled = false;
            cw.Settings.IsZoomControlEnabled = false;
            cw.SetVirtualHostNameToFolderMapping(HOST, AppDir, CoreWebView2HostResourceAccessKind.Allow);
            cw.WebMessageReceived += OnMessage;
            AttachAdblock(cw);
            AttachCorsRelay(cw);
            cw.NewWindowRequested += (o, a) => { a.Handled = true; OpenExternal(a.Uri); };
            // HTML fullscreen (our video player) -> real fullscreen window
            cw.ContainsFullScreenElementChanged += (o, a) => SetFull(cw.ContainsFullScreenElement);
            cw.NavigationStarting += (o, a) =>
            {
                Uri u;
                if (Uri.TryCreate(a.Uri, UriKind.Absolute, out u) && u.Host != HOST) { a.Cancel = true; OpenExternal(a.Uri); }
            };
            // inside the YouTube player frame: forward Esc and mouse moves to our page (the frame swallows them)
            try
            {
                await cw.AddScriptToExecuteOnDocumentCreatedAsync(@"(function(){
  if (window === window.top || !/(^|.)youtube(-nocookie)?.com$/.test(location.hostname)) return;
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && e.isTrusted) { e.preventDefault(); e.stopPropagation(); window.top.postMessage('vitrin-esc', '*'); } }, true);
  var t = 0; document.addEventListener('mousemove', function(){ var n = Date.now(); if (n - t > 250) { t = n; window.top.postMessage('vitrin-move', '*'); } }, true);
})();");
            }
            catch { }
            // app\ files changed (update, new build)? drop WebView2's disk cache so the new page and scripts load
            try
            {
                long stamp = File.GetLastWriteTimeUtc(Application.ExecutablePath).Ticks;
                foreach (var f in Directory.GetFiles(AppDir)) stamp = Math.Max(stamp, File.GetLastWriteTimeUtc(f).Ticks);
                string stampFile = Path.Combine(Path.GetDirectoryName(data), "appstamp.txt"), now = stamp.ToString(), old = File.Exists(stampFile) ? File.ReadAllText(stampFile).Trim() : "";
                if (now != old)
                {
                    await cw.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache);
                    File.WriteAllText(stampFile, now);
                }
            }
            catch (Exception ex) { Log("cache " + ex.Message); }
            cw.Navigate("https://" + HOST + "/index.html");
        };
        Resize += (s, e) => PostState();
        FormClosed += (s, e) => { try { if (player != null && !player.Closed) player.Quit(); } catch { } StopEngine(); if (remote != null) try { remote.Stop(); } catch { } LaunchUpdater(false); };   // hazır güncelleme kapanışta kurulur
    }

    void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string m;
        try { m = e.TryGetWebMessageAsString(); } catch { return; }
        if (m == "min") WindowState = FormWindowState.Minimized;
        else if (m == "max") WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
        else if (m == "close") Close();
        else if (m == "state") { PostState(); if (pendingArg != null) { var a = pendingArg; pendingArg = null; HandleArg(a); } }
        else if (m.StartsWith("browse:")) OpenBrowser(m.Substring(7), false);
        else if (m.StartsWith("play:")) StartPlay(m.Substring(5));
        else if (m.StartsWith("get:")) ProxyGet(m.Substring(4));
        else if (m.StartsWith("watch:")) OpenBrowser(m.Substring(6), true);   // official channel page, player mode
        else if (m.StartsWith("offers:")) GetOffers(m.Substring(7));
        else if (m.StartsWith("notify:")) Notify(m.Substring(7));
        else if (m.StartsWith("cors:")) AllowFromJs(m.Substring(5));
        else if (m.StartsWith("ext:")) PlayExternal(m.Substring(4));     // Stremio eklenti yayını → VLC / mpv …
        else if (m == "players") Post("players:" + new JavaScriptSerializer().Serialize(FindPlayers()));
        else if (m == "caps") SendCaps();
        else if (m.StartsWith("mpv:")) StartMpv(m.Substring(4));            // Vitrin oynatıcısı (libmpv)
        else if (m.StartsWith("mpvsubs:")) MpvSubs(m.Substring(8));
        else if (m.StartsWith("mpvosd:")) MpvOsd(m.Substring(7));
        else if (m == "mpvquit") { if (player != null && !player.Closed) player.Quit(); }
        else if (m.StartsWith("torrent:")) ResolveTorrent(m.Substring(8));  // torrent → yerel motor → oynatılabilir adres
        else if (m.StartsWith("mpvmenu:")) MpvMenu(m.Substring(8));        // oynatıcı içi kaynak / bölüm menüsü
        else if (m.StartsWith("mpvmsg:")) MpvMsg(m.Substring(7));          // oynatıcı çubuğuna bilgi, intro/jenerik aralıkları
        else if (m.StartsWith("cast:")) Cast(m.Substring(5));              // televizyona gönder (DLNA)
        else if (m.StartsWith("jserr:")) Diag(m.Substring(6));             // tanı kaydı: sayfa hataları, ağ hataları
        else if (m == "speed") SpeedTest();
        else if (m.StartsWith("boost:")) BoostMsg(m.Substring(6));          // oynatırken öncelik                                 // internet hızı ölçümü
        else if (m.StartsWith("engset:")) EngineSet(m.Substring(7));        // torrent önbelleği / bağlantı profili
        else if (m == "cacheinfo") CacheInfo();
        else if (m == "cacheclear") CacheClear();
        else if (m.StartsWith("http:")) HttpCall(m.Substring(5));          // Stremio hesabı, Trakt, GitHub (CORS'suz)
        else if (m.StartsWith("proto:")) ProtoSet(m.Substring(6));         // stremio:// bağlantıları
        else if (m.StartsWith("remote:")) RemoteSet(m.Substring(7) == "on"); // telefondan kumanda
        else if (m == "syncpick") SyncPick();
        else if (m.StartsWith("syncread:")) SyncRead(m.Substring(9));
        else if (m.StartsWith("syncwrite:")) SyncWrite(m.Substring(10));
        else if (m.StartsWith("upddl:")) DownloadUpdate(m.Substring(6));     // güncellemeyi arka planda indir
        else if (m == "updapply") { LaunchUpdater(true); if (updLaunched) Close(); }   // "Yeniden başlat"
        // --- YENİ: Google üzerinden akış arama komutu ---
    }

    void Post(string msg)
    {
        if (web == null || web.CoreWebView2 == null) return;
        try { web.CoreWebView2.PostWebMessageAsString(msg); } catch { }
    }

    void PostState() { Post(WindowState == FormWindowState.Maximized ? "maximized" : "normal"); }

    static void OpenExternal(string url)
    {
        if (url != null && (url.StartsWith("https://") || url.StartsWith("http://")))
            try { Process.Start(url); } catch { }
    }

    // ---------------- ad blocker ----------------
    static HashSet<string> adHosts = new HashSet<string>();
    static int blocked;
    // tanı kaydı: %LOCALAPPDATA%\VitrinPC\vitrin-tani.log (en fazla ~1 MB, sonra baştan)
    static int diagN;
    internal static void Diag(string m)
    {
        try
        {
            if (++diagN > 2000) return;
            string f = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VitrinPC", "vitrin-tani.log");
            Directory.CreateDirectory(Path.GetDirectoryName(f));
            if (File.Exists(f) && new FileInfo(f).Length > 1000000) File.Delete(f);
            File.AppendAllText(f, DateTime.Now.ToString("dd.MM HH:mm:ss ") + (m.Length > 1500 ? m.Substring(0, 1500) : m).Replace("\r", " ").Replace("\n", " ⏎ ") + Environment.NewLine);
        }
        catch { }
    }
    static void Log(string m) { try { File.AppendAllText(Path.Combine(Path.GetTempPath(), "vitrin-player.log"), DateTime.Now.ToString("HH:mm:ss ") + m + Environment.NewLine); } catch { } }

    static void LoadAdHosts()
    {
        try
        {
            var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var raw in File.ReadLines(Path.Combine(AppDir, "adhosts.txt")))
            {
                var l = raw.Trim();
                if (l.Length == 0 || l[0] == '#') continue;
                set.Add(l);
            }
            adHosts = set;
        }
        catch { }
    }

    static bool IsAd(string host)
    {
        var set = adHosts;
        if (set.Count == 0 || string.IsNullOrEmpty(host)) return false;
        while (true)
        {
            if (set.Contains(host)) return true;
            int i = host.IndexOf('.');
            if (i < 0) return false;
            host = host.Substring(i + 1);
            if (host.IndexOf('.') < 0) return false; // stop at the TLD
        }
    }

    // ---------------- CORS relay for official live-TV CDNs ----------------
    // Their HLS servers send no CORS headers, so hls.js (XHR) can't read them from our page.
    // For these hosts only, the exe makes the request itself and hands the bytes back with CORS allowed.
    static readonly string[] CorsHosts = { "daioncdn.net", "duhnet.tv", "medya.trt.com.tr" };
    // hosts of the channel being played (and the hosts its playlists point to), with the referer/UA the stream needs
    static readonly Dictionary<string, string[]> relayHosts = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
    static void AllowRelay(string host, string referer, string ua) { if (string.IsNullOrEmpty(host)) return; lock (relayHosts) relayHosts[host] = new[] { referer ?? "", ua ?? "" }; }
    static string[] RelayInfo(string host) { lock (relayHosts) { string[] v; return relayHosts.TryGetValue(host, out v) ? v : null; } }
    static bool IsCorsHost(string h) { if (RelayInfo(h) != null) return true; foreach (var x in CorsHosts) if (h == x || h.EndsWith("." + x)) return true; return false; }
    void AllowFromJs(string json)
    {
        try
        {
            var d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
            Uri u; if (!Uri.TryCreate(d["url"] as string, UriKind.Absolute, out u)) return;
            AllowRelay(u.Host, d.ContainsKey("ref") ? d["ref"] as string : null, d.ContainsKey("ua") ? d["ua"] as string : null);
        }
        catch { }
    }
    static string RefererFor(string host)
    {
        var info = RelayInfo(host); if (info != null && info[0] != "") return info[0];
        if (host.StartsWith("demiroren")) return "https://www.kanald.com.tr/";
        if (host.StartsWith("nowtv")) return "https://www.nowtv.com.tr/";
        if (host.StartsWith("tv8")) return "https://www.tv8.com.tr/";
        if (host.StartsWith("ciner")) return "https://www.showtv.com.tr/";
        if (host.StartsWith("tv2.")) return "https://www.teve2.com.tr/";
        if (host.EndsWith("duhnet.tv")) return "https://www.cnnturk.com/";
        if (host.EndsWith("medya.trt.com.tr")) return "https://www.trt.net.tr/";
        return null;
    }
    void AttachCorsRelay(CoreWebView2 c)
    {
        c.WebResourceRequested += (o, a) =>
        {
            if (a.Response != null) return;
            if (a.ResourceContext != CoreWebView2WebResourceContext.XmlHttpRequest && a.ResourceContext != CoreWebView2WebResourceContext.Fetch) return;
            Uri u;
            if (!Uri.TryCreate(a.Request.Uri, UriKind.Absolute, out u) || !IsCorsHost(u.Host)) return;
            const string cors = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Allow-Methods: GET, OPTIONS";
            if (a.Request.Method == "OPTIONS") { a.Response = c.Environment.CreateWebResourceResponse(null, 204, "No Content", cors); return; }
            var deferral = a.GetDeferral();
            Task.Run(() =>
            {
                byte[] data = null; int status = 502; string ctype = "application/octet-stream";
                try
                {
                    var req = (HttpWebRequest)WebRequest.Create(u);
                    req.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
                    var rf = RefererFor(u.Host); if (rf != null) req.Referer = rf;
                    var inf = RelayInfo(u.Host); if (inf != null && inf[1] != "") req.UserAgent = inf[1];
                    req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
                    req.Timeout = 20000;
                    using (var resp = (HttpWebResponse)req.GetResponse())
                    using (var ms = new MemoryStream())
                    {
                        status = (int)resp.StatusCode; ctype = resp.ContentType ?? ctype;
                        resp.GetResponseStream().CopyTo(ms); data = ms.ToArray();
                    }
                    // a playlist may point to other hosts (CDN shards): allow those too, with the same referer/UA
                    if (data.Length < 400000 && data.Length > 7 && Encoding.ASCII.GetString(data, 0, 7) == "#EXTM3U")
                    {
                        var parent = RelayInfo(u.Host);
                        foreach (var line in Encoding.UTF8.GetString(data).Split('\n'))
                        {
                            Uri lu; var l = line.Trim();
                            int q = l.IndexOf("URI=\""); if (q >= 0) { l = l.Substring(q + 5); int e2 = l.IndexOf('"'); if (e2 > 0) l = l.Substring(0, e2); }
                            if (l.StartsWith("http") && Uri.TryCreate(l, UriKind.Absolute, out lu) && RelayInfo(lu.Host) == null)
                                AllowRelay(lu.Host, parent != null ? parent[0] : RefererFor(u.Host), parent != null ? parent[1] : "");
                        }
                    }
                }
                catch (WebException ex) { var r = ex.Response as HttpWebResponse; if (r != null) status = (int)r.StatusCode; }
                catch { }
                BeginInvoke(new Action(() =>
                {
                    try { a.Response = c.Environment.CreateWebResourceResponse(data != null ? new MemoryStream(data) : null, status, status == 200 ? "OK" : "Error", cors + "\r\nContent-Type: " + ctype); } catch { }
                    deferral.Complete();
                }));
            });
        };
    }

    // ---------------- Windows notifications (new episodes) ----------------
    NotifyIcon tray;
    string trayTag;
    void Notify(string json)
    {
        Dictionary<string, object> n;
        try { n = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json); } catch { return; }
        if (tray == null)
        {
            tray = new NotifyIcon { Icon = Icon, Text = "Vitrin", Visible = true };
            tray.BalloonTipClicked += (s, e) => ShowFromTray(trayTag);
            tray.Click += (s, e) => ShowFromTray(null);
            FormClosed += (s, e) => { try { tray.Visible = false; tray.Dispose(); } catch { } };
        }
        trayTag = n.ContainsKey("tag") ? n["tag"] as string : null;
        tray.ShowBalloonTip(10000, n["title"] as string ?? "Vitrin", n["body"] as string ?? "", ToolTipIcon.None);
    }
    void ShowFromTray(string tag)
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        if (!string.IsNullOrEmpty(tag)) Post("open:" + tag);
    }

    static void AttachAdblock(CoreWebView2 c)
    {
        c.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        c.WebResourceRequested += (o, a) =>
        {
            Uri u;
            if (Uri.TryCreate(a.Request.Uri, UriKind.Absolute, out u) && IsAd(u.Host))
            {
                a.Response = c.Environment.CreateWebResourceResponse(null, 403, "Blocked", "");
                blocked++;
            }
        };
    }

    static string SiteOf(string host)
    {
        var p = (host ?? "").Split('.');
        return p.Length >= 2 ? p[p.Length - 2] + "." + p[p.Length - 1] : host;
    }

    // ---------------- free stream lookup ----------------
    // JustWatch's public GraphQL gives the provider's own page for a title (skips the TMDB/JustWatch landing pages).
    static readonly string[] NotWeb = { "justwatchtvbeta" };

    // all web offers (subscription, free, rent, buy) for a title, with the provider's own page
    void GetOffers(string json)
    {
        Dictionary<string, object> req;
        try { req = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json); } catch { return; }
        Task.Run(() =>
        {
            var list = new List<Dictionary<string, object>>();
            try
            {
                string type = req["type"] as string == "tv" ? "SHOW" : "MOVIE";
                string tmdb = Convert.ToString(req["id"]);
                string region = (req.ContainsKey("region") ? req["region"] as string : null) ?? "TR";
                var js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
                const string Q = "query($c:Country!,$q:String!,$t:[ObjectType!]){popularTitles(country:$c,first:8,filter:{searchQuery:$q,objectTypes:$t}){edges{node{content(country:$c,language:\"tr\"){externalIds{tmdbId}} offers(country:$c,platform:WEB){monetizationType presentationType standardWebURL retailPrice(language:\"tr\") package{clearName technicalName}}}}}}";
                foreach (var k in new[] { "title", "orig" })
                {
                    var title = req.ContainsKey(k) ? req[k] as string : null;
                    if (string.IsNullOrEmpty(title) || list.Count > 0) continue;
                    string body = js.Serialize(new Dictionary<string, object> { { "query", Q }, { "variables", new Dictionary<string, object> { { "c", region }, { "q", title }, { "t", new[] { type } } } } });
                    string resp;
                    using (var wc = new WebClient()) { wc.Encoding = Encoding.UTF8; wc.Headers[HttpRequestHeader.ContentType] = "application/json"; wc.Headers[HttpRequestHeader.UserAgent] = "Mozilla/5.0"; resp = wc.UploadString("https://apis.justwatch.com/graphql", body); }
                    var root = js.Deserialize<Dictionary<string, object>>(resp);
                    var edges = (((root["data"] as Dictionary<string, object>)["popularTitles"] as Dictionary<string, object>)["edges"]) as System.Collections.ArrayList;
                    foreach (Dictionary<string, object> edge in edges)
                    {
                        var node = edge["node"] as Dictionary<string, object>;
                        var content = node["content"] as Dictionary<string, object>;
                        var ext = content == null ? null : content["externalIds"] as Dictionary<string, object>;
                        if (ext == null || Convert.ToString(ext["tmdbId"]) != tmdb) continue;
                        var seen = new HashSet<string>();
                        foreach (Dictionary<string, object> of in (System.Collections.ArrayList)node["offers"])
                        {
                            string url = of["standardWebURL"] as string; var pkg = of["package"] as Dictionary<string, object>;
                            string name = pkg["clearName"] as string, mon = of["monetizationType"] as string;
                            if (string.IsNullOrEmpty(url) || !seen.Add(name + mon)) continue;
                            list.Add(new Dictionary<string, object> { { "name", name }, { "type", mon }, { "url", url }, { "price", of["retailPrice"] as string ?? "" } });
                        }
                        break;
                    }
                }
            }
            catch { }
            string msg = "offers:" + new JavaScriptSerializer().Serialize(new Dictionary<string, object> { { "id", Convert.ToString(req["id"]) }, { "offers", list } });
            BeginInvoke(new Action(() => Post(msg)));
        });
    }

    static string ResolveFree(Dictionary<string, object> req, out string provider)
    {
        provider = null;
        string type = req["type"] as string == "tv" ? "SHOW" : "MOVIE";
        string tmdb = Convert.ToString(req["id"]);
        string region = (req.ContainsKey("region") ? req["region"] as string : null) ?? "TR";
        var titles = new List<string>();
        foreach (var k in new[] { "title", "orig" }) { var t = req.ContainsKey(k) ? req[k] as string : null; if (!string.IsNullOrEmpty(t) && !titles.Contains(t)) titles.Add(t); }
        var js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        const string Q = "query($c:Country!,$q:String!,$t:[ObjectType!]){popularTitles(country:$c,first:8,filter:{searchQuery:$q,objectTypes:$t}){edges{node{content(country:$c,language:\"tr\"){externalIds{tmdbId}} offers(country:$c,platform:WEB){monetizationType presentationType standardWebURL package{technicalName clearName}}}}}}";
        foreach (var title in titles)
        {
            string body = js.Serialize(new Dictionary<string, object> {
                { "query", Q }, { "variables", new Dictionary<string, object> { { "c", region }, { "q", title }, { "t", new[] { type } } } } });
            string resp;
            using (var wc = new WebClient())
            {
                wc.Encoding = Encoding.UTF8;
                wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                wc.Headers[HttpRequestHeader.UserAgent] = "Mozilla/5.0";
                resp = wc.UploadString("https://apis.justwatch.com/graphql", body);
            }
            var root = js.Deserialize<Dictionary<string, object>>(resp);
            var edges = (((root["data"] as Dictionary<string, object>)["popularTitles"] as Dictionary<string, object>)["edges"]) as System.Collections.ArrayList;
            foreach (Dictionary<string, object> edge in edges)
            {
                var node = edge["node"] as Dictionary<string, object>;
                var content = node["content"] as Dictionary<string, object>;
                var ext = content == null ? null : content["externalIds"] as Dictionary<string, object>;
                if (ext == null || Convert.ToString(ext["tmdbId"]) != tmdb) continue;
                string best = null; int bestScore = -1;
                foreach (Dictionary<string, object> of in (System.Collections.ArrayList)node["offers"])
                {
                    string mon = of["monetizationType"] as string, url = of["standardWebURL"] as string;
                    var pkg = of["package"] as Dictionary<string, object>;
                    string tech = pkg["technicalName"] as string;
                    if ((mon != "FREE" && mon != "ADS") || string.IsNullOrEmpty(url) || Array.IndexOf(NotWeb, tech) >= 0) continue;
                    string pres = of["presentationType"] as string;
                    int score = pres == "_4K" ? 3 : pres == "HD" ? 2 : 1;
                    if (score > bestScore) { bestScore = score; best = url; provider = pkg["clearName"] as string; }
                }
                return best;
            }
        }
        return null;
    }

    void StartPlay(string json)
    {
        Dictionary<string, object> req;
        try { req = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json); } catch { return; }
        string fallback = req.ContainsKey("fallback") ? req["fallback"] as string : null;
        Task.Run(() =>
        {
            string provider = null, url = null;
            try { url = ResolveFree(req, out provider); } catch { }
            BeginInvoke(new Action(() =>
            {
                if (url != null) { Post("playstatus:open:" + provider); OpenBrowser(url, true); }
                else if (fallback != null) { Post("playstatus:fallback"); OpenBrowser(fallback, false); }
                else Post("playstatus:none");
            }));
        });
    }





    // ---------------- external player for addon streams (VLC / mpv / PotPlayer / MPC) ----------------
    // The built-in <video> can't do MKV/HEVC/DTS or send custom headers; a real player can.
    static List<Dictionary<string, object>> FindPlayers()
    {
        var list = new List<Dictionary<string, object>>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var cands = new List<string[]> {
            new[] { "VLC", Path.Combine(pf, @"VideoLAN\VLC\vlc.exe") },
            new[] { "VLC", Path.Combine(pf86, @"VideoLAN\VLC\vlc.exe") },
            new[] { "mpv", Path.Combine(pf, @"mpv\mpv.exe") },
            new[] { "mpv", Path.Combine(local, @"Programs\mpv\mpv.exe") },
            new[] { "mpv", Path.Combine(home, @"scoop\apps\mpv\current\mpv.exe") },
            new[] { "PotPlayer", Path.Combine(pf, @"DAUM\PotPlayer\PotPlayerMini64.exe") },
            new[] { "PotPlayer", Path.Combine(pf86, @"DAUM\PotPlayer\PotPlayerMini.exe") },
            new[] { "MPC-HC", Path.Combine(pf, @"MPC-HC\mpc-hc64.exe") },
            new[] { "MPC-HC", Path.Combine(pf86, @"MPC-HC\mpc-hc.exe") },
            new[] { "MPC-BE", Path.Combine(pf, @"MPC-BE x64\mpc-be64.exe") },
        };
        // installed with winget / choco / by hand and put on PATH
        foreach (var raw in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            var dir = raw.Trim().Trim('"');
            if (dir.Length == 0) continue;
            try { cands.Add(new[] { "mpv", Path.Combine(dir, "mpv.exe") }); cands.Add(new[] { "VLC", Path.Combine(dir, "vlc.exe") }); } catch { }
        }
        foreach (var c in cands)
        {
            try { if (File.Exists(c[1]) && seen.Add(Path.GetFullPath(c[1]))) list.Add(new Dictionary<string, object> { { "name", c[0] }, { "path", c[1] } }); } catch { }
        }
        return list;
    }

    static string Clean(string s) { return (s ?? "").Replace("\"", "").Replace("\r", " ").Replace("\n", " ").Trim().TrimEnd('\\'); }
    static string Arg(Dictionary<string, object> d, string k) { return d.ContainsKey(k) && d[k] is string ? Clean((string)d[k]) : ""; }

    void PlayExternal(string json)
    {
        Dictionary<string, object> d;
        try { d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json); } catch { return; }
        string url = Arg(d, "url");
        Uri u;
        if (!Uri.TryCreate(url, UriKind.Absolute, out u) || (u.Scheme != "https" && u.Scheme != "http")) { Post("extstatus:bad"); return; }
        // only a player we found ourselves: the page can name one, but not an arbitrary program
        string want = Arg(d, "player"), exe = null, name = null;
        var found = FindPlayers();
        foreach (var p in found)
            if (want != "" && string.Equals((string)p["path"], want, StringComparison.OrdinalIgnoreCase)) { exe = (string)p["path"]; name = (string)p["name"]; }
        if (exe == null && found.Count > 0) { exe = (string)found[0]["path"]; name = (string)found[0]["name"]; }
        if (exe == null) { Post("extstatus:none"); return; }
        string title = Arg(d, "title"), ua = Arg(d, "ua"), rf = Arg(d, "ref"), q = "\"" + url + "\"", args;
        string file = Path.GetFileNameWithoutExtension(exe).ToLowerInvariant();
        if (file == "vlc")
            args = "--fullscreen" + (title != "" ? " --meta-title=\"" + title + "\"" : "") + (ua != "" ? " --http-user-agent=\"" + ua + "\"" : "") + (rf != "" ? " --http-referrer=\"" + rf + "\"" : "") + " " + q;
        else if (file == "mpv")
            args = "--fs" + (title != "" ? " --force-media-title=\"" + title + "\"" : "") + (ua != "" ? " --user-agent=\"" + ua + "\"" : "") + (rf != "" ? " --referrer=\"" + rf + "\"" : "") + " " + q;
        else if (file.StartsWith("mpc")) args = q + " /fullscreen";
        else args = q;
        try { Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = false }); Post("extstatus:ok:" + name); }
        catch (Exception ex) { Log("ext fail " + ex.Message); Post("extstatus:fail"); }
    }


    // ---------------- Vitrin player (libmpv) ----------------
    MpvPlayer player;
    static Dictionary<string, object> J(string json) { try { return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json); } catch { return null; } }
    static string S(Dictionary<string, object> d, string k) { return d != null && d.ContainsKey(k) && d[k] is string ? (string)d[k] : ""; }
    static double N(Dictionary<string, object> d, string k) { try { return d != null && d.ContainsKey(k) && d[k] != null ? Convert.ToDouble(d[k], System.Globalization.CultureInfo.InvariantCulture) : 0; } catch { return 0; } }

    void SendCaps()
    {
        Task.Run(() =>
        {
            bool eng = File.Exists(EnginePath) || PortOpen(EnginePort);
            string msg = "caps:" + new JavaScriptSerializer().Serialize(new Dictionary<string, object> { { "mpv", MpvPlayer.Available }, { "engine", eng }, { "version", Version }, { "commit", Commit }, { "proto", ProtoIsOurs() }, { "updready", UpdReady }, { "ram", RamGB() } });
            BeginInvoke(new Action(() => Post(msg)));
        });
    }
    void StartMpv(string json)
    {
        var d = J(json); if (d == null) return;
        string url = S(d, "url"); Uri u;
        if (!Uri.TryCreate(url, UriKind.Absolute, out u) || (u.Scheme != "https" && u.Scheme != "http")) return;
        if (player == null || player.Closed)
        {
            try { player = new MpvPlayer(this, Post); }
            catch (Exception ex) { Log("mpv init " + ex.Message); player = null; Post("mpverr:init"); return; }
        }
        string rf = S(d, "ref"); if (rf == "") rf = RefererFor(u.Host) ?? "";   // canlı TV CDN'leri
        player.Load(url, S(d, "title"), S(d, "key"), N(d, "start"), S(d, "ua"), rf, S(d, "alang"), S(d, "slang"), S(d, "sid"), S(d, "note"), S(d, "info"), S(d, "cache"));
    }
    void MpvMsg(string json)
    {
        var d = J(json); if (d == null || player == null || player.Closed) return;
        string name = S(d, "name");
        if (name != "vitrin-info" && name != "vitrin-skip") return;
        player.Msg(S(d, "key"), name, S(d, "arg"));
    }
    void MpvSubs(string json)
    {
        var d = J(json); if (d == null || player == null || player.Closed) return;
        var list = new List<Dictionary<string, object>>();
        var arr = d.ContainsKey("subs") ? d["subs"] as System.Collections.ArrayList : null;
        if (arr != null) foreach (var o in arr) { var x = o as Dictionary<string, object>; if (x != null) list.Add(x); }
        player.Subs(S(d, "key"), list, S(d, "pref"));
    }
    void MpvOsd(string json)
    {
        var d = J(json); if (d == null || player == null || player.Closed || S(d, "key") != player.Key) return;
        player.Osd(S(d, "text"), (int)Math.Max(500, N(d, "ms")));
    }

    // ---------------- torrent engine (Rivulet Engine, MIT — open replacement for Stremio's server) ----------------
    // Reuses a server already on 127.0.0.1:11470 (Stremio / Stremio Service); otherwise starts engine\rivulet-engine.exe, loopback only.
    const int EnginePort = 11470;
    static string EnginePath { get { return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "engine", "rivulet-engine.exe"); } }
    static Process engineProc;
    static bool PortOpen(int port)
    {
        try
        {
            using (var c = new System.Net.Sockets.TcpClient())
            {
                var ar = c.BeginConnect("127.0.0.1", port, null, null);
                if (!ar.AsyncWaitHandle.WaitOne(500)) return false;
                c.EndConnect(ar); return c.Connected;
            }
        }
        catch { return false; }
    }
    static readonly object engineGate = new object();
    static bool EnsureEngine()
    {
        lock (engineGate)
        {
            if (PortOpen(EnginePort)) return true;
            if (!File.Exists(EnginePath)) return false;
            if (engineProc == null || engineProc.HasExited)
            {
                string data = EngineData;
                Directory.CreateDirectory(data);
                var psi = new ProcessStartInfo(EnginePath) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(EnginePath) };
                psi.EnvironmentVariables["BIND_ADDRESS"] = "127.0.0.1";   // never reachable from the network
                psi.EnvironmentVariables["HTTP_PORT"] = EnginePort.ToString();
                psi.EnvironmentVariables["HTTPS_PORT"] = "0";
                psi.EnvironmentVariables["APP_PATH"] = data;
                psi.EnvironmentVariables["RIVULET_ENABLE_DLNA"] = "1";   // /casting: ağdaki akıllı televizyonlar (DLNA)
                try { engineProc = Process.Start(psi); } catch (Exception ex) { Log("engine start " + ex.Message); return false; }
            }
            for (int i = 0; i < 40; i++) { if (PortOpen(EnginePort)) { ApplyEngineSettings(); if (boosted) try { engineProc.PriorityClass = ProcessPriorityClass.AboveNormal; } catch { } return true; } System.Threading.Thread.Sleep(250); }
            return false;
        }
    }
    static void StopEngine() { try { if (engineProc != null && !engineProc.HasExited) engineProc.Kill(); } catch { } }

    void ResolveTorrent(string json)
    {
        var d = J(json); if (d == null) return;
        string ih = S(d, "ih").ToLowerInvariant(), key = S(d, "key");
        if (!System.Text.RegularExpressions.Regex.IsMatch(ih, "^[0-9a-f]{40}$")) return;
        int idx = d.ContainsKey("idx") && d["idx"] != null ? (int)N(d, "idx") : -1;
        var sources = new List<string>();
        var arr = d.ContainsKey("sources") ? d["sources"] as System.Collections.ArrayList : null;
        if (arr != null) foreach (var o in arr) { var x = o as string; if (x != null && (x.StartsWith("tracker:") || x.StartsWith("dht:")) && sources.Count < 80) sources.Add(x); }
        if (sources.Count == 0) sources.Add("dht:" + ih);
        Task.Run(() =>
        {
            var res = new Dictionary<string, object> { { "key", key } };
            try
            {
                if (!EnsureEngine()) throw new Exception("engine");
                // create: adds the torrent, waits for its metadata and guesses the main video file
                var js = new JavaScriptSerializer();
                string body = js.Serialize(new Dictionary<string, object> {
                    { "torrent", new Dictionary<string, object> { { "infoHash", ih } } },
                    { "peerSearch", new Dictionary<string, object> { { "sources", sources }, { "min", 40 }, { "max", 200 } } },
                    { "guessFileIdx", new Dictionary<string, object>() } });
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + EnginePort + "/" + ih + "/create");
                req.Method = "POST"; req.ContentType = "application/json"; req.Timeout = 100000; req.Proxy = null;
                var b = Encoding.UTF8.GetBytes(body);
                using (var rs = req.GetRequestStream()) rs.Write(b, 0, b.Length);
                string resp;
                using (var r = (HttpWebResponse)req.GetResponse()) using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) resp = sr.ReadToEnd();
                var st = J(resp);
                if (idx < 0 && st != null && st.ContainsKey("guessedFileIdx") && st["guessedFileIdx"] != null) idx = (int)N(st, "guessedFileIdx");
                if (idx < 0) idx = 0;
                res["ok"] = true;
                res["url"] = "http://127.0.0.1:" + EnginePort + "/" + ih + "/" + idx;
            }
            catch (WebException ex)
            {
                var r = ex.Response as HttpWebResponse;
                res["ok"] = false; res["err"] = r != null && (int)r.StatusCode == 504 ? "metadata" : "engine";
            }
            catch (Exception ex) { res["ok"] = false; res["err"] = ex.Message == "engine" ? "noengine" : "engine"; }
            string msg = "torrent:" + new JavaScriptSerializer().Serialize(res);
            BeginInvoke(new Action(() => Post(msg)));
        });
    }


    // ---------------- bağlantı hızı ve önbellek ----------------
    [StructLayout(LayoutKind.Sequential)]
    class MemStatus { public uint len = 64, load; public ulong total, avail, totalPage, availPage, totalVirt, availVirt, availExt; }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx([In, Out] MemStatus m);
    static double RamGB() { try { var m = new MemStatus(); return GlobalMemoryStatusEx(m) ? Math.Round(m.total / 1073741824.0, 1) : 0; } catch { return 0; } }

    static string EngineData { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VitrinPC", "engine"); } }
    static string engineSettings;   // Vitrin'in torrent motoru ayarları (önbellek boyutu, bağlantı profili)
    static void ApplyEngineSettings()
    {
        string body = engineSettings;
        if (body == null || engineProc == null || engineProc.HasExited || !PortOpen(EnginePort)) return;   // Stremio'nun kendi sunucusuna dokunma
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + EnginePort + "/settings");
            req.Method = "POST"; req.ContentType = "application/json"; req.Timeout = 5000; req.Proxy = null;
            var b = Encoding.UTF8.GetBytes(body);
            using (var rs = req.GetRequestStream()) rs.Write(b, 0, b.Length);
            using (req.GetResponse()) { }
        }
        catch (Exception ex) { Log("engine settings " + ex.Message); }
    }
    void EngineSet(string json)
    {
        var d = J(json); if (d == null) return;
        var allow = new[] { "cacheSize", "btMaxConnections", "btDownloadSpeedSoftLimit", "btDownloadSpeedHardLimit", "btMinPeersForStable" };
        var o = new Dictionary<string, object>();
        foreach (var k in allow) if (d.ContainsKey(k)) o[k] = d[k];
        engineSettings = new JavaScriptSerializer().Serialize(o);
        Task.Run(() => ApplyEngineSettings());
    }

    static long DirSize(string dir)
    {
        long n = 0;
        try { foreach (var f in new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories)) try { n += f.Length; } catch { } } catch { }
        return n;
    }
    static string WebCacheDir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VitrinPC", "wv2", "EBWebView", "Default", "Cache"); } }
    void CacheInfo()
    {
        Task.Run(() =>
        {
            long eng = 0; int n = 0;
            try { foreach (var dd in Directory.GetDirectories(EngineData)) if (System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(dd), "^[0-9a-f]{40}$")) { eng += DirSize(dd); n++; } } catch { }
            long web = DirSize(WebCacheDir);
            string msg = "cacheinfo:" + new JavaScriptSerializer().Serialize(new Dictionary<string, object> { { "engine", eng }, { "torrents", n }, { "web", web }, { "ram", RamGB() } });
            BeginInvoke(new Action(() => Post(msg)));
        });
    }
    async void CacheClear()
    {
        if (player != null && !player.Closed) { Post("cacheinfo:{\"err\":\"Önce oynatıcıyı kapat\"}"); return; }
        try { if (web != null && web.CoreWebView2 != null) await web.CoreWebView2.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache); } catch (Exception ex) { Log("webcache " + ex.Message); }
        await Task.Run(() =>
        {
            bool ours = engineProc != null && !engineProc.HasExited;
            if (ours) { StopEngine(); System.Threading.Thread.Sleep(800); }   // açık dosyalar bırakılsın; motor gerekince yeniden açılır
            try
            {
                foreach (var dd in Directory.GetDirectories(EngineData))
                    if (System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(dd), "^[0-9a-f]{40}$")) try { Directory.Delete(dd, true); } catch (Exception ex) { Log("cache del " + ex.Message); }
            }
            catch { }
        });
        CacheInfo();
    }

    // internet hızı: birkaç paralel indirme, 8 saniye. Birden çok sunucu: biri engellerse / yanıt vermezse sıradaki.
    static readonly string[] SpeedUrls = {
        "https://speed.cloudflare.com/__down?bytes=25000000",
        "https://fsn1-speed.hetzner.com/100MB.bin",
        "https://proof.ovh.net/files/100Mb.dat",
        "http://speedtest.tele2.net/100MB.zip" };
    static bool speedBusy;
    static HttpWebRequest SpeedReq(string url)
    {
        var rq = (HttpWebRequest)WebRequest.Create(url);
        rq.Timeout = 8000; rq.ReadWriteTimeout = 8000; rq.UserAgent = MpvPlayer.UA; rq.KeepAlive = false;
        rq.AutomaticDecompression = DecompressionMethods.None;
        if (url.Contains("cloudflare")) rq.Referer = "https://speed.cloudflare.com/";
        return rq;
    }
    void SpeedTest()
    {
        if (speedBusy) return;
        speedBusy = true;
        Task.Run(() =>
        {
            var res = new Dictionary<string, object>();
            var errs = new List<string>();
            try
            {
                ServicePointManager.DefaultConnectionLimit = Math.Max(ServicePointManager.DefaultConnectionLimit, 32);
                // çalışan ilk sunucu: ilk 64 KB'ı gerçekten indirebildiğimiz
                string src = null; double ping = -1;
                foreach (var u in SpeedUrls)
                {
                    try
                    {
                        var sw0 = Stopwatch.StartNew();
                        var rq = SpeedReq(u);
                        using (var r = rq.GetResponse()) using (var st = r.GetResponseStream())
                        {
                            ping = sw0.Elapsed.TotalMilliseconds;
                            var buf = new byte[65536]; int got = 0, n;
                            while (got < 65536 && (n = st.Read(buf, 0, buf.Length)) > 0) got += n;
                            if (got < 65536) throw new Exception("kısa yanıt " + got);
                        }
                        src = u; break;
                    }
                    catch (Exception ex) { errs.Add(new Uri(u).Host + ": " + ex.Message); Log("speed " + u + " " + ex.Message); }
                }
                if (src == null) throw new Exception("Hız sunucularına ulaşılamadı (" + string.Join(" · ", errs) + ")");
                // gecikme: açık bağlantı üzerinden küçük istekler, en kısası (ilk istekteki TLS el sıkışması sayılmasın)
                try
                {
                    string pu = src.Contains("cloudflare") ? "https://speed.cloudflare.com/__down?bytes=0" : src;
                    double best = double.MaxValue;
                    for (int i = 0; i < 4; i++)
                    {
                        var rq = SpeedReq(pu); rq.KeepAlive = true; rq.Method = src.Contains("cloudflare") ? "GET" : "HEAD";
                        var sw1 = Stopwatch.StartNew();
                        using (var r = rq.GetResponse()) { }
                        if (i > 0) best = Math.Min(best, sw1.Elapsed.TotalMilliseconds);
                    }
                    if (best < double.MaxValue) ping = best;
                }
                catch { }
                long total = 0; var sw = Stopwatch.StartNew(); double limit = 8.0;
                var tasks = new List<Task>();
                for (int i = 0; i < 6; i++)
                    tasks.Add(Task.Run(() =>
                    {
                        while (sw.Elapsed.TotalSeconds < limit)   // dosya biterse yeniden iste
                        {
                            try
                            {
                                using (var r = SpeedReq(src).GetResponse()) using (var s = r.GetResponseStream())
                                {
                                    var buf = new byte[65536]; int n;
                                    while (sw.Elapsed.TotalSeconds < limit && (n = s.Read(buf, 0, buf.Length)) > 0) System.Threading.Interlocked.Add(ref total, n);
                                }
                            }
                            catch (Exception ex) { lock (errs) errs.Add(ex.Message); System.Threading.Thread.Sleep(300); }
                        }
                    }));
                double lastP = 0;
                while (!Task.WaitAll(tasks.ToArray(), 500))
                {
                    double t = sw.Elapsed.TotalSeconds;
                    if (t - lastP >= 1) { lastP = t; double mb = System.Threading.Interlocked.Read(ref total) * 8 / 1e6 / Math.Max(0.5, t);
                        string pm = "speed:" + new JavaScriptSerializer().Serialize(new Dictionary<string, object> { { "p", Math.Min(1, t / limit) }, { "mbps", Math.Round(mb, 1) } });
                        BeginInvoke(new Action(() => Post(pm))); }
                }
                double secs = Math.Max(0.5, Math.Min(sw.Elapsed.TotalSeconds, limit + 0.5));
                res["ok"] = total > 100000; res["mbps"] = Math.Round(total * 8 / 1e6 / secs, 1); res["ping"] = Math.Round(ping);
                res["src"] = new Uri(src).Host;
                if (total <= 100000) res["err"] = "Yeterli veri indirilemedi" + (errs.Count > 0 ? " (" + errs[errs.Count - 1] + ")" : "");
            }
            catch (Exception ex) { res["ok"] = false; res["err"] = ex.Message; }
            speedBusy = false;
            string msg = "speed:" + new JavaScriptSerializer().Serialize(res);
            BeginInvoke(new Action(() => Post(msg)));
        });
    }

    // ---------------- oynatırken öncelik ----------------
    // Video açıkken (Vitrin oynatıcısı ya da televizyona gönderme) Vitrin'i ve torrent motorunu "normalin üstü"
    // önceliğe alır, Windows'un güç tasarrufu kısıtlamasını (EcoQoS) kaldırır ve bilgisayarın / ekranın uykuya
    // geçmesini engeller. Oynatma bitince hepsi eski haline döner. (Ağ önceliği değil: indirmeyi modem paylaştırır.)
    [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint flags);
    [StructLayout(LayoutKind.Sequential)] struct PowerThrottling { public uint Version, ControlMask, StateMask; }
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetProcessInformation(IntPtr h, int cls, ref PowerThrottling info, uint size);
    internal static bool boostPref = true, boostPlayer, boostCast, boosted;
    internal static void BoostUpdate()   // UI iş parçacığında çağrılır (SetThreadExecutionState iş parçacığına bağlı)
    {
        bool on = boostPref && (boostPlayer || boostCast);
        if (on == boosted) return;
        boosted = on;
        var pr = on ? ProcessPriorityClass.AboveNormal : ProcessPriorityClass.Normal;
        try { Process.GetCurrentProcess().PriorityClass = pr; } catch (Exception ex) { Log("boost self " + ex.Message); }
        try { if (engineProc != null && !engineProc.HasExited) engineProc.PriorityClass = pr; } catch (Exception ex) { Log("boost engine " + ex.Message); }
        try
        {
            var t = new PowerThrottling { Version = 1, ControlMask = on ? 1u : 0u, StateMask = 0 };   // 1 = EXECUTION_SPEED: kısma kapalı
            SetProcessInformation(Process.GetCurrentProcess().Handle, 4, ref t, (uint)Marshal.SizeOf(typeof(PowerThrottling)));
        }
        catch { }
        try { SetThreadExecutionState(on ? 0x80000003u : 0x80000000u); } catch { }   // ES_CONTINUOUS | SYSTEM_REQUIRED | DISPLAY_REQUIRED
        Log("boost " + (on ? "on" : "off"));
    }
    void BoostMsg(string v)
    {
        if (v == "pref:on") boostPref = true; else if (v == "pref:off") boostPref = false;
        else if (v == "cast:on") boostCast = true; else if (v == "cast:off") boostCast = false;
        BoostUpdate();
    }

    // ---------------- televizyona gönder (DLNA) ----------------
    // Torrent motoru ağdaki akıllı televizyonları bulur ve onlara "şunu oynat" der. Televizyon görüntüyü
    // bizim küçük ağ aktarıcımızdan çeker: motor yalnızca 127.0.0.1'de dinler, eklenti adresleri de çoğu
    // televizyonun açamadığı https ya da özel başlık isteyen adresler olabilir. Adresler tahmin edilemez
    // jetonlarla açılır ve yalnızca Vitrin'in gönderdiği yayınları verir.
    const int CastPort = 8788;
    static System.Net.Sockets.TcpListener castSrv;
    static int castPortUsed;
    static readonly Dictionary<string, string[]> castMap = new Dictionary<string, string[]>();   // jeton → adres, ua, referer, dosya adı
    static readonly List<string> castOrder = new List<string>();

    void Cast(string json)
    {
        var d = J(json); if (d == null) return;
        string op = S(d, "op"), id = S(d, "id"), rid = S(d, "rid");
        Task.Run(() =>
        {
            var res = new Dictionary<string, object> { { "op", op }, { "rid", rid }, { "id", id } };
            var js = new JavaScriptSerializer();
            try
            {
                if (!EnsureEngine()) throw new Exception("Torrent motoru bulunamadı");
                string bse = "http://127.0.0.1:" + EnginePort + "/casting";
                if (op == "list") res["devices"] = js.DeserializeObject(EngineGet(bse, 25000));
                else
                {
                    if (!System.Text.RegularExpressions.Regex.IsMatch(id, "^[A-Za-z0-9:._-]{1,200}$")) throw new Exception("cihaz");
                    string pl = bse + "/" + Uri.EscapeDataString(id) + "/player";
                    var ic = System.Globalization.CultureInfo.InvariantCulture;
                    if (op == "play")
                    {
                        string url = S(d, "url"); Uri u;
                        if (!Uri.TryCreate(url, UriKind.Absolute, out u) || (u.Scheme != "http" && u.Scheme != "https")) throw new Exception("adres");
                        string lan = CastUrl(url, S(d, "ua"), S(d, "ref"));
                        long ms = (long)(Math.Max(0, N(d, "time")) * 1000);
                        res["lan"] = lan;
                        res["r"] = js.DeserializeObject(EngineGet(pl + "?source=" + Uri.EscapeDataString(lan) + "&time=" + ms, 30000));
                    }
                    else if (op == "status") res["r"] = js.DeserializeObject(EngineGet(pl + "/status", 12000));
                    else if (op == "pause" || op == "play2" || op == "stop") res["r"] = js.DeserializeObject(EngineGet(pl + "/" + (op == "play2" ? "play" : op), 12000));
                    else if (op == "seek") res["r"] = js.DeserializeObject(EngineGet(pl + "/seek?time=" + ((long)Math.Max(0, N(d, "time"))).ToString(ic), 12000));
                    else throw new Exception("komut");
                }
                res["ok"] = true;
            }
            catch (WebException ex)
            {
                string body = "";
                try { if (ex.Response != null) using (var sr = new StreamReader(ex.Response.GetResponseStream(), Encoding.UTF8)) body = sr.ReadToEnd(); } catch { }
                var e = J(body);
                res["ok"] = false; res["err"] = e != null && S(e, "error") != "" ? S(e, "error") : ex.Message;
            }
            catch (Exception ex) { res["ok"] = false; res["err"] = ex.Message; }
            string msg = "cast:" + js.Serialize(res);
            BeginInvoke(new Action(() => Post(msg)));
        });
    }
    static string EngineGet(string url, int timeout)
    {
        var req = (HttpWebRequest)WebRequest.Create(url); req.Timeout = timeout; req.ReadWriteTimeout = timeout; req.Proxy = null;
        using (var r = (HttpWebResponse)req.GetResponse()) using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) return sr.ReadToEnd();
    }
    static string CastUrl(string url, string ua, string rf)
    {
        lock (castMap)
        {
            if (castSrv == null)
            {
                ServicePointManager.DefaultConnectionLimit = Math.Max(ServicePointManager.DefaultConnectionLimit, 32);
                foreach (int port in new[] { CastPort, 0 })
                {
                    try { castSrv = new System.Net.Sockets.TcpListener(IPAddress.Any, port); castSrv.Start(); break; }
                    catch (Exception ex) { Log("cast listen " + ex.Message); castSrv = null; }
                }
                if (castSrv == null) throw new Exception("Ağ aktarıcısı açılamadı");
                castPortUsed = ((IPEndPoint)castSrv.LocalEndpoint).Port;
                var th = new System.Threading.Thread(CastLoop); th.IsBackground = true; th.Start();
            }
            var rb = new byte[12]; using (var rng = System.Security.Cryptography.RandomNumberGenerator.Create()) rng.GetBytes(rb);
            string tok = BitConverter.ToString(rb).Replace("-", "").ToLowerInvariant();
            string ext = Path.GetExtension(new Uri(url).AbsolutePath).ToLowerInvariant();
            if (!System.Text.RegularExpressions.Regex.IsMatch(ext, "^\\.(mp4|mkv|avi|webm|m4v|mov|ts|m3u8|mpd)$")) ext = url.StartsWith("http://127.0.0.1:" + EnginePort + "/") ? ".mkv" : ".mp4";
            string name = "vitrin" + ext;
            castMap[tok] = new[] { url, ua ?? "", rf ?? "", name };
            castOrder.Add(tok);
            while (castOrder.Count > 30) { castMap.Remove(castOrder[0]); castOrder.RemoveAt(0); }
            return "http://" + LanIp() + ":" + castPortUsed + "/v/" + tok + "/" + name;
        }
    }
    static void CastLoop()
    {
        var l = castSrv;
        while (true)
        {
            System.Net.Sockets.TcpClient c;
            try { c = l.AcceptTcpClient(); } catch { return; }
            var cl = c;
            var th = new System.Threading.Thread(() => CastServe(cl)); th.IsBackground = true; th.Start();
        }
    }
    static void CastServe(System.Net.Sockets.TcpClient c)
    {
        try
        {
            using (c)
            {
                c.ReceiveTimeout = 15000; c.SendTimeout = 60000;
                var ns = c.GetStream();
                var buf = new byte[8192]; int n = 0;
                while (n < buf.Length) { int r = ns.Read(buf, n, buf.Length - n); if (r <= 0) break; n += r; if (Encoding.ASCII.GetString(buf, 0, n).Contains("\r\n\r\n")) break; }
                var lines = Encoding.ASCII.GetString(buf, 0, n).Split(new[] { "\r\n" }, StringSplitOptions.None);
                var parts = lines[0].Split(' ');
                Action<int, string> fail = (code, text) => { var b = Encoding.ASCII.GetBytes("HTTP/1.1 " + code + " " + text + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); ns.Write(b, 0, b.Length); };
                if (parts.Length < 2 || (parts[0] != "GET" && parts[0] != "HEAD")) { fail(405, "Method Not Allowed"); return; }
                string range = null;
                foreach (var h in lines) { int i = h.IndexOf(':'); if (i > 0 && h.Substring(0, i).Trim().ToLowerInvariant() == "range") range = h.Substring(i + 1).Trim(); }
                string path = parts[1]; int qi = path.IndexOf('?'); string query = qi >= 0 ? path.Substring(qi) : ""; if (qi >= 0) path = path.Substring(0, qi);
                var seg = path.Split(new[] { '/' }, 4);   // "", "v", jeton, geri kalan
                string[] info = null;
                if (seg.Length == 4 && seg[1] == "v") lock (castMap) castMap.TryGetValue(seg[2], out info);
                if (info == null) { fail(404, "Not Found"); return; }
                string target = seg[3] == info[3] ? info[0] : new Uri(new Uri(info[0]), seg[3] + query).ToString();   // HLS parçaları: asıl adrese göre
                var req = (HttpWebRequest)WebRequest.Create(target);
                req.Method = parts[0]; req.Timeout = 120000; req.ReadWriteTimeout = 120000; req.AllowAutoRedirect = true;
                req.UserAgent = info[1] != "" ? info[1] : MpvPlayer.UA;
                if (info[2] != "") req.Referer = info[2];
                if (req.RequestUri.IsLoopback) req.Proxy = null;
                if (range != null)
                {
                    var m = System.Text.RegularExpressions.Regex.Match(range, "^bytes=(\\d*)-(\\d*)$");
                    if (m.Success && m.Groups[1].Value != "" && m.Groups[2].Value != "") req.AddRange(long.Parse(m.Groups[1].Value), long.Parse(m.Groups[2].Value));
                    else if (m.Success && m.Groups[1].Value != "") req.AddRange(long.Parse(m.Groups[1].Value));
                    else if (m.Success && m.Groups[2].Value != "") req.AddRange(-long.Parse(m.Groups[2].Value));
                }
                HttpWebResponse resp;
                try { resp = (HttpWebResponse)req.GetResponse(); }
                catch (WebException ex) { resp = ex.Response as HttpWebResponse; if (resp == null) { fail(502, "Bad Gateway"); return; } }
                using (resp)
                {
                    int code = (int)resp.StatusCode;
                    string ct = resp.ContentType;
                    if (string.IsNullOrEmpty(ct) || ct.StartsWith("application/octet-stream"))
                        ct = info[3].EndsWith(".mkv") ? "video/x-matroska" : info[3].EndsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp4";
                    var sb = new StringBuilder();
                    sb.Append("HTTP/1.1 ").Append(code).Append(' ').Append(code == 206 ? "Partial Content" : code == 200 ? "OK" : resp.StatusDescription).Append("\r\n");
                    sb.Append("Content-Type: ").Append(ct).Append("\r\n");
                    if (resp.ContentLength >= 0) sb.Append("Content-Length: ").Append(resp.ContentLength).Append("\r\n");
                    string cr = resp.Headers["Content-Range"]; if (!string.IsNullOrEmpty(cr)) sb.Append("Content-Range: ").Append(cr).Append("\r\n");
                    sb.Append("Accept-Ranges: bytes\r\n");
                    sb.Append("transferMode.dlna.org: Streaming\r\n");
                    sb.Append("contentFeatures.dlna.org: DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000\r\n");
                    sb.Append("Connection: close\r\n\r\n");
                    var hb = Encoding.ASCII.GetBytes(sb.ToString()); ns.Write(hb, 0, hb.Length);
                    if (parts[0] == "HEAD") return;
                    using (var rs = resp.GetResponseStream())
                    {
                        var b = new byte[65536]; int r;
                        while ((r = rs.Read(b, 0, b.Length)) > 0) ns.Write(b, 0, r);   // televizyon bağlantıyı kapatınca IOException ile biter
                    }
                }
            }
        }
        catch { }
    }

    // ---------------- in-player menus (mpv/scripts/vitrin.lua draws them) ----------------
    void MpvMenu(string json)
    {
        var d = J(json); if (d == null || player == null || player.Closed || S(d, "key") != player.Key) return;
        player.Menu(S(d, "kind"), S(d, "items"));
    }

    // ---------------- small HTTP bridge for APIs without CORS for our page ----------------
    static readonly string[] HttpHosts = { "api.strem.io", "api.trakt.tv", "api.github.com" };
    void HttpCall(string json)
    {
        var d = J(json); if (d == null) return;
        string id = S(d, "id"), url = S(d, "url"), method = S(d, "method") == "" ? "GET" : S(d, "method").ToUpperInvariant(), body = S(d, "body");
        Uri u;
        if (!Uri.TryCreate(url, UriKind.Absolute, out u) || u.Scheme != "https" || Array.IndexOf(HttpHosts, u.Host) < 0 || (method != "GET" && method != "POST" && method != "DELETE")) return;
        var headers = d.ContainsKey("headers") ? d["headers"] as Dictionary<string, object> : null;
        Task.Run(() =>
        {
            int status = 0; string resp = "";
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(u);
                req.Method = method; req.Timeout = 30000; req.UserAgent = "Vitrin/" + Version; req.Accept = "application/json";
                if (headers != null)
                    foreach (var kv in headers)
                    {
                        string v = kv.Value as string; if (v == null) continue;
                        if (kv.Key.Equals("Content-Type", StringComparison.OrdinalIgnoreCase)) req.ContentType = v;
                        else if (!kv.Key.Equals("User-Agent", StringComparison.OrdinalIgnoreCase) && !kv.Key.Equals("Accept", StringComparison.OrdinalIgnoreCase)) req.Headers[kv.Key] = v;
                    }
                if (method == "POST")
                {
                    if (req.ContentType == null) req.ContentType = "application/json";
                    var b = Encoding.UTF8.GetBytes(body);
                    using (var rs = req.GetRequestStream()) rs.Write(b, 0, b.Length);
                }
                using (var r = (HttpWebResponse)req.GetResponse()) using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) { status = (int)r.StatusCode; resp = sr.ReadToEnd(); }
            }
            catch (WebException ex)
            {
                var r = ex.Response as HttpWebResponse;
                if (r != null) { status = (int)r.StatusCode; try { using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) resp = sr.ReadToEnd(); } catch { } }
            }
            catch { }
            string msg = "httpres:" + new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(new Dictionary<string, object> { { "id", id }, { "status", status }, { "body", resp } });
            BeginInvoke(new Action(() => Post(msg)));
        });
    }

    // ---------------- single instance + stremio:// links ----------------
    string pendingArg;
    const string PipeName = "VitrinPC.pipe";
    static void SendToFirst(string arg)
    {
        try
        {
            using (var c = new System.IO.Pipes.NamedPipeClientStream(".", PipeName, System.IO.Pipes.PipeDirection.Out))
            {
                c.Connect(3000);
                var b = Encoding.UTF8.GetBytes(arg);
                c.Write(b, 0, b.Length); c.Flush();
            }
        }
        catch { }
    }
    void StartPipe()
    {
        var th = new System.Threading.Thread(() =>
        {
            while (true)
            {
                try
                {
                    using (var s = new System.IO.Pipes.NamedPipeServerStream(PipeName, System.IO.Pipes.PipeDirection.In))
                    {
                        s.WaitForConnection();
                        string msg;
                        using (var sr = new StreamReader(s, Encoding.UTF8)) msg = sr.ReadToEnd();
                        if (msg.Length > 0 && msg.Length < 4096) BeginInvoke(new Action(() => HandleArg(msg)));
                    }
                }
                catch { System.Threading.Thread.Sleep(500); }
            }
        });
        th.IsBackground = true; th.Start();
    }
    void HandleArg(string a)
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        if (a.StartsWith("stremio://", StringComparison.OrdinalIgnoreCase)) Post("install:" + a);
    }
    const string ProtoKey = @"Software\Classes\stremio";
    static string OurCommand { get { return "\"" + Application.ExecutablePath + "\" \"%1\""; } }
    static string ProtoCommand()
    {
        using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(ProtoKey + @"\shell\open\command"))
            return k == null ? null : k.GetValue("") as string;
    }
    static bool ProtoIsOurs() { try { return string.Equals(ProtoCommand(), OurCommand, StringComparison.OrdinalIgnoreCase); } catch { return false; } }
    void ProtoSet(string what)
    {
        try
        {
            var cu = Microsoft.Win32.Registry.CurrentUser;
            if (what == "on" && !ProtoIsOurs())
            {
                string prev = ProtoCommand();   // Stremio's own handler, given back when switched off
                using (var v = cu.CreateSubKey(@"Software\VitrinPC")) v.SetValue("PrevStremio", prev ?? "");
                using (var k = cu.CreateSubKey(ProtoKey)) { k.SetValue("", "URL:Stremio Protocol"); k.SetValue("URL Protocol", ""); }
                using (var k = cu.CreateSubKey(ProtoKey + @"\DefaultIcon")) k.SetValue("", "\"" + Application.ExecutablePath + "\",0");
                using (var k = cu.CreateSubKey(ProtoKey + @"\shell\open\command")) k.SetValue("", OurCommand);
            }
            else if (what == "off" && ProtoIsOurs())
            {
                string prev = null;
                using (var v = cu.OpenSubKey(@"Software\VitrinPC")) if (v != null) prev = v.GetValue("PrevStremio") as string;
                if (!string.IsNullOrEmpty(prev)) using (var k = cu.CreateSubKey(ProtoKey + @"\shell\open\command")) k.SetValue("", prev);
                else cu.DeleteSubKeyTree(ProtoKey, false);
            }
        }
        catch (Exception ex) { Log("proto " + ex.Message); }
        Post("proto:" + (ProtoIsOurs() ? "on" : "off"));
    }

    // ---------------- remote control from the phone (same Wi-Fi) ----------------
    // A tiny HTTP server on the LAN; every request needs the 6-digit PIN shown in Vitrin's settings.
    const int RemotePort = 8787;
    System.Net.Sockets.TcpListener remote;
    string remotePin;
    static string LanIp()
    {
        try   // internete çıkan bağdaştırıcı (sanal makine / VPN bağdaştırıcıları yerine) — paket gönderilmez
        {
            using (var u = new System.Net.Sockets.Socket(System.Net.Sockets.AddressFamily.InterNetwork, System.Net.Sockets.SocketType.Dgram, System.Net.Sockets.ProtocolType.Udp))
            {
                u.Connect("8.8.8.8", 53);
                var ep = u.LocalEndPoint as IPEndPoint;
                if (ep != null && !IPAddress.IsLoopback(ep.Address) && !ep.Address.Equals(IPAddress.Any)) return ep.Address.ToString();
            }
        }
        catch { }
        foreach (var ni in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != System.Net.NetworkInformation.OperationalStatus.Up || ni.NetworkInterfaceType == System.Net.NetworkInformation.NetworkInterfaceType.Loopback) continue;
            foreach (var a in ni.GetIPProperties().UnicastAddresses)
            {
                if (a.Address.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork) continue;
                var b = a.Address.GetAddressBytes();
                if (b[0] == 192 && b[1] == 168 || b[0] == 10 || b[0] == 172 && b[1] >= 16 && b[1] <= 31) return a.Address.ToString();
            }
        }
        return "127.0.0.1";
    }
    void RemoteSet(bool on)
    {
        if (on && remote == null)
        {
            try
            {
                remotePin = new Random().Next(100000, 999999).ToString();
                remote = new System.Net.Sockets.TcpListener(IPAddress.Any, RemotePort);
                remote.Start();
                var th = new System.Threading.Thread(RemoteLoop); th.IsBackground = true; th.Start();
            }
            catch (Exception ex) { Log("remote " + ex.Message); remote = null; }
        }
        else if (!on && remote != null) { try { remote.Stop(); } catch { } remote = null; }
        Post("remote:" + new JavaScriptSerializer().Serialize(new Dictionary<string, object> {
            { "on", remote != null }, { "url", remote != null ? "http://" + LanIp() + ":" + RemotePort + "/?k=" + remotePin : "" }, { "pin", remote != null ? remotePin : "" } }));
    }
    void RemoteLoop()
    {
        var l = remote;
        while (l != null && remote == l)
        {
            System.Net.Sockets.TcpClient c;
            try { c = l.AcceptTcpClient(); } catch { return; }
            var cl = c;
            Task.Run(() => RemoteServe(cl));
        }
    }
    void RemoteServe(System.Net.Sockets.TcpClient c)
    {
        try
        {
            using (c)
            {
                c.ReceiveTimeout = 5000;
                var ns = c.GetStream();
                var buf = new byte[4096]; int n = 0;
                while (n < buf.Length) { int r = ns.Read(buf, n, buf.Length - n); if (r <= 0) break; n += r; if (Encoding.ASCII.GetString(buf, 0, n).Contains("\r\n\r\n")) break; }
                string head = Encoding.ASCII.GetString(buf, 0, n);
                string line = head.Split('\n')[0].Trim();
                var parts = line.Split(' ');
                if (parts.Length < 2 || parts[0] != "GET") { Reply(ns, 405, "text/plain", "method"); return; }
                string path = parts[1], query = "";
                int qi = path.IndexOf('?'); if (qi >= 0) { query = path.Substring(qi + 1); path = path.Substring(0, qi); }
                var q = new Dictionary<string, string>();
                foreach (var kv in query.Split('&')) { int e = kv.IndexOf('='); if (e > 0) q[kv.Substring(0, e)] = Uri.UnescapeDataString(kv.Substring(e + 1).Replace('+', ' ')); }
                string k; q.TryGetValue("k", out k);
                if (k != remotePin) { Reply(ns, 403, "text/html; charset=utf-8", "<meta name=viewport content='width=device-width'><p style='font:18px sans-serif;padding:30px'>Vitrin: PIN yanlış. Ayarlar › Telefondan kumanda'daki adresi aç.</p>"); return; }
                if (path == "/") { Reply(ns, 200, "text/html; charset=utf-8", RemotePage); return; }
                string result = null;
                var done = new System.Threading.ManualResetEvent(false);
                BeginInvoke(new Action(() =>
                {
                    try
                    {
                        var p = player != null && !player.Closed ? player : null;
                        if (path == "/cmd" && p != null) { string cmd, v; q.TryGetValue("c", out cmd); q.TryGetValue("v", out v); p.Remote(cmd ?? "", v ?? ""); }
                        result = new JavaScriptSerializer().Serialize(p != null ? p.State() : new Dictionary<string, object> { { "playing", false } });
                    }
                    catch { }
                    done.Set();
                }));
                done.WaitOne(3000);
                Reply(ns, 200, "application/json; charset=utf-8", result ?? "{\"playing\":false}");
            }
        }
        catch { }
    }
    static void Reply(System.IO.Stream s, int code, string type, string body)
    {
        var b = Encoding.UTF8.GetBytes(body);
        var h = Encoding.ASCII.GetBytes("HTTP/1.1 " + code + (code == 200 ? " OK" : " Error") + "\r\nContent-Type: " + type + "\r\nContent-Length: " + b.Length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
        s.Write(h, 0, h.Length); s.Write(b, 0, b.Length); s.Flush();
    }
    const string RemotePage = @"<!doctype html><html lang=tr><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1,user-scalable=no'><title>Vitrin kumanda</title>
<style>body{margin:0;background:#0b0b10;color:#f4f4f7;font-family:system-ui,sans-serif;padding:22px;user-select:none}h1{font-size:15px;color:#e8b84a;letter-spacing:2px;margin:0 0 6px}
#t{font-size:20px;font-weight:800;min-height:26px}#tm{color:#a6a6b5;margin:6px 0 16px}input{width:100%;accent-color:#e8b84a}
.g{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:18px}button{background:#1b1b25;color:#fff;border:1px solid #ffffff14;border-radius:18px;font-size:22px;padding:20px 0}
button.big{grid-column:span 3;background:#f4f4f7;color:#111;font-weight:800}button:active{transform:scale(.96)}small{display:block;font-size:12px;color:#a6a6b5;margin-top:4px}</style></head><body>
<h1>VİTRİN</h1><div id=t>Oynayan bir şey yok</div><div id=tm></div><input id=sk type=range min=0 max=1000 value=0>
<div class=g><button class=big onclick=c('pause')>⏯<small>Oynat / duraklat</small></button>
<button onclick=c('seek',-30)>⏪<small>-30 sn</small></button><button onclick=c('seek',-10)>↺<small>-10 sn</small></button><button onclick=c('seek',30)>⏩<small>+30 sn</small></button>
<button onclick=c('vol',-5)>🔉<small>Ses -</small></button><button onclick=c('mute')>🔇<small>Sessiz</small></button><button onclick=c('vol',5)>🔊<small>Ses +</small></button>
<button onclick=c('sub')>💬<small>Altyazı</small></button><button onclick=c('audio')>🗣<small>Ses dili</small></button><button onclick=c('next')>⏭<small>Sonraki</small></button>
<button onclick=c('fs')>⛶<small>Tam ekran</small></button><button onclick=c('subd',-0.25)>«<small>Altyazı önce</small></button><button onclick=c('quit')>✕<small>Kapat</small></button></div>
<script>const k=new URLSearchParams(location.search).get('k');let d=0,drag=0;
const f=t=>{t=Math.max(0,Math.floor(t));const h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=t%60;return(h?h+':'+String(m).padStart(2,'0'):m)+':'+String(s).padStart(2,'0')};
function show(s){document.getElementById('t').textContent=s.playing?s.title:'Oynayan bir şey yok';d=s.d||0;document.getElementById('tm').textContent=s.playing?(f(s.t)+' / '+f(d)+(s.paused?' · duraklatıldı':'')+' · ses %'+Math.round(s.vol||0)):'';if(!drag&&d)document.getElementById('sk').value=s.t/d*1000}
function c(x,v){fetch('/cmd?k='+k+'&c='+x+'&v='+(v??'')).then(r=>r.json()).then(show).catch(()=>{})}
setInterval(()=>fetch('/state?k='+k).then(r=>r.json()).then(show).catch(()=>{}),1000);
const sk=document.getElementById('sk');sk.oninput=()=>drag=1;sk.onchange=()=>{drag=0;if(d)c('to',sk.value/1000*d)};</script></body></html>";

    // ---------------- sync folder (OneDrive / Dropbox / Google Drive …) ----------------
    void SyncPick()
    {
        using (var dlg = new FolderBrowserDialog())
        {
            dlg.Description = "Vitrin verilerinin eşitleneceği klasörü seç (ör. OneDrive içinde bir klasör)";
            if (dlg.ShowDialog(this) == DialogResult.OK) Post("syncdir:" + dlg.SelectedPath);
        }
    }
    static string SyncFile(string dir, string name)
    {
        name = System.Text.RegularExpressions.Regex.Replace((name ?? "").ToLowerInvariant(), "[^a-z0-9._-]", "_");
        if (name == "" || !Directory.Exists(dir)) return null;
        return Path.Combine(dir, "vitrin-sync-" + name + ".json");
    }
    void SyncRead(string json)
    {
        var d = J(json); if (d == null) return;
        string f = SyncFile(S(d, "dir"), S(d, "name"));
        Task.Run(() =>
        {
            string text = null; bool ok = f != null;
            try { if (f != null && File.Exists(f)) text = File.ReadAllText(f, Encoding.UTF8); } catch { ok = false; }
            string msg = "syncdata:" + new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(new Dictionary<string, object> { { "ok", ok }, { "text", text } });
            BeginInvoke(new Action(() => Post(msg)));
        });
    }
    void SyncWrite(string json)
    {
        var d = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Deserialize<Dictionary<string, object>>(json);
        string f = SyncFile(S(d, "dir"), S(d, "name")), text = S(d, "text");
        if (f == null || text == "") return;
        Task.Run(() =>
        {
            try { string tmp = f + ".tmp"; File.WriteAllText(tmp, text, new UTF8Encoding(false)); if (File.Exists(f)) File.Replace(tmp, f, null); else File.Move(tmp, f); }
            catch (Exception ex) { Log("sync write " + ex.Message); }
        });
    }

    // ---------------- updates (GitHub releases of recepuysal/vitrin) ----------------
    static string Version
    {
        get { try { var v = File.ReadAllText(Path.Combine(AppDir, "version.txt")).Trim(); return v == "" ? "dev" : v; } catch { return "dev"; } }
    }
    // hangi GitHub commit'inden kuruldu: app\commit.txt (.gitattributes export-subst: GitHub zip'i ve git archive "SHA tarih" yazar)
    static string Commit
    {
        get { try { var v = File.ReadAllText(Path.Combine(AppDir, "commit.txt")).Trim(); return v.StartsWith("$") ? "" : v; } catch { return ""; } }
    }
    // Güncelleme, uygulama açıkken arka planda indirilip hazırlanır (%LOCALAPPDATA%\VitrinPC\update\stage).
    // Kurulumu Vitrin kapanırken (ya da "Yeniden başlat" ile) penceresiz yardımcı yapar: Vitrin.exe --apply-update (bkz. Updater).
    // Kişisel dosyalar korunur: mpv\*.conf, app\addons-default.json. Ayarlar, eklentiler ve geçmiş %LOCALAPPDATA%\VitrinPC'de, dokunulmaz.
    bool updBusy, updLaunched;
    void UI(string msg) { try { BeginInvoke(new Action(() => Post(msg))); } catch { } }
    static string UpdReady   // indirilip kurulmayı bekleyen, kurulu olandan yeni sürüm ("" = yok)
    {
        get
        {
            try
            {
                if (!File.Exists(Updater.ReadyFile) || !Directory.Exists(Updater.Stage)) return "";
                string v = File.ReadAllText(Updater.ReadyFile).Trim();
                return Version == "dev" || Updater.VerCmp(v, Version) > 0 ? v : "";
            }
            catch { return ""; }
        }
    }
    // Güncelleme paketi yalnızca bu deponun Releases sayfasından: adres ayrıştırılıp denetlenir ("../" ile başka depoya kaçış olmasın)
    static bool UpdUrlOk(string url)
    {
        if (string.IsNullOrEmpty(url) || url.Contains("..") || url.Contains("%") || url.Contains("\\") || url.Contains("@")) return false;
        Uri u;
        if (!Uri.TryCreate(url, UriKind.Absolute, out u)) return false;
        return u.Scheme == "https" && u.Host == "github.com" && u.IsDefaultPort && string.IsNullOrEmpty(u.Query)
            && u.AbsolutePath.StartsWith("/recepuysal/vitrin/releases/download/") && u.AbsolutePath.EndsWith(".zip");
    }
    void DownloadUpdate(string json)
    {
        var d = J(json); if (d == null || updBusy) return;
        string sha = S(d, "sha"), url = S(d, "url");
        string ver = System.Text.RegularExpressions.Regex.Replace(S(d, "version"), "[^0-9A-Za-z.\\-]", "");
        if (ver == "") return;
        if (UpdReady == ver) { Post("updstatus:ready:" + ver); return; }
        bool src = System.Text.RegularExpressions.Regex.IsMatch(sha, "^[0-9a-f]{40}$");
        if (src) url = "https://codeload.github.com/recepuysal/vitrin/zip/" + sha;
        else if (!UpdUrlOk(url)) return;
        updBusy = true;
        Task.Run(() =>
        {
            string root = Updater.Root, zip = Path.Combine(root, "paket.zip"), tmp = Path.Combine(root, "acilan");
            try
            {
                Directory.CreateDirectory(root);
                if (File.Exists(Updater.ReadyFile)) File.Delete(Updater.ReadyFile);
                if (Directory.Exists(Updater.Stage)) Directory.Delete(Updater.Stage, true);
                if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
                Updater.Log("indiriliyor: " + ver + " " + url);
                int last = -1;
                using (var wc = new WebClient())
                {
                    wc.Headers[HttpRequestHeader.UserAgent] = "Vitrin/" + Version;
                    // kaynak koddan güncelleme: commit bu deponun bir etiketi olmalı (çatallardaki commit'ler codeload'dan da iner)
                    if (src && !wc.DownloadString("https://api.github.com/repos/recepuysal/vitrin/tags?per_page=100").Contains(sha)) throw new Exception("commit bir sürüm etiketi değil");
                    wc.Headers[HttpRequestHeader.UserAgent] = "Vitrin/" + Version;
                    wc.DownloadProgressChanged += (s, e) => { int p = e.ProgressPercentage; if (p != last && e.TotalBytesToReceive > 0) { last = p; UI("updstatus:progress:" + p); } };
                    wc.DownloadFileTaskAsync(new Uri(url), zip).Wait();
                }
                UI("updstatus:prepare");
                System.IO.Compression.ZipFile.ExtractToDirectory(zip, tmp);
                File.Delete(zip);
                string from = tmp, marker = src ? "Vitrin.cs" : "Vitrin.exe";
                if (!File.Exists(Path.Combine(from, marker))) { var dirs = Directory.GetDirectories(tmp); if (dirs.Length == 1) from = dirs[0]; }
                if (!File.Exists(Path.Combine(from, marker))) throw new Exception("paket bozuk");
                if (src) BuildStage(from, ver);
                Directory.Move(from, Updater.Stage);
                if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
                File.WriteAllText(Updater.ReadyFile, ver);
                Updater.Log("hazır: " + ver);
                UI("updstatus:ready:" + ver);
            }
            catch (Exception ex)
            {
                Updater.Log("indirme başarısız: " + ex);
                try { if (File.Exists(zip)) File.Delete(zip); if (Directory.Exists(tmp)) Directory.Delete(tmp, true); } catch { }
                UI("updstatus:fail");
            }
            finally { updBusy = false; }
        });
    }
    // hazır paket yoksa (Actions derleyemediyse): etiketin kaynağı arka planda, penceresiz derlenir.
    // Kurulu klasördeki WebView2 SDK, libmpv ve torrent motoru kopyalanır, yeniden indirilmez.
    static void BuildStage(string dir, string ver)
    {
        string dst = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        foreach (var n in new[] { "lib", "engine" }) { var s = Path.Combine(dst, n); if (Directory.Exists(s)) Updater.CopyDir(s, Path.Combine(dir, n)); }
        var mpv = Path.Combine(dst, "libmpv-2.dll"); if (File.Exists(mpv)) File.Copy(mpv, Path.Combine(dir, "libmpv-2.dll"), true);
        var psi = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -Command \"& '.\\build.ps1' -Version '" + ver + "' *>&1\"")
        { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = dir, RedirectStandardOutput = true, StandardOutputEncoding = Encoding.UTF8 };
        using (var p = Process.Start(psi)) { string o = p.StandardOutput.ReadToEnd(); p.WaitForExit(); Updater.Log("derleme:\r\n" + o); }
        if (!File.Exists(Path.Combine(dir, "Vitrin.exe"))) throw new Exception("derleme başarısız");
    }
    // hazır güncellemeyi kurar: exe'nin kopyasını %TEMP%'ten penceresiz çalıştırır, o da Vitrin kapanınca dosyaları değiştirir
    void LaunchUpdater(bool restart)
    {
        if (updLaunched || UpdReady == "") return;
        try
        {
            string h = Path.Combine(Path.GetTempPath(), "vitrin-updater"), me = Application.ExecutablePath, dir = Path.GetDirectoryName(me);
            Directory.CreateDirectory(h);
            File.Copy(me, Path.Combine(h, "Vitrin.exe"), true);
            foreach (var f in Directory.GetFiles(dir, "Microsoft.Web.WebView2.*.dll")) File.Copy(f, Path.Combine(h, Path.GetFileName(f)), true);
            Process.Start(new ProcessStartInfo(Path.Combine(h, "Vitrin.exe"), "--apply-update \"" + Updater.Stage + "\" \"" + dir + "\" " + Process.GetCurrentProcess().Id + (restart ? " restart" : ""))
            { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = h });
            updLaunched = true;
            Updater.Log("yardımcı başlatıldı (" + (restart ? "yeniden başlat" : "kapanışta") + ")");
        }
        catch (Exception ex) { Updater.Log("yardımcı başlatılamadı: " + ex.Message); }
    }

    // ---------------- in-app browser / player window ----------------
    Form browseForm;
    WebView2 browseWeb;
    bool browsePlay;

    void OpenBrowser(string url, bool play)
    {
        Uri chk;
        if (!Uri.TryCreate(url, UriKind.Absolute, out chk) || (chk.Scheme != "https" && chk.Scheme != "http")) return;
        if (browseForm != null && !browseForm.IsDisposed)
        {
            if (!play && !browsePlay && browseWeb.CoreWebView2 != null)
            {
                browseWeb.CoreWebView2.Navigate(url);
                if (browseForm.WindowState == FormWindowState.Minimized) browseForm.WindowState = FormWindowState.Normal;
                browseForm.Activate();
                return;
            }
            browseForm.Close(); // player mode needs a fresh window (script injection)
        }
        var f = new Form();
        browseForm = f;
        browsePlay = play;
        f.Text = play ? "Vitrin — oynatıcı" : "Vitrin";
        f.Icon = Icon;
        f.BackColor = Color.Black;
        f.KeyPreview = true;
        var wa = Screen.FromControl(this).WorkingArea;
        f.StartPosition = FormStartPosition.Manual;
        f.Size = new Size(Math.Min(1280, wa.Width - 60), Math.Min(820, wa.Height - 40));
        f.Location = new Point(wa.Left + (wa.Width - f.Width) / 2, wa.Top + (wa.Height - f.Height) / 2);
        if (play) { f.FormBorderStyle = FormBorderStyle.None; f.Bounds = Screen.FromControl(this).Bounds; }
        var w = new WebView2();
        browseWeb = w;
        w.Dock = DockStyle.Fill;
        w.DefaultBackgroundColor = play ? Color.Black : BackColor;
        f.Controls.Add(w);
        f.HandleCreated += (s, e) => { int on = 1; DwmSetWindowAttribute(f.Handle, 20, ref on, 4); };
        Action leaveFull = () =>
        {
            if (f.FormBorderStyle != FormBorderStyle.None) return;
            f.FormBorderStyle = FormBorderStyle.Sizable;
            f.Size = new Size(Math.Min(1280, wa.Width - 60), Math.Min(820, wa.Height - 40));
            f.Location = new Point(wa.Left + (wa.Width - f.Width) / 2, wa.Top + (wa.Height - f.Height) / 2);
        };
        f.Shown += async (s, e) =>
        {
            try { await w.EnsureCoreWebView2Async(web.CoreWebView2.Environment); }
            catch (Exception ex) { Log("init fail " + ex.Message); f.Close(); return; }
            var c = w.CoreWebView2;
            c.Settings.IsStatusBarEnabled = false;
            c.WindowCloseRequested += (o7, a7) => Log("page asked window.close (ignored)");
            c.ProcessFailed += (o8, a8) => Log("process failed " + a8.ProcessFailedKind);
            AttachAdblock(c);
            // block pop-unders: only same-site popups may open, and they replace the current page
            c.NewWindowRequested += (o3, a3) =>
            {
                a3.Handled = true;
                Uri nu, cu;
                if (Uri.TryCreate(a3.Uri, UriKind.Absolute, out nu) && Uri.TryCreate(c.Source, UriKind.Absolute, out cu)
                    && SiteOf(nu.Host) == SiteOf(cu.Host) && !IsAd(nu.Host)) c.Navigate(a3.Uri);
            };
            c.DocumentTitleChanged += (o4, a4) => { f.Text = (c.DocumentTitle ?? "") + " — Vitrin"; };
            c.ContainsFullScreenElementChanged += (o5, a5) =>
            {
                if (c.ContainsFullScreenElement) { f.FormBorderStyle = FormBorderStyle.None; f.Bounds = Screen.FromControl(f).Bounds; }
                else if (!browsePlay) leaveFull();
            };
            if (play)
            {
                try { await c.AddScriptToExecuteOnDocumentCreatedAsync(File.ReadAllText(Path.Combine(AppDir, "player.js"))); } catch { }
                c.WebMessageReceived += (o6, a6) =>
                {
                    string msg; try { msg = a6.TryGetWebMessageAsString(); } catch { return; }
                    if (msg == "close") { Log("close msg"); f.Close(); }
                    else if (msg == "novideo") { browsePlay = false; leaveFull(); Post("playstatus:novideo"); } // let the user see/sign in
                    else if (msg.StartsWith("log:")) Log(msg);
                };
            }
            c.Navigate(url);
        };
        f.KeyDown += (s, e) => { if (e.KeyCode == Keys.Escape && f.FormBorderStyle == FormBorderStyle.None) { Log("esc key"); f.Close(); } };
        f.FormClosed += (s, e) => { Log("form closed reason=" + e.CloseReason); if (browseForm == f) { browseForm = null; browseWeb = null; } };
        f.Show();
    }

    // ---------------- fullscreen for the main window ----------------
    bool full; Rectangle restoreBounds; FormWindowState restoreState;
    void SetFull(bool on)
    {
        if (on == full) return;
        if (on)
        {
            restoreState = WindowState; restoreBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            full = true;
            if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
            Bounds = Screen.FromControl(this).Bounds;
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x27);
        }
        else
        {
            full = false;
            Bounds = restoreBounds;
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x27);
            if (restoreState == FormWindowState.Maximized) WindowState = FormWindowState.Maximized;
        }
    }

    // ---------------- tiny fetch proxy (YouTube has no CORS) ----------------
    static readonly string[] ProxyHosts = { "www.youtube.com", "youtube.com", "www.kanald.com.tr", "www.startv.com.tr", "www.atv.com.tr", "www.showtv.com.tr", "www.nowtv.com.tr", "www.trthaber.com", "www.trt.net.tr", "www.tv8.com.tr", "www.haberturk.com", "www.cnnturk.com", "www.teve2.com.tr", "www.ntv.com.tr", "www.ahaber.com.tr", "www.szctv.com.tr", "www.tv100.com", "halktv.com.tr", "beyaztv.com.tr", "www.open-epg.com", "www.tvnet.com.tr" };
    void ProxyGet(string json)
    {
        Dictionary<string, object> req;
        try { req = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json); } catch { return; }
        string id = Convert.ToString(req["id"]), url = req["url"] as string;
        Uri u;
        if (url == null || !Uri.TryCreate(url, UriKind.Absolute, out u) || u.Scheme != "https" || Array.IndexOf(ProxyHosts, u.Host) < 0) return;
        Task.Run(() =>
        {
            int status = 200; string body = "";
            try
            {
                using (var wc = new WebClient())
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers[HttpRequestHeader.UserAgent] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
                    wc.Headers[HttpRequestHeader.AcceptLanguage] = "tr-TR,tr;q=0.9";
                    wc.Headers[HttpRequestHeader.Cookie] = "CONSENT=YES+cb; SOCS=CAI";
                    body = wc.DownloadString(u);
                }
            }
            catch (WebException ex) { var r = ex.Response as HttpWebResponse; status = r != null ? (int)r.StatusCode : 0; }
            catch { status = 0; }
            var js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
            string msg = "got:" + js.Serialize(new Dictionary<string, object> { { "id", id }, { "status", status }, { "body", body } });
            BeginInvoke(new Action(() => Post(msg)));
        });
    }

    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int val, int size);

    // ---- remove the caption but keep the resizable frame (snap, shadow, rounded corners) ----
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] struct NCCALCSIZE_PARAMS { public RECT r0, r1, r2; public IntPtr pos; }
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x83 && m.WParam != IntPtr.Zero) // WM_NCCALCSIZE
        {
            if (full) { m.Result = IntPtr.Zero; return; }
            var p = (NCCALCSIZE_PARAMS)Marshal.PtrToStructure(m.LParam, typeof(NCCALCSIZE_PARAMS));
            int pad = GetSystemMetrics(92); // SM_CXPADDEDBORDER
            int fx = GetSystemMetrics(32) + pad, fy = GetSystemMetrics(33) + pad;
            p.r0.left += fx; p.r0.right -= fx; p.r0.bottom -= fy;
            if (IsZoomed(m.HWnd)) p.r0.top += fy;
            Marshal.StructureToPtr(p, m.LParam, false);
            m.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
    }
}
// ======================= libmpv =======================
// mpv's library, drawn into our own window: plays everything (MKV, HEVC, DTS, Dolby Vision, embedded subtitles).
// libmpv-2.dll sits next to Vitrin.exe (build.ps1 downloads it); without it Vitrin falls back to the HTML player.
static class Mpv
{
    const string D = "libmpv-2.dll";
    const CallingConvention C = CallingConvention.Cdecl;
    [DllImport(D, CallingConvention = C)] public static extern IntPtr mpv_create();
    [DllImport(D, CallingConvention = C)] public static extern int mpv_initialize(IntPtr ctx);
    [DllImport(D, CallingConvention = C)] public static extern void mpv_terminate_destroy(IntPtr ctx);
    [DllImport(D, CallingConvention = C)] static extern int mpv_set_option_string(IntPtr ctx, byte[] name, byte[] data);
    [DllImport(D, CallingConvention = C)] static extern int mpv_set_property_string(IntPtr ctx, byte[] name, byte[] data);
    [DllImport(D, CallingConvention = C)] static extern IntPtr mpv_get_property_string(IntPtr ctx, byte[] name);
    [DllImport(D, CallingConvention = C)] static extern void mpv_free(IntPtr data);
    [DllImport(D, CallingConvention = C)] static extern int mpv_command(IntPtr ctx, IntPtr[] args);
    [DllImport(D, CallingConvention = C)] public static extern IntPtr mpv_wait_event(IntPtr ctx, double timeout);

    static byte[] U(string s) { return Encoding.UTF8.GetBytes((s ?? "") + "\0"); }
    public static string Str(IntPtr p)
    {
        if (p == IntPtr.Zero) return null;
        int n = 0; while (Marshal.ReadByte(p, n) != 0) n++;
        var b = new byte[n]; Marshal.Copy(p, b, 0, n);
        return Encoding.UTF8.GetString(b);
    }
    public static int Opt(IntPtr c, string k, string v) { return mpv_set_option_string(c, U(k), U(v)); }
    public static int Set(IntPtr c, string k, string v) { return mpv_set_property_string(c, U(k), U(v)); }
    public static string Get(IntPtr c, string k)
    {
        IntPtr p = mpv_get_property_string(c, U(k));
        if (p == IntPtr.Zero) return null;
        try { return Str(p); } finally { mpv_free(p); }
    }
    public static int Cmd(IntPtr c, params string[] args)
    {
        var ptrs = new IntPtr[args.Length + 1];
        try
        {
            for (int i = 0; i < args.Length; i++)
            {
                var b = U(args[i]);
                ptrs[i] = Marshal.AllocHGlobal(b.Length);
                Marshal.Copy(b, 0, ptrs[i], b.Length);
            }
            return mpv_command(c, ptrs);
        }
        finally { for (int i = 0; i < args.Length; i++) if (ptrs[i] != IntPtr.Zero) Marshal.FreeHGlobal(ptrs[i]); }
    }
}

// One player window. mpv runs its own threads; we only talk to it through the thread-safe client API.
// Closing: we ask mpv to quit, the event thread sees SHUTDOWN, destroys the handle, then closes the window.
class MpvPlayer
{
    public static string Dir { get { return AppDomain.CurrentDomain.BaseDirectory; } }
    public static bool Available { get { return File.Exists(Path.Combine(Dir, "libmpv-2.dll")); } }
    internal const string UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

    readonly object gate = new object();
    IntPtr ctx;
    bool alive, loaded, endSent, full = true;
    int tickN;
    double lastT, lastD;
    public string Key = "";
    public bool Closed;
    List<Dictionary<string, object>> pendingSubs;
    string subPref = "";
    readonly Form owner;
    readonly Action<string> post;
    readonly PlayerForm win;
    readonly Panel surface;
    readonly Label loading;           // "Hazırlanıyor…" until mpv draws its first frame
    DateTime lastMove = DateTime.Now; bool cursorHidden;
    readonly System.Windows.Forms.Timer tick;

    public MpvPlayer(Form owner, Action<string> post)
    {
        this.owner = owner; this.post = post;
        win = new PlayerForm();
        win.Text = "Vitrin — oynatıcı"; win.BackColor = Color.Black; win.Icon = owner.Icon; win.KeyPreview = true;
        win.FormBorderStyle = FormBorderStyle.None; win.StartPosition = FormStartPosition.Manual;
        win.Bounds = Screen.FromControl(owner).Bounds;
        surface = new Panel(); surface.Dock = DockStyle.Fill; surface.BackColor = Color.Black;
        win.Controls.Add(surface);
        loading = new Label(); loading.Dock = DockStyle.Fill; loading.TextAlign = ContentAlignment.MiddleCenter; loading.BackColor = Color.Black;
        loading.ForeColor = Color.FromArgb(166, 166, 181); loading.Font = new Font("Segoe UI", 15f); loading.Text = "Hazırlanıyor…";
        surface.Controls.Add(loading);
        win.Show();
        VitrinForm.boostPlayer = true; VitrinForm.BoostUpdate();

        ctx = Mpv.mpv_create();
        if (ctx == IntPtr.Zero) { win.Close(); throw new Exception("mpv_create"); }
        string conf = Path.Combine(Dir, "mpv");   // mpv.conf, input.conf, scripts\ — the user may edit these
        Mpv.Opt(ctx, "config-dir", conf);
        Mpv.Opt(ctx, "config", "yes");
        Mpv.Opt(ctx, "wid", surface.Handle.ToInt64().ToString());
        Mpv.Opt(ctx, "input-default-bindings", "yes");
        Mpv.Opt(ctx, "input-vo-keyboard", "yes");
        Mpv.Opt(ctx, "osc", "no");             // Vitrin'in kendi kontrol çubuğu: mpv\scripts\vitrin_osc.lua
        Mpv.Opt(ctx, "idle", "yes");
        Mpv.Opt(ctx, "force-window", "yes");
        Mpv.Opt(ctx, "keep-open", "yes");      // stay on the last frame: we notice eof-reached and offer the next episode
        Mpv.Opt(ctx, "terminal", "no");
        Mpv.Opt(ctx, "user-agent", UA);
        int r = Mpv.mpv_initialize(ctx);
        if (r < 0) { Mpv.mpv_terminate_destroy(ctx); ctx = IntPtr.Zero; win.Close(); throw new Exception("mpv_initialize " + r); }
        alive = true;
        var th = new System.Threading.Thread(EventLoop); th.IsBackground = true; th.Start();

        tick = new System.Windows.Forms.Timer(); tick.Interval = 1000; tick.Tick += (s, e) => OnTick(); tick.Start();
        win.FormClosing += (s, e) => { if (alive) { e.Cancel = true; Quit(); } };
        // keys reach us only while our window (not mpv's) has focus
        // Embedded mpv gets no keyboard/mouse of its own: hand everything over, so input.conf, the OSC
        // (seek bar, pause, volume, tracks) and the TAB / E menus work.
        win.OnKey = KeyToMpv;
        win.KeyPress += (s, e) =>
        {
            char c = e.KeyChar;
            if (c < 32 || c == ' ') return;
            Command("keypress", c == '#' ? "SHARP" : c.ToString());
            e.Handled = true;
        };
        foreach (Control c in new Control[] { surface, loading })
        {
            c.MouseMove += (s, e) => { MouseSeen(); var p = surface.PointToClient(((Control)s).PointToScreen(e.Location)); Command("mouse", p.X.ToString(), p.Y.ToString()); };
            c.MouseDown += (s, e) => { string b = MouseName(e.Button); if (b != null) Command("keydown", b); };
            c.MouseUp += (s, e) => { string b = MouseName(e.Button); if (b != null) Command("keyup", b); };
            c.MouseDoubleClick += (s, e) => { if (e.Button == MouseButtons.Left) Command("keypress", "MBTN_LEFT_DBL"); };
            c.MouseLeave += (s, e) => Command("keypress", "MOUSE_LEAVE");
        }
        win.MouseWheel += (s, e) => Command("keypress", e.Delta > 0 ? "WHEEL_UP" : "WHEEL_DOWN");
        win.FormClosed += (s, e) => { if (cursorHidden) { cursorHidden = false; Cursor.Show(); } };
    }

    void Ui(Action a) { try { if (!owner.IsDisposed) owner.BeginInvoke(a); } catch { } }

    static string MouseName(MouseButtons b)
    {
        return b == MouseButtons.Left ? "MBTN_LEFT" : b == MouseButtons.Right ? "MBTN_RIGHT" : b == MouseButtons.Middle ? "MBTN_MID" :
            b == MouseButtons.XButton1 ? "MBTN_BACK" : b == MouseButtons.XButton2 ? "MBTN_FORWARD" : null;
    }
    void MouseSeen() { lastMove = DateTime.Now; if (cursorHidden) { cursorHidden = false; Cursor.Show(); } }
    // special keys (arrows, Esc, Tab, F-keys, Ctrl/Alt combos); plain characters arrive through KeyPress
    bool KeyToMpv(Keys k)
    {
        Keys code = k & Keys.KeyCode;
        string name = null;
        switch (code)
        {
            case Keys.Escape: name = "ESC"; break;
            case Keys.Space: name = "SPACE"; break;
            case Keys.Enter: name = "ENTER"; break;
            case Keys.Tab: name = "TAB"; break;
            case Keys.Back: name = "BS"; break;
            case Keys.Delete: name = "DEL"; break;
            case Keys.Insert: name = "INS"; break;
            case Keys.Home: name = "HOME"; break;
            case Keys.End: name = "END"; break;
            case Keys.PageUp: name = "PGUP"; break;
            case Keys.PageDown: name = "PGDWN"; break;
            case Keys.Left: name = "LEFT"; break;
            case Keys.Right: name = "RIGHT"; break;
            case Keys.Up: name = "UP"; break;
            case Keys.Down: name = "DOWN"; break;
            case Keys.MediaPlayPause: name = "PLAYPAUSE"; break;
            case Keys.MediaNextTrack: name = "NEXT"; break;
            case Keys.MediaPreviousTrack: name = "PREV"; break;
            case Keys.MediaStop: name = "STOP"; break;
        }
        if (name == null && code >= Keys.F1 && code <= Keys.F12) name = "F" + (code - Keys.F1 + 1);
        bool ctrl = (k & Keys.Control) != 0, alt = (k & Keys.Alt) != 0, shift = (k & Keys.Shift) != 0;
        if (name == null && (ctrl || alt))
        {
            if (code >= Keys.A && code <= Keys.Z) name = ((char)('a' + (code - Keys.A))).ToString();
            else if (code >= Keys.D0 && code <= Keys.D9) name = ((char)('0' + (code - Keys.D0))).ToString();
        }
        if (name == null) return false;
        if (shift && name.Length > 1) name = "Shift+" + name;
        if (alt) name = "Alt+" + name;
        if (ctrl) name = "Ctrl+" + name;
        Command("keypress", name);
        return true;
    }
    void Command(params string[] a) { lock (gate) { if (alive) Mpv.Cmd(ctx, a); } }
    public void Quit() { Command("quit"); }
    public void Menu(string kind, string itemsJson) { Command("script-message-to", "vitrin", "vitrin-menu", kind, itemsJson); }
    public void Msg(string key, string name, string arg) { if (key == Key) Command("script-message", name, arg ?? ""); }

    // phone remote
    public void Remote(string c, string v)
    {
        double x; double.TryParse(v, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out x);
        string xs = x.ToString(System.Globalization.CultureInfo.InvariantCulture);
        if (c == "pause") Command("cycle", "pause");
        else if (c == "seek") Command("seek", xs);
        else if (c == "to") Command("seek", xs, "absolute");
        else if (c == "vol") Command("add", "volume", xs);
        else if (c == "mute") Command("cycle", "mute");
        else if (c == "sub") Command("cycle", "sub");
        else if (c == "subd") Command("add", "sub-delay", xs);
        else if (c == "audio") Command("cycle", "audio");
        else if (c == "fs") ToggleFull();
        else if (c == "next") post("mpvnext:" + Pos());
        else if (c == "quit") Quit();
    }
    public Dictionary<string, object> State()
    {
        lock (gate)
        {
            if (!alive) return new Dictionary<string, object> { { "playing", false } };
            double v; double.TryParse(Mpv.Get(ctx, "volume"), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out v);
            return new Dictionary<string, object> { { "playing", true }, { "title", Mpv.Get(ctx, "media-title") ?? "" }, { "t", Math.Round(lastT) }, { "d", Math.Round(lastD) },
                { "paused", Mpv.Get(ctx, "pause") == "yes" }, { "vol", v } };
        }
    }

    // torrent: while mpv waits for data, show peers and speed from the engine
    string statsUrl; bool statsBusy;
    void TorrentStats(bool waiting)
    {
        if (statsUrl == null || !waiting || statsBusy) return;
        statsBusy = true;
        string u = statsUrl, k = Key;
        Task.Run(() =>
        {
            string text = null;
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(u); req.Timeout = 3000; req.Proxy = null;
                string body;
                using (var r = (HttpWebResponse)req.GetResponse()) using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) body = sr.ReadToEnd();
                var st = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(body);
                double sp = st.ContainsKey("downloadSpeed") && st["downloadSpeed"] != null ? Convert.ToDouble(st["downloadSpeed"]) : 0;
                double pr = st.ContainsKey("streamProgress") && st["streamProgress"] != null ? Convert.ToDouble(st["streamProgress"]) : 0;
                int peers = st.ContainsKey("peers") && st["peers"] != null ? Convert.ToInt32(st["peers"]) : 0;
                var tr = new System.Globalization.CultureInfo("tr-TR");
                text = "Torrent · " + peers + " eş · " + (sp / 1048576).ToString("0.0", tr) + " MB/s" + (pr > 0 ? " · %" + (pr * 100).ToString("0.0", tr) : "");
            }
            catch { }
            Ui(() => { statsBusy = false; if (text != null && k == Key) { Osd(text, 1500); if (loading.Visible) loading.Text = "Torrent bağlanıyor…\n" + text.Replace("Torrent · ", ""); } });
        });
    }
    public void Osd(string text, int ms) { Command("show-text", text, ms.ToString()); }

    string startNote;   // e.g. "Kaldığın yerden devam · 1:12" — shown once the picture is up
    public void Load(string url, string title, string key, double start, string ua, string rf, string alang, string slang, string sid, string note, string info, string cache)
    {
        lock (gate)
        {
            if (!alive) return;
            Mpv.Set(ctx, "force-media-title", title);
            Mpv.Set(ctx, "user-agent", ua != "" ? ua : UA);
            Mpv.Set(ctx, "referrer", rf);
            Mpv.Set(ctx, "start", start > 5 ? ((int)start).ToString() : "none");
            if (alang != "") Mpv.Set(ctx, "alang", alang);
            if (slang != "") Mpv.Set(ctx, "slang", slang);
            Mpv.Set(ctx, "sid", sid == "no" ? "no" : "auto");
            var cm = System.Text.RegularExpressions.Regex.Match(cache ?? "", "^(\\d{2,5}),(\\d{1,4}),(\\d{1,4})$");   // önbellek: MB,MB,sn (Ayarlar › Bağlantı ve önbellek)
            if (cm.Success)
            {
                Mpv.Set(ctx, "demuxer-max-bytes", cm.Groups[1].Value + "MiB");
                Mpv.Set(ctx, "demuxer-max-back-bytes", cm.Groups[2].Value + "MiB");
                Mpv.Set(ctx, "demuxer-readahead-secs", cm.Groups[3].Value);
            }   // "altyazıyı kendiliğinden açma" seçeneği
            loaded = false; endSent = false; pendingSubs = null; lastT = 0; lastD = 0;
            loading.Text = url.StartsWith("http://127.0.0.1:11470/") ? "Torrent bağlanıyor…\nİlk açılış eş bulmaya bağlı, biraz sürebilir" : "Yükleniyor…";
            loading.Visible = true;
            startNote = note == "" ? null : note;
            Key = key;
            statsUrl = System.Text.RegularExpressions.Regex.IsMatch(url, "^http://127\\.0\\.0\\.1:11470/[0-9a-f]{40}/[0-9]+$") ? url + "/stats.json" : null;
            Mpv.Cmd(ctx, "loadfile", url, "replace");
            Mpv.Cmd(ctx, "script-message", "vitrin-info", info == "" ? "{}" : info);   // başlık, dizi mi, sonraki bölüm var mı (çubuk için)
        }
        win.Text = title + " — Vitrin";
        if (win.WindowState == FormWindowState.Minimized) win.WindowState = FormWindowState.Normal;
        win.Activate();
    }

    // external subtitles from addons; mpv can only add them once the file is open
    public void Subs(string key, List<Dictionary<string, object>> subs, string pref)
    {
        if (key != Key) return;
        pendingSubs = subs; subPref = pref ?? "";
        if (loaded) ApplySubs();
    }
    void ApplySubs()
    {
        var subs = pendingSubs; pendingSubs = null;
        if (subs == null) return;
        bool picked = false;
        lock (gate)
        {
            if (!alive) return;
            // keep an embedded track in the preferred language if the file already has one
            string cur = Mpv.Get(ctx, "current-tracks/sub/lang");
            if (subPref != "" && cur != null && LangIs(cur, subPref)) picked = true;
            foreach (var s in subs)
            {
                string url = s.ContainsKey("url") ? s["url"] as string : null, lang = s.ContainsKey("lang") ? s["lang"] as string ?? "" : "";
                string title = s.ContainsKey("title") ? s["title"] as string ?? lang : lang;
                Uri u; if (url == null || !Uri.TryCreate(url, UriKind.Absolute, out u) || (u.Scheme != "https" && u.Scheme != "http")) continue;
                bool sel = !picked && subPref != "" && LangIs(lang, subPref);
                if (sel) picked = true;
                Mpv.Cmd(ctx, "sub-add", url, sel ? "select" : "auto", title, lang);
            }
        }
    }
    static bool LangIs(string a, string pref)
    {
        a = (a ?? "").ToLowerInvariant(); pref = pref.ToLowerInvariant();
        if (a == pref) return true;
        string[][] same = { new[] { "tur", "tr" }, new[] { "eng", "en" }, new[] { "ger", "deu", "de" }, new[] { "fre", "fra", "fr" }, new[] { "aze", "az" }, new[] { "ara", "ar" } };
        foreach (var g in same) if (Array.IndexOf(g, a) >= 0 && Array.IndexOf(g, pref) >= 0) return true;
        return false;
    }

    void OnTick()
    {
        string t, d, eof, cache, idle;
        lock (gate)
        {
            if (!alive) return;
            t = Mpv.Get(ctx, "time-pos"); d = Mpv.Get(ctx, "duration"); eof = Mpv.Get(ctx, "eof-reached");
            cache = Mpv.Get(ctx, "paused-for-cache"); idle = Mpv.Get(ctx, "core-idle");
        }
        TorrentStats(cache == "yes" || (t == null && idle == "yes") || (cache != "no" && t == null));
        double tv, dv;
        if (double.TryParse(t, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out tv)) lastT = tv;
        if (double.TryParse(d, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out dv)) lastD = dv;
        if (t != null && loading.Visible) { loading.Visible = false; if (startNote != null) { Osd(startNote, 5000); startNote = null; } }   // mpv is drawing now
        if (!cursorHidden && full && (DateTime.Now - lastMove).TotalSeconds > 2.5 && win.Bounds.Contains(Cursor.Position)) { cursorHidden = true; Cursor.Hide(); }
        if (eof == "yes" && !endSent) { endSent = true; post("mpvend:" + Pos()); }
        else if (++tickN % 5 == 0 && lastD > 0) post("mpvpos:" + Pos());
    }
    string Pos()
    {
        return new JavaScriptSerializer().Serialize(new Dictionary<string, object> { { "key", Key }, { "t", Math.Round(lastT, 1) }, { "d", Math.Round(lastD, 1) } });
    }

    void ToggleFull()
    {
        full = !full;
        var scr = Screen.FromControl(win);
        if (full) { win.FormBorderStyle = FormBorderStyle.None; win.Bounds = scr.Bounds; }
        else
        {
            var wa = scr.WorkingArea;
            win.FormBorderStyle = FormBorderStyle.Sizable;
            win.Size = new Size(Math.Min(1280, wa.Width - 80), Math.Min(760, wa.Height - 60));
            win.Location = new Point(wa.Left + (wa.Width - win.Width) / 2, wa.Top + (wa.Height - win.Height) / 2);
        }
        Command("script-message", "vitrin-fullstate", full ? "yes" : "no");
    }

    void EventLoop()
    {
        while (true)
        {
            IntPtr ev = Mpv.mpv_wait_event(ctx, -1);
            int id = Marshal.ReadInt32(ev);
            if (id == 1) break;                                   // MPV_EVENT_SHUTDOWN
            IntPtr data = Marshal.ReadIntPtr(ev, 16);
            if (id == 8) Ui(() => { loaded = true; ApplySubs(); });   // FILE_LOADED
            else if (id == 7 && data != IntPtr.Zero)              // END_FILE
            {
                int reason = Marshal.ReadInt32(data);
                string k = Key;
                if (reason == 4) Ui(() => { post("mpverr:" + k); Osd("Bu kaynak açılamadı", 4000); });   // ERROR
            }
            else if (id == 16 && data != IntPtr.Zero)             // CLIENT_MESSAGE (script-message from input.conf / vitrin.lua)
            {
                int n = Marshal.ReadInt32(data);
                IntPtr args = Marshal.ReadIntPtr(data, 8);
                var a = new string[n];
                for (int i = 0; i < n; i++) a[i] = Mpv.Str(Marshal.ReadIntPtr(args, i * IntPtr.Size));
                string name = n > 0 ? a[0] : null;
                if (name == "vitrin-fullscreen") Ui(ToggleFull);
                else if (name == "vitrin-next") Ui(() => post("mpvnext:" + Pos()));
                else if (name == "vitrin-cast") Ui(() => post("mpvcast:" + Pos()));
                else if (name == "vitrin-sources" || name == "vitrin-episodes")
                {
                    string k = Key, kind = name.Substring(7);
                    Ui(() => post("mpvmenu:" + new JavaScriptSerializer().Serialize(new Dictionary<string, object> { { "key", k }, { "kind", kind } })));
                }
                else if (name == "vitrin-pick" && n >= 3)
                {
                    string k = Key, kind = a[1], idx = a[2];
                    Ui(() => post("mpvpick:" + new JavaScriptSerializer().Serialize(new Dictionary<string, object> { { "key", k }, { "kind", kind }, { "i", idx } })));
                }
            }
        }
        string fin = Pos();
        lock (gate) { alive = false; Mpv.mpv_terminate_destroy(ctx); ctx = IntPtr.Zero; }
        Ui(() =>
        {
            Closed = true;
            VitrinForm.boostPlayer = false; VitrinForm.BoostUpdate();
            tick.Stop();
            post("mpvclosed:" + fin);
            try { win.Close(); } catch { }
        });
    }
}

// player window that lets us see every key before WinForms uses it for focus navigation (Tab, arrows…)
class PlayerForm : Form
{
    public Func<Keys, bool> OnKey;
    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (OnKey != null && OnKey(keyData)) return true;
        return base.ProcessCmdKey(ref msg, keyData);
    }
}

// ---------------- güncelleme yardımcısı ve kaldırma (penceresiz; Vitrin.exe'nin %TEMP%'teki kopyası çalıştırır) ----------------
static class Updater
{
    internal static string Data { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VitrinPC"); } }
    internal static string Root { get { return Path.Combine(Data, "update"); } }
    internal static string Stage { get { return Path.Combine(Root, "stage"); } }
    internal static string ReadyFile { get { return Path.Combine(Root, "ready.txt"); } }
    internal static void Log(string m)
    {
        try
        {
            Directory.CreateDirectory(Data);
            string f = Path.Combine(Data, "vitrin-guncelleme.log");
            if (File.Exists(f) && new FileInfo(f).Length > 500000) File.Delete(f);
            File.AppendAllText(f, DateTime.Now.ToString("dd.MM HH:mm:ss ") + m + Environment.NewLine);
        }
        catch { }
    }
    internal static int VerCmp(string a, string b)
    {
        var x = a.Split('.'); var y = b.Split('.');
        for (int i = 0; i < 3; i++)
        {
            int p = 0, q = 0;
            if (i < x.Length) int.TryParse(x[i], out p);
            if (i < y.Length) int.TryParse(y[i], out q);
            if (p != q) return p - q;
        }
        return 0;
    }
    internal static void CopyDir(string from, string to)
    {
        foreach (var f in Directory.GetFiles(from, "*", SearchOption.AllDirectories))
        {
            string t = Path.Combine(to, f.Substring(from.Length + 1));
            Directory.CreateDirectory(Path.GetDirectoryName(t));
            File.Copy(f, t, true);
        }
    }
    // güncellemede/kurulumda üzerine yazılmayan ya da hiç kopyalanmayan dosyalar
    internal static bool Skip(string rel, string dst)
    {
        rel = rel.Replace('/', '\\');
        if (rel.StartsWith(".github\\") || rel.StartsWith("kurulum\\") || rel.StartsWith("setup\\")) return true;
        bool keep = (rel.StartsWith("mpv\\", StringComparison.OrdinalIgnoreCase) && rel.EndsWith(".conf", StringComparison.OrdinalIgnoreCase))
            || rel.Equals("app\\addons-default.json", StringComparison.OrdinalIgnoreCase);
        return keep && File.Exists(Path.Combine(dst, rel));
    }
    static void KillIn(string dst, params string[] names)
    {
        foreach (var n in names)
            foreach (var p in Process.GetProcessesByName(n))
            {
                try { if (p.Id != Process.GetCurrentProcess().Id && p.MainModule.FileName.StartsWith(dst + "\\", StringComparison.OrdinalIgnoreCase)) { p.Kill(); p.WaitForExit(5000); } }
                catch { }
            }
    }
    static void CopyRetry(string from, string to)
    {
        for (int i = 0; ; i++)
        {
            try { Directory.CreateDirectory(Path.GetDirectoryName(to)); File.Copy(from, to, true); return; }
            catch { if (i >= 40) throw; System.Threading.Thread.Sleep(250); }
        }
    }

    // Vitrin.exe --apply-update "<stage>" "<kurulu klasör>" <pid> [restart]
    internal static void Apply(string[] a)
    {
        string stage = a[1], dst = a[2].TrimEnd('\\'); int pid; int.TryParse(a[3], out pid);
        bool restart = a.Length > 4 && a[4] == "restart";
        bool created;
        var busy = new System.Threading.Mutex(true, "VitrinPC.updating", out created);   // bu sırada açılan Vitrin bitmesini bekler
        Form f = null; Label sub = null;
        if (restart)
        {
            f = new Form { FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.CenterScreen, Size = new Size(380, 116), BackColor = Color.FromArgb(20, 20, 28), TopMost = true, Text = "Vitrin güncelleniyor", ShowInTaskbar = true };
            try { f.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            var t = new Label { Text = "Vitrin güncelleniyor", ForeColor = Color.FromArgb(244, 244, 247), Font = new Font("Segoe UI Semibold", 13f), AutoSize = true, Location = new Point(24, 20) };
            sub = new Label { Text = "Birkaç saniye sürer, Vitrin kendiliğinden açılacak.", ForeColor = Color.FromArgb(166, 166, 181), Font = new Font("Segoe UI", 9.5f), AutoSize = true, Location = new Point(25, 50) };
            var bar = new ProgressBar { Style = ProgressBarStyle.Marquee, MarqueeAnimationSpeed = 25, Location = new Point(26, 82), Size = new Size(328, 6) };
            f.Controls.Add(t); f.Controls.Add(sub); f.Controls.Add(bar);
            f.Paint += (s, e) => { using (var p = new Pen(Color.FromArgb(46, 46, 60))) e.Graphics.DrawRectangle(p, 0, 0, f.Width - 1, f.Height - 1); };
        }
        Action work = () =>
        {
            bool ok = false;
            try
            {
                try { var p = Process.GetProcessById(pid); p.WaitForExit(30000); } catch { }
                System.Threading.Thread.Sleep(300);
                KillIn(dst, "rivulet-engine");
                int n = 0;
                foreach (var file in Directory.GetFiles(stage, "*", SearchOption.AllDirectories))
                {
                    string rel = file.Substring(stage.Length + 1);
                    if (Skip(rel, dst)) continue;
                    CopyRetry(file, Path.Combine(dst, rel)); n++;
                }
                string ver = ""; try { ver = File.ReadAllText(ReadyFile).Trim(); } catch { }
                try { File.Delete(ReadyFile); } catch { }
                try { Directory.Delete(stage, true); } catch { }
                Log("kuruldu: " + ver + " (" + n + " dosya)");
                ok = true;
            }
            catch (Exception ex) { Log("kurulum başarısız: " + ex); }
            try { busy.ReleaseMutex(); } catch { }
            if (restart)
            {
                try { Process.Start(new ProcessStartInfo(Path.Combine(dst, "Vitrin.exe")) { WorkingDirectory = dst, UseShellExecute = true }); } catch (Exception ex) { Log("yeniden açılamadı: " + ex.Message); }
                if (!ok) Log("eski sürüm açıldı");
            }
        };
        if (f == null) { work(); return; }
        f.Shown += (s, e) => new System.Threading.Thread(() => { work(); try { f.BeginInvoke(new Action(f.Close)); } catch { } }) { IsBackground = true }.Start();
        Application.Run(f);
    }

    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Vitrin";
    // Vitrin.exe --uninstall: Ayarlar > Uygulamalar'daki "Kaldır" bunu çağırır
    internal static void Uninstall()
    {
        string dst = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        string progs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs") + "\\";
        if (!dst.StartsWith(progs, StringComparison.OrdinalIgnoreCase)) { MessageBox.Show("Bu Vitrin kopyası kurulumla yüklenmemiş, kaldırılacak bir şey yok.", "Vitrin"); return; }
        if (MessageBox.Show("Vitrin bu bilgisayardan kaldırılsın mı?", "Vitrin'i kaldır", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        var wipe = MessageBox.Show("Listem, izlediklerin, eklentiler ve ayarlar da silinsin mi?\n\n\"Hayır\" dersen Vitrin'i yeniden kurduğunda kaldığın yerden devam edersin.", "Vitrin'i kaldır", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes;
        string h = Path.Combine(Path.GetTempPath(), "vitrin-updater");
        Directory.CreateDirectory(h);
        File.Copy(Application.ExecutablePath, Path.Combine(h, "Vitrin.exe"), true);
        foreach (var f in Directory.GetFiles(dst, "Microsoft.Web.WebView2.*.dll")) File.Copy(f, Path.Combine(h, Path.GetFileName(f)), true);
        Process.Start(new ProcessStartInfo(Path.Combine(h, "Vitrin.exe"), "--uninstall-run \"" + dst + "\" " + (wipe ? "wipe" : "keep")) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = h });
    }
    internal static void UninstallRun(string[] a)
    {
        string dst = a[1].TrimEnd('\\'); bool wipe = a.Length > 2 && a[2] == "wipe";
        System.Threading.Thread.Sleep(500);
        KillIn(dst, "Vitrin", "rivulet-engine");
        System.Threading.Thread.Sleep(500);
        for (int i = 0; i < 10 && Directory.Exists(dst); i++) { try { Directory.Delete(dst, true); } catch { System.Threading.Thread.Sleep(500); } }
        // eski kurulum betiğinin bıraktıkları (…\Programs\Vitrin\Vitrin-Kaldir.cmd vb.), klasör boşsa kendisi
        string parent = Path.GetDirectoryName(dst);
        if (Path.GetFileName(parent).Equals("Vitrin", StringComparison.OrdinalIgnoreCase))
        {
            foreach (var n in new[] { "Vitrin-Guncelle.cmd", "Vitrin-Kaldir.cmd", "vitrin-kurulum.log" }) try { File.Delete(Path.Combine(parent, n)); } catch { }
            try { if (Directory.GetFileSystemEntries(parent).Length == 0) Directory.Delete(parent); } catch { }
        }
        foreach (var d in new[] { Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Environment.GetFolderPath(Environment.SpecialFolder.Programs) })
            try { File.Delete(Path.Combine(d, "Vitrin.lnk")); } catch { }
        var cu = Microsoft.Win32.Registry.CurrentUser;
        try { cu.DeleteSubKeyTree(UninstallKey, false); } catch { }
        try   // stremio:// bağlantıları Vitrin'deyse önceki sahibine (Stremio) geri ver
        {
            string cmd = null;
            using (var k = cu.OpenSubKey(@"Software\Classes\stremio\shell\open\command")) if (k != null) cmd = k.GetValue("") as string;
            if (cmd != null && cmd.IndexOf(dst, StringComparison.OrdinalIgnoreCase) >= 0)
            {
                string prev = null;
                using (var v = cu.OpenSubKey(@"Software\VitrinPC")) if (v != null) prev = v.GetValue("PrevStremio") as string;
                if (string.IsNullOrEmpty(prev)) cu.DeleteSubKeyTree(@"Software\Classes\stremio", false);
                else using (var k = cu.CreateSubKey(@"Software\Classes\stremio\shell\open\command")) k.SetValue("", prev);
            }
        }
        catch { }
        if (wipe)
        {
            try { cu.DeleteSubKeyTree(@"Software\VitrinPC", false); } catch { }
            for (int i = 0; i < 10 && Directory.Exists(Data); i++) { try { Directory.Delete(Data, true); } catch { System.Threading.Thread.Sleep(500); } }
        }
        MessageBox.Show("Vitrin kaldırıldı.", "Vitrin", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }
}
