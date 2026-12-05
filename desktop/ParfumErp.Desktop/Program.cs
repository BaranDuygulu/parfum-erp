using System.Security.Cryptography;
using System.Text;
using ParfumErp.Desktop.Core;
using ParfumErp.Desktop.UI;
using WinApp = System.Windows.Forms.Application;

namespace ParfumErp.Desktop;

/// <summary>
/// Tek exe, üç görev:
/// <list type="bullet">
/// <item>Kurulum klasörü dışından çalıştırılınca (indirilen "ParfumERP-Kurulum.exe") → kurulum sihirbazı.</item>
/// <item>Kurulum klasöründen çalıştırılınca (masaüstü kısayolu) → uygulama penceresi.</item>
/// <item><c>--uninstall</c> → kaldırma (Uygulamalar ve özellikler).</item>
/// </list>
/// Otomasyon / test: <c>--install --silent [--fresh] [--no-mobile] [--firewall] [--prevent-sleep] [--install-dir D] [--no-demo] [--no-shortcuts] [--no-register] [--no-launch] [--connection CS]</c>,
/// <c>--app [--headless] [--exit-after SN] [--devtools]</c>.
/// </summary>
internal static class Program
{
    [STAThread]
    private static int Main(string[] argv)
    {
        var args = new CommandLine(argv);

        // Yönetici olarak açılan yardımcı süreç: yalnız LocalDB'yi indirir ve kurar.
        if (args.Value("--setup-localdb") is { } workDir)
        {
            return Prerequisites.RunElevatedLocalDbSetupAsync(workDir).GetAwaiter().GetResult();
        }

        if (args.Has("--silent"))
        {
            Log.Echo = true;
        }

        // Tanılama: önkoşul durumu ve indirilen bir dosyanın Microsoft imzası (destek / test için).
        if (args.Value("--verify-signature") is { } signedFile)
        {
            var ok = Authenticode.IsSignedByMicrosoft(signedFile, out var detail);
            Console.WriteLine($"{(ok ? "GEÇERLİ" : "GEÇERSİZ")} {detail}");
            return ok ? 0 : 1;
        }

        // Uzaktan erişim (aracı portalı / tünel) için: sunucunun pencere kapalıyken de çalışması. Kullanıcı isteğiyle,
        // yalnız bu Windows kullanıcısı için oturum açılışında başlayan bir zamanlanmış görev oluşturur / kaldırır.
        if (args.Has("--register-background") || args.Has("--unregister-background"))
        {
            Log.Echo = true;
            return BackgroundTask.Run(register: args.Has("--register-background"));
        }

        if (args.Has("--check-prerequisites"))
        {
            Console.WriteLine($"WebView2: {Prerequisites.WebView2Version() ?? "YOK"}");
            Console.WriteLine($"LocalDB: {(Prerequisites.IsLocalDbInstalled() ? string.Join(", ", Prerequisites.InstalledLocalDbVersions()) : "YOK")}");
            Console.WriteLine($"SqlLocalDB.exe: {Prerequisites.FindSqlLocalDbExe() ?? "YOK"}");
            return 0;
        }

        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Error("Beklenmeyen hata", e.ExceptionObject as Exception);
        ApplicationConfiguration.Initialize();
        WinApp.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        WinApp.ThreadException += (_, e) =>
        {
            Log.Error("Arayüz hatası", e.Exception);
            MessageBox.Show("İşlem sırasında bir hata oluştu. Lütfen tekrar deneyin.\n\n" + e.Exception.Message, AppPaths.DisplayName,
                MessageBoxButtons.OK, MessageBoxIcon.Error);
        };

        if (args.Has("--uninstall"))
        {
            return UninstallDialog.Run(args.Has("--silent"), args.Has("--delete-data"));
        }

        if (args.Has("--install") && args.Has("--silent"))
        {
            return SilentInstall(args);
        }

        var config = AppConfig.Load();
        var installedHere = config is { InstallDir.Length: > 0 } &&
                            AppPaths.SamePath(Path.GetDirectoryName(AppPaths.CurrentExe)!, config.InstallDir);

        if (args.Has("--app") || (installedHere && !args.Has("--install")))
        {
            if (config is null)
            {
                MessageBox.Show($"{AppPaths.DisplayName} henüz kurulmamış. Kurulum başlatılıyor.", AppPaths.DisplayName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                WinApp.Run(new InstallerForm(null, new InstallerDefaults(args.Value("--install-dir"), args.Value("--connection"), !args.Has("--no-shortcuts"), !args.Has("--no-register"))));
                return 0;
            }

            return args.Has("--headless") ? RunHeadless(config, args) : RunApp(config, args.Has("--devtools"));
        }

        WinApp.Run(new InstallerForm(config, new InstallerDefaults(args.Value("--install-dir"), args.Value("--connection"), !args.Has("--no-shortcuts"), !args.Has("--no-register"))));
        return 0;
    }

    private static int RunApp(AppConfig config, bool devTools)
    {
        // Tek kopya: ikinci açılış mevcut pencereyi öne getirir.
        var id = InstanceId();
        using var mutex = new Mutex(true, $@"Local\ParfumERP.App.{id}", out var first);
        using var activate = new EventWaitHandle(false, EventResetMode.AutoReset, $@"Local\ParfumERP.Activate.{id}");
        if (!first)
        {
            activate.Set();
            return 0;
        }

        Log.Info($"{AppPaths.DisplayName} {AppPaths.Version} açılıyor ({AppPaths.CurrentExe})");
        using var form = new MainForm(config, devTools);
        var listener = new Thread(() =>
        {
            while (activate.WaitOne())
            {
                if (form.IsDisposed)
                {
                    return;
                }

                form.BeginInvoke(form.ActivateFromSecondInstance);
            }
        }) { IsBackground = true };
        listener.Start();
        WinApp.Run(form);
        return 0;
    }

    /// <summary>Pencere açmadan sunucuyu çalıştırır (otomasyon / sorun giderme).</summary>
    private static int RunHeadless(AppConfig config, CommandLine args)
    {
        Log.Echo = true;
        // Tek arka plan sunucusu: oturum açılışı ve pencere aynı anda başlatırsa ikincisi çıkar.
        using var single = new Mutex(true, $@"Local\ParfumERP.Server.{InstanceId()}", out var first);
        if (!first || ServerHost.FindRunningAsync(config.Port, CancellationToken.None).GetAwaiter().GetResult() is not null)
        {
            Log.Info("Sunucu zaten çalışıyor.");
            return 0;
        }

        return Task.Run(async () =>
        {
            try
            {
                var progress = new Progress<ServerProgress>(p => Log.Info(p.Message));
                if (config.UsesLocalDb)
                {
                    await Prerequisites.StartLocalDbAsync(CancellationToken.None);
                }

                var seconds = int.TryParse(args.Value("--exit-after"), out var s) ? s : -1;
                var stopAt = seconds > 0 ? DateTime.UtcNow.AddSeconds(seconds) : DateTime.MaxValue;
                while (true)
                {
                    // Yerel ağ ayarı değişince sunucu aynı süreçte yeniden kurulur (ayarlar dosyadan tekrar okunur).
                    var restart = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                    void OnRestart() => restart.TrySetResult();
                    ServerRestart.Requested += OnRestart;
                    try
                    {
                        await using var server = new ServerHost();
                        var current = AppConfig.Load() ?? config;
                        server.Build(current, ServerHost.PickPort(current.Port), progress);
                        await server.InitializeDatabaseAsync(current, progress, CancellationToken.None);
                        await server.StartAsync(CancellationToken.None);
                        Log.Info("HAZIR " + server.BaseUrl + (server.LanListening ? $" · yerel ağ https :{current.LanPort}" : ""));
                        var remaining = stopAt == DateTime.MaxValue ? Timeout.InfiniteTimeSpan : stopAt - DateTime.UtcNow;
                        if (remaining != Timeout.InfiniteTimeSpan && remaining <= TimeSpan.Zero)
                        {
                            return 0;
                        }

                        var finished = await Task.WhenAny(restart.Task, Task.Delay(remaining));
                        if (finished != restart.Task)
                        {
                            return 0;
                        }

                        Log.Info("Sunucu yeniden başlatılıyor (bağlantı ayarı değişti)…");
                    }
                    finally
                    {
                        ServerRestart.Requested -= OnRestart;
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Error("Sunucu başlatılamadı", ex);
                return 1;
            }
        }).GetAwaiter().GetResult();
    }

    private static int SilentInstall(CommandLine args)
    {
        var options = new InstallOptions(
            args.Value("--install-dir") ?? AppPaths.DefaultInstallDir,
            DemoData: !args.Has("--no-demo"),
            DesktopShortcut: !args.Has("--no-shortcuts"),
            StartMenuShortcut: !args.Has("--no-shortcuts"),
            RegisterUninstall: !args.Has("--no-register"),
            ConnectionOverride: args.Value("--connection"),
            FreshInstall: args.Has("--fresh"),
            MobileAccess: !args.Has("--no-mobile"),
            FirewallRule: args.Has("--firewall"),
            PreventSleepOnAc: args.Has("--prevent-sleep"));
        var installer = new Installer(options, new Progress<StepUpdate>(u =>
            Log.Info($"[{u.Step + 1}/{Installer.Steps.Length}] {Installer.Steps[u.Step]}: {u.State} {u.Detail}")));
        try
        {
            Task.Run(() => installer.RunAsync(CancellationToken.None)).GetAwaiter().GetResult();
            Log.Info($"Veritabanı: {installer.DatabaseSummary}" + (installer.ArchiveFolder is { } a ? $" · eski kurulum arşivi: {a}" : ""));
            if (!args.Has("--no-launch"))
            {
                installer.LaunchInstalledApp();
            }

            return 0;
        }
        catch (Exception ex)
        {
            Log.Error("Sessiz kurulum başarısız", ex);
            return 1;
        }
    }

    /// <summary>Veri klasörüne göre örnek kimliği (test için ayrı veri klasörüyle ikinci kopya çalışabilir).</summary>
    private static string InstanceId() =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(AppPaths.DataRoot.ToUpperInvariant())))[..12];

    private sealed class CommandLine(string[] args)
    {
        public bool Has(string name) => args.Any(a => string.Equals(a, name, StringComparison.OrdinalIgnoreCase));

        public string? Value(string name)
        {
            var index = Array.FindIndex(args, a => string.Equals(a, name, StringComparison.OrdinalIgnoreCase));
            return index >= 0 && index + 1 < args.Length ? args[index + 1] : null;
        }
    }
}
