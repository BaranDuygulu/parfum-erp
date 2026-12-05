using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using ParfumErp.Desktop.Core;

namespace ParfumErp.Desktop.UI;

/// <summary>
/// Uygulama penceresi: açılışta sunucuyu (aynı süreçte, yalnız 127.0.0.1) başlatır, ardından arayüzü WebView2 içinde gösterir.
/// Pencere kapanınca sunucu durur.
/// </summary>
internal sealed class MainForm : Form
{
    private AppConfig _config;
    private readonly bool _devTools;
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill, Visible = false, DefaultBackgroundColor = Theme.Surface };
    private readonly Panel _splash = new() { Dock = DockStyle.Fill, BackColor = Theme.Charcoal };
    private readonly Label _status = new() { AutoSize = false, TextAlign = ContentAlignment.TopCenter, ForeColor = Color.FromArgb(0xD6, 0xD3, 0xD1), Font = Theme.Body };
    private readonly ProgressBar _progress = new() { Style = ProgressBarStyle.Marquee, MarqueeAnimationSpeed = 30, Height = 6 };
    private readonly FlowLayoutPanel _errorButtons = new() { AutoSize = true, FlowDirection = FlowDirection.LeftToRight, Visible = false, BackColor = Color.Transparent };
    private readonly CancellationTokenSource _lifetime = new();
    private ServerHost? _server;
    private bool _shown;

    public MainForm(AppConfig config, bool devTools)
    {
        _config = config;
        _devTools = devTools;
        Text = AppPaths.DisplayName;
        Icon = Theme.AppIcon();
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        MinimumSize = new Size(1024, 680);
        Size = new Size(1440, 900);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        BackColor = Theme.Charcoal;

        BuildSplash();
        Controls.Add(_web);
        Controls.Add(_splash);

        // Pencere simge durumuna küçültülünce arayüz belleği düşük hedefe çekilir (4 GB bilgisayarda diğer programlara yer açar);
        // geri açılınca normale döner. Veri ve sayfa durumu korunur.
        Resize += (_, _) =>
        {
            if (_web.CoreWebView2 is { } core)
            {
                core.MemoryUsageTargetLevel = WindowState == FormWindowState.Minimized
                    ? CoreWebView2MemoryUsageTargetLevel.Low
                    : CoreWebView2MemoryUsageTargetLevel.Normal;
            }
        };
    }

    private void BuildSplash()
    {
        var mark = new BrandMark { Size = new Size(72, 72) };
        var title = new Label { Text = AppPaths.DisplayName, ForeColor = Color.White, Font = Theme.Title, AutoSize = true, BackColor = Color.Transparent };
        var retry = Theme.PrimaryButton("Tekrar dene");
        retry.Width = 140;
        retry.Click += async (_, _) => await StartAsync();
        var log = Theme.SecondaryButton("Günlüğü aç");
        log.Width = 140;
        log.Click += (_, _) => WindowsIntegration.OpenInShell(Log.CurrentFile);
        _errorButtons.Controls.Add(retry);
        _errorButtons.Controls.Add(log);

        _splash.Controls.AddRange([mark, title, _status, _progress, _errorButtons]);
        _splash.Resize += (_, _) =>
        {
            var cx = _splash.Width / 2;
            var top = Math.Max(40, _splash.Height / 2 - 140);
            mark.Location = new Point(cx - mark.Width / 2, top);
            title.Location = new Point(cx - title.Width / 2, mark.Bottom + 18);
            _status.Size = new Size(Math.Min(640, _splash.Width - 40), 60);
            _status.Location = new Point(cx - _status.Width / 2, title.Bottom + 14);
            _progress.Width = 320;
            _progress.Location = new Point(cx - 160, _status.Bottom + 4);
            _errorButtons.Location = new Point(cx - _errorButtons.Width / 2, _progress.Bottom + 20);
        };
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        _shown = true;
        // Yerel ağ ayarı değişince (bu pencerenin kendi sunucusu varsa) sunucu yeniden kurulur ve arayüz yeniden açılır.
        ServerRestart.Requested += () => BeginInvoke(async () =>
        {
            if (_server is null || IsDisposed)
            {
                return;
            }

            _config = AppConfig.Load() ?? _config;
            await StartAsync();
        });
        await StartAsync();
    }

    private async Task StartAsync()
    {
        _errorButtons.Visible = false;
        _progress.Visible = true;
        _progress.Style = ProgressBarStyle.Marquee;
        _status.ForeColor = Color.FromArgb(0xD6, 0xD3, 0xD1);
        try
        {
            if (_server is not null)
            {
                await _server.DisposeAsync();
                _server = null;
            }

            var progress = new Progress<ServerProgress>(ShowProgress);
            var ct = _lifetime.Token;

            // Arka plan sunucusu (--app --headless, oturum açılışında) zaten çalışıyorsa ikinci sunucu başlatılmaz; pencere ona bağlanır.
            if (await ServerHost.FindRunningAsync(_config.Port, ct) is { } running)
            {
                Log.Info($"Arka planda çalışan sunucu kullanılıyor: {running}");
                ShowProgress(new ServerProgress("Arayüz açılıyor…"));
                await OpenUiAsync(running);
                return;
            }

            // Mobil erişim açıksa (arka plan kaydı var) sunucu pencereye değil arka plana bağlı çalışır: pencere kapanınca telefonlar
            // bağlantıyı kaybetmez. Arka plan sunucusu başlatılır ve hazır olması beklenir.
            if (BackgroundTask.IsRegistered() && await StartBackgroundServerAsync(ct) is { } background)
            {
                ShowProgress(new ServerProgress("Arayüz açılıyor…"));
                await OpenUiAsync(background);
                return;
            }

            var server = new ServerHost();
            _server = server;

            // Sunucu ve veritabanı işleri arayüz iş parçacığını meşgul etmesin.
            await Task.Run(async () =>
            {
                if (_config.UsesLocalDb)
                {
                    ((IProgress<ServerProgress>)progress).Report(new ServerProgress("Veritabanı motoru başlatılıyor…"));
                    await Prerequisites.StartLocalDbAsync(ct);
                }

                server.Build(_config, ServerHost.PickPort(_config.Port), progress);
                await server.InitializeDatabaseAsync(_config, progress, ct);
                ((IProgress<ServerProgress>)progress).Report(new ServerProgress("Sunucu başlatılıyor…"));
                await server.StartAsync(ct);
            }, ct);

            Log.Info($"Sunucu hazır: {server.BaseUrl}");
            ShowProgress(new ServerProgress("Arayüz açılıyor…"));
            await OpenUiAsync(server.BaseUrl);
        }
        catch (OperationCanceledException) when (_lifetime.IsCancellationRequested)
        {
            // Pencere kapatıldı.
        }
        catch (Exception ex)
        {
            Log.Error("Uygulama başlatılamadı", ex);
            ShowError(ex);
        }
    }

    private async Task<string?> StartBackgroundServerAsync(CancellationToken ct)
    {
        var exe = Path.Combine(_config.InstallDir, AppPaths.ExeFileName);
        if (!File.Exists(exe))
        {
            return null;
        }

        ShowProgress(new ServerProgress("Sunucu arka planda başlatılıyor…"));
        Log.Info("Arka plan sunucusu başlatılıyor (mobil erişim açık).");
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(exe, "--app --headless")
        {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = _config.InstallDir,
        });
        // İlk açılışta veritabanı güncellemesi birkaç dakika sürebilir.
        for (var i = 0; i < 360; i++)
        {
            await Task.Delay(500, ct);
            if (await ServerHost.FindRunningAsync(_config.Port, ct) is { } url)
            {
                return url;
            }
        }

        Log.Warn("Arka plan sunucusu zamanında hazır olmadı; pencere kendi sunucusunu başlatıyor.");
        return null;
    }

    private async Task OpenUiAsync(string url)
    {
        if (Prerequisites.WebView2Version() is null)
        {
            // WebView2 yoksa (nadir): uygulama varsayılan tarayıcıda açılır, bu pencere sunucuyu çalışır tutar.
            WindowsIntegration.OpenInShell(url + StartPath());
            _progress.Visible = false;
            _status.Text = $"{AppPaths.DisplayName} tarayıcınızda açıldı ({url}).\nBu pencereyi kapatınca uygulama durur.";
            WindowState = FormWindowState.Normal;
            Size = new Size(700, 480);
            return;
        }

        var environment = await CoreWebView2Environment.CreateAsync(null, AppPaths.WebViewDir);
        await _web.EnsureCoreWebView2Async(environment);
        var core = _web.CoreWebView2;
        var settings = core.Settings;
        settings.AreDevToolsEnabled = _devTools;
        settings.AreBrowserAcceleratorKeysEnabled = false; // F1/F2/F3 kısayolları uygulamaya gitsin
        settings.IsStatusBarEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        settings.AreDefaultContextMenusEnabled = true;

        core.DocumentTitleChanged += (_, _) => Text = string.IsNullOrWhiteSpace(core.DocumentTitle) ? AppPaths.DisplayName : core.DocumentTitle;

        // Etiket yazdırma köprüsü: arayüz window.chrome.webview.postMessage ile yazıcı listesi ister / etiket basar.
        var printBridge = new PrintBridge(this, environment);
        core.WebMessageReceived += async (_, args) =>
        {
            // Yalnız programın kendi sayfasından gelen mesajlar işlenir.
            if (!args.Source.StartsWith(url, StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            var reply = await printBridge.HandleAsync(args.TryGetWebMessageAsString() ?? args.WebMessageAsJson);
            core.PostWebMessageAsJson(reply.ToJsonString());
        };
        core.NewWindowRequested += (_, args) =>
        {
            // Uygulama dışı bağlantılar varsayılan tarayıcıda açılır.
            if (!args.Uri.StartsWith(url, StringComparison.OrdinalIgnoreCase))
            {
                args.Handled = true;
                WindowsIntegration.OpenInShell(args.Uri);
            }
        };

        var firstLoad = true;
        core.NavigationCompleted += (_, args) =>
        {
            Log.Info($"Arayüz yüklendi: başarı={args.IsSuccess}, durum={args.WebErrorStatus}");
            if (!firstLoad)
            {
                return;
            }

            firstLoad = false;
            if (args.IsSuccess)
            {
                _web.Visible = true;
                _splash.Visible = false;
                _web.Focus();
                // Arayüz açıldıktan sonra, düşük öncelikle: eski sürümlerin geçici klasörlerini temizle (disk dolmasın).
                _ = Task.Run(async () =>
                {
                    await Task.Delay(TimeSpan.FromSeconds(30));
                    ExtractionCleanup.RemoveStale();
                });
            }
            else
            {
                ShowError(new InvalidOperationException($"Arayüz yüklenemedi ({args.WebErrorStatus})."));
            }
        };

        Log.Info($"WebView2 {Prerequisites.WebView2Version()} ile açılıyor: {url}");
        core.Navigate(url + StartPath());
    }

    /// <summary>
    /// Açılış adresi. Temiz kurulumda kurulum anahtarı varsa ilk kurulum sihirbazı açılır (anahtar adres parçasında: sunucuya ve
    /// günlüklere gitmez). Kurulum tamamlandıysa sihirbaz kendiliğinden ana sayfaya / giriş ekranına geçer.
    /// </summary>
    private string StartPath() =>
        string.IsNullOrEmpty(_config.SetupToken) ? "/" : "/setup#kurulum=" + Uri.EscapeDataString(_config.SetupToken);

    private void ShowProgress(ServerProgress p)
    {
        _status.Text = p.Message;
        if (p.Fraction is { } fraction)
        {
            _progress.Style = ProgressBarStyle.Continuous;
            _progress.Value = (int)Math.Clamp(fraction * 100, 0, 100);
        }
    }

    private void ShowError(Exception ex)
    {
        _web.Visible = false;
        _splash.Visible = true;
        _progress.Visible = false;
        _status.ForeColor = Color.FromArgb(0xFC, 0xA5, 0xA5);
        _status.Text = "Program başlatılamadı: " +
                       (ex is InstallException or ParfumErp.Api.Seeding.DatabaseUpdateBlockedException ? ex.Message : ex.GetBaseException().Message);
        _errorButtons.Visible = true;
        OnResize(EventArgs.Empty);
        _splash.PerformLayout();
    }

    /// <summary>İkinci kez açılmaya çalışılınca mevcut pencere öne gelir.</summary>
    public void ActivateFromSecondInstance()
    {
        if (!_shown)
        {
            return;
        }

        if (WindowState == FormWindowState.Minimized)
        {
            WindowState = FormWindowState.Maximized;
        }

        Activate();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        _lifetime.Cancel();
        base.OnFormClosing(e);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        base.OnFormClosed(e);
        _web.Dispose();
        if (_server is not null)
        {
            // Sunucu kapanırken arayüz donmasın; en fazla birkaç saniye beklenir.
            Task.Run(async () => await _server.DisposeAsync()).Wait(TimeSpan.FromSeconds(6));
        }

        _lifetime.Dispose();
    }
}
