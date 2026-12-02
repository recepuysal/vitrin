using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Vitrin Kurulum")]
[assembly: AssemblyProduct("Vitrin")]

// Vitrin kurulum programı: sürüm paketi (payload.zip) exe'nin içine gömülür (build.ps1 -Package).
// %LOCALAPPDATA%\Programs\Vitrin\vitrin klasörüne kurar (yönetici izni gerekmez), kısayolları ve
// Ayarlar > Uygulamalar kaydını ekler. Var olan kurulumun üstüne kurulursa ayarlar, eklentiler, geçmiş ve mpv ayarları korunur.
// Sessiz kurulum: Vitrin-Kurulum.exe /S
class Setup : Form
{
    static readonly string Dst = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Vitrin", "vitrin");
    static readonly Color Bg = Color.FromArgb(11, 11, 16), Card = Color.FromArgb(20, 20, 28), Tx = Color.FromArgb(244, 244, 247), Tx2 = Color.FromArgb(166, 166, 181), Acc = Color.FromArgb(232, 184, 74);
    Label title, sub, status; ProgressBar bar; Button go, cancel; CheckBox desk;
    string ver = "";
    bool done;

    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        bool silent = args.Length > 0 && (args[0] == "/S" || args[0] == "/s");
        if (silent) { try { Install(true, null); return 0; } catch { return 1; } }
        Application.Run(new Setup());
        return 0;
    }

    static ZipArchive Payload()
    {
        var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip");
        if (s == null) throw new Exception("Kurulum dosyası bozuk (paket yok).");
        return new ZipArchive(s, ZipArchiveMode.Read);
    }
    static string Norm(string n) { return n.Replace('/', '\\'); }

    Setup()
    {
        try { using (var z = Payload()) { var e = z.GetEntry("app\\version.txt") ?? z.GetEntry("app/version.txt"); if (e != null) using (var r = new StreamReader(e.Open())) ver = r.ReadToEnd().Trim(); } } catch { }
        Text = "Vitrin " + ver + " kurulumu";
        FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; MinimizeBox = true;
        StartPosition = FormStartPosition.CenterScreen; ClientSize = new Size(520, 300); BackColor = Bg; Font = new Font("Segoe UI", 9.5f);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        bool update = File.Exists(Path.Combine(Dst, "Vitrin.exe"));

        var logo = new PictureBox { Location = new Point(32, 34), Size = new Size(64, 64), SizeMode = PictureBoxSizeMode.Zoom, BackColor = Color.Transparent };
        try { logo.Image = new Icon(Icon, 64, 64).ToBitmap(); } catch { }
        title = new Label { Text = "Vitrin " + ver, ForeColor = Tx, Font = new Font("Segoe UI Semibold", 18f), AutoSize = true, Location = new Point(112, 34) };
        sub = new Label { Text = update ? "Vitrin'in yeni sürümü kurulacak. Listen, eklentilerin, ayarların ve geçmişin korunur." : "Film, dizi ve canlı TV keşfi. Yönetici izni gerekmez, yalnızca senin hesabına kurulur.",
            ForeColor = Tx2, AutoSize = false, Size = new Size(380, 44), Location = new Point(114, 74) };
        var where = new Label { Text = "Kurulacağı yer:  " + Dst, ForeColor = Color.FromArgb(109, 109, 124), Font = new Font("Segoe UI", 8.5f), AutoSize = false, Size = new Size(456, 18), Location = new Point(32, 140) };
        desk = new CheckBox { Text = "Masaüstüne kısayol ekle", Checked = true, ForeColor = Tx2, AutoSize = true, Location = new Point(32, 168), FlatStyle = FlatStyle.Flat };
        bar = new ProgressBar { Location = new Point(32, 200), Size = new Size(456, 8), Visible = false };
        status = new Label { Text = "", ForeColor = Tx2, AutoSize = false, Size = new Size(456, 20), Location = new Point(32, 214) };
        go = MakeButton(update ? "Güncelle" : "Kur", true); go.Location = new Point(368, 246);
        cancel = MakeButton("Vazgeç", false); cancel.Location = new Point(256, 246);
        go.Click += (s, e) => { if (done) { Launch(); Close(); } else Start(); };
        cancel.Click += (s, e) => Close();
        Controls.AddRange(new Control[] { logo, title, sub, where, desk, bar, status, go, cancel });
        AcceptButton = go;
    }
    Button MakeButton(string text, bool primary)
    {
        var b = new Button { Text = text, Size = new Size(120, 34), FlatStyle = FlatStyle.Flat, Cursor = Cursors.Hand, Font = new Font("Segoe UI Semibold", 9.5f) };
        b.FlatAppearance.BorderSize = primary ? 0 : 1;
        b.FlatAppearance.BorderColor = Color.FromArgb(56, 56, 70);
        b.BackColor = primary ? Acc : Card; b.ForeColor = primary ? Color.FromArgb(17, 17, 17) : Tx;
        b.FlatAppearance.MouseOverBackColor = primary ? Color.FromArgb(242, 200, 100) : Color.FromArgb(32, 32, 42);
        return b;
    }

    void Start()
    {
        go.Enabled = false; cancel.Enabled = false; desk.Enabled = false; bar.Visible = true;
        bool sc = desk.Checked;
        var th = new Thread(() =>
        {
            string err = null;
            try { Install(sc, (p, t) => BeginInvoke(new Action(() => { bar.Value = Math.Max(0, Math.Min(100, p)); status.Text = t; }))); }
            catch (Exception ex) { err = ex.Message; }
            BeginInvoke(new Action(() =>
            {
                if (err != null) { status.ForeColor = Color.FromArgb(255, 94, 108); status.Text = "Kurulamadı: " + err; go.Text = "Tekrar dene"; go.Enabled = true; cancel.Enabled = true; return; }
                done = true; bar.Value = 100;
                title.Text = "Vitrin kuruldu"; sub.Text = "Başlat menüsünden ya da masaüstündeki kısayoldan açabilirsin. Yeni sürümler uygulamanın içinden, arka planda gelir.";
                status.Text = "Hazır."; go.Text = "Vitrin'i aç"; go.Enabled = true; cancel.Text = "Kapat"; cancel.Enabled = true;
            }));
        });
        th.IsBackground = true; th.Start();
    }

    static void Launch() { try { Process.Start(new ProcessStartInfo(Path.Combine(Dst, "Vitrin.exe")) { WorkingDirectory = Dst, UseShellExecute = true }); } catch { } }

    static void Install(bool desktopShortcut, Action<int, string> progress)
    {
        if (progress == null) progress = (p, t) => { };
        progress(2, "Açık Vitrin kapatılıyor…");
        foreach (var n in new[] { "Vitrin", "rivulet-engine" })
            foreach (var p in Process.GetProcessesByName(n))
                try { if (p.MainModule.FileName.StartsWith(Dst + "\\", StringComparison.OrdinalIgnoreCase)) { p.Kill(); p.WaitForExit(5000); } } catch { }
        Directory.CreateDirectory(Dst);
        using (var z = Payload())
        {
            long total = 0, doneBytes = 0;
            foreach (var e in z.Entries) total += e.Length;
            foreach (var e in z.Entries)
            {
                string rel = Norm(e.FullName);
                if (rel.EndsWith("\\")) continue;
                string to = Path.Combine(Dst, rel);
                bool keep = (rel.StartsWith("mpv\\", StringComparison.OrdinalIgnoreCase) && rel.EndsWith(".conf", StringComparison.OrdinalIgnoreCase)) || rel.Equals("app\\addons-default.json", StringComparison.OrdinalIgnoreCase);
                if (!(keep && File.Exists(to)))
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(to));
                    for (int i = 0; ; i++)
                    {
                        try { using (var src = e.Open()) using (var dst = File.Create(to)) src.CopyTo(dst); break; }
                        catch { if (i >= 20) throw; Thread.Sleep(250); }
                    }
                }
                doneBytes += e.Length;
                progress(5 + (int)(88 * doneBytes / Math.Max(1, total)), "Dosyalar kopyalanıyor… " + Path.GetFileName(rel));
            }
        }
        // indirilmiş ama kurulmamış eski güncelleme kalmasın
        try { Directory.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VitrinPC", "update"), true); } catch { }
        progress(95, "Kısayollar ekleniyor…");
        string exe = Path.Combine(Dst, "Vitrin.exe");
        Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Vitrin.lnk"), exe);
        string deskLnk = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Vitrin.lnk");
        if (desktopShortcut) Shortcut(deskLnk, exe);
        progress(98, "Kaydediliyor…");
        string ver = "";
        try { ver = File.ReadAllText(Path.Combine(Dst, "app", "version.txt")).Trim(); } catch { }
        long kb = 0; try { foreach (var f in Directory.GetFiles(Dst, "*", SearchOption.AllDirectories)) kb += new FileInfo(f).Length / 1024; } catch { }
        using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\Vitrin"))
        {
            k.SetValue("DisplayName", "Vitrin");
            k.SetValue("DisplayVersion", ver);
            k.SetValue("Publisher", "Vitrin");
            k.SetValue("DisplayIcon", "\"" + exe + "\",0");
            k.SetValue("InstallLocation", Dst);
            k.SetValue("UninstallString", "\"" + exe + "\" --uninstall");
            k.SetValue("URLInfoAbout", "https://github.com/recepuysal/vitrin");
            k.SetValue("EstimatedSize", (int)Math.Min(int.MaxValue, kb), Microsoft.Win32.RegistryValueKind.DWord);
            k.SetValue("NoModify", 1, Microsoft.Win32.RegistryValueKind.DWord);
            k.SetValue("NoRepair", 1, Microsoft.Win32.RegistryValueKind.DWord);
        }
        progress(100, "Tamam.");
    }

    static void Shortcut(string lnk, string target)
    {
        try
        {
            var t = Type.GetTypeFromProgID("WScript.Shell");
            object sh = Activator.CreateInstance(t);
            object sc = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnk });
            var st = sc.GetType();
            st.InvokeMember("TargetPath", BindingFlags.SetProperty, null, sc, new object[] { target });
            st.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, sc, new object[] { Path.GetDirectoryName(target) });
            st.InvokeMember("IconLocation", BindingFlags.SetProperty, null, sc, new object[] { target + ",0" });
            st.InvokeMember("Description", BindingFlags.SetProperty, null, sc, new object[] { "Vitrin - film, dizi ve canlı TV" });
            st.InvokeMember("Save", BindingFlags.InvokeMethod, null, sc, null);
        }
        catch { }
    }
}
