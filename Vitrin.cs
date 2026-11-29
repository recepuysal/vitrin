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

    [STAThread]
    static void Main()
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        ServicePointManager.DefaultConnectionLimit = 16;
        Application.EnableVisualStyles();
        Application.Run(new VitrinForm());
    }

    VitrinForm()
    {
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
            }
            catch (Exception ex)
            {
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
            cw.NewWindowRequested += (o, a) => { a.Handled = true; OpenExternal(a.Uri); };
            // HTML fullscreen (our video player) -> real fullscreen window
            cw.ContainsFullScreenElementChanged += (o, a) => SetFull(cw.ContainsFullScreenElement);
            cw.NavigationStarting += (o, a) =>
            {
                Uri u;
                if (Uri.TryCreate(a.Uri, UriKind.Absolute, out u) && u.Host != HOST) { a.Cancel = true; OpenExternal(a.Uri); }
            };
            cw.Navigate("https://" + HOST + "/index.html");
        };
        Resize += (s, e) => PostState();
    }

    void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string m;
        try { m = e.TryGetWebMessageAsString(); } catch { return; }
        if (m == "min") WindowState = FormWindowState.Minimized;
        else if (m == "max") WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
        else if (m == "close") Close();
        else if (m == "state") PostState();
        else if (m.StartsWith("browse:")) OpenBrowser(m.Substring(7), false);
        else if (m.StartsWith("play:")) StartPlay(m.Substring(5));
        else if (m.StartsWith("get:")) ProxyGet(m.Substring(4));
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
    static readonly string[] ProxyHosts = { "www.youtube.com", "youtube.com" };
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
