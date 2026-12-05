using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using ParfumErp.Api;
using ParfumErp.Api.Infrastructure;

namespace ParfumErp.Desktop.Core;

/// <summary>İlerleme bildirimi: metin + (biliniyorsa) 0–1 arası oran.</summary>
internal readonly record struct ServerProgress(string Message, double? Fraction = null);

/// <summary>
/// Altaylı Parfüme sunucusunu (web API + ön yüz) masaüstü uygulamasının içinde, yalnız bu bilgisayara açık
/// (127.0.0.1) çalıştırır. Pencere kapanınca sunucu da durur.
/// </summary>
internal sealed partial class ServerHost : IAsyncDisposable
{
    private WebApplication? _app;

    public string BaseUrl { get; private set; } = "";

    public static int PickPort(int preferred)
    {
        if (preferred is > 1024 and < 65536 && IsFree(preferred))
        {
            return preferred;
        }

        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    private static bool IsFree(int port)
    {
        try
        {
            var listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();
            listener.Stop();
            return true;
        }
        catch (SocketException)
        {
            return false;
        }
    }

    /// <summary>
    /// Bu bilgisayarda, verilen portta zaten çalışan bir Altaylı Parfüme sunucusu (ör. arka plan modu) varsa adresini döndürür.
    /// Yalnız 127.0.0.1 denetlenir; yanıt uygulamanın kendi sağlık yanıtı değilse null döner.
    /// </summary>
    public static async Task<string?> FindRunningAsync(int port, CancellationToken ct)
    {
        if (port is <= 1024 or >= 65536 || IsFree(port))
        {
            return null;
        }

        var url = $"http://127.0.0.1:{port}";
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
            var body = await http.GetStringAsync(url + "/health", ct);
            return body.Contains("\"app\":\"ParfumERP\"", StringComparison.Ordinal) ? url : null;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return null;
        }
    }

    /// <summary>Sunucuyu kurar (henüz dinlemeye başlamaz).</summary>
    public void Build(AppConfig config, int port, IProgress<ServerProgress>? progress = null)
    {
        BaseUrl = $"http://127.0.0.1:{port}";
        var settings = new Dictionary<string, string?>
        {
            ["ConnectionStrings:Default"] = config.ConnectionString,
            ["Jwt:Secret"] = config.JwtSecret,
            ["Seed:DemoData"] = config.DemoData.ToString(),
            ["Security:ForcePasswordChangeForSeedUsers"] = config.ForcePasswordChange.ToString(),
            ["Security:InitialAdminPassword"] = config.InitialAdminPassword,
            ["Security:SetupToken"] = config.SetupToken,
            ["Portal:PublicUrl"] = config.TunnelEnabled ? config.PublicUrl : null,
            ["Storage:UploadsPath"] = AppPaths.UploadsDir,
            // Yedekleme: güncelleme öncesi zorunlu yedek, günlük otomatik yedek, elle yedek ve geri yükleme.
            ["Backup:Directory"] = string.IsNullOrWhiteSpace(config.BackupDirectory) ? AppPaths.BackupsDir : config.BackupDirectory,
            ["Backup:ServerDirectory"] = config.BackupServerDirectory,
            ["Backup:AppVersion"] = AppPaths.Version,
            ["Cors:Origins"] = BaseUrl,
            ["Ai:Provider"] = "RuleBased",
            ["AllowedHosts"] = "*",
            ["Logging:LogLevel:Default"] = "Warning",
            ["Logging:LogLevel:ParfumErp"] = "Information",
            ["Logging:LogLevel:Microsoft.EntityFrameworkCore"] = "Warning",
            ["Logging:LogLevel:Microsoft.AspNetCore"] = "Warning",
        };

        // Yerel ağ (Wi-Fi) https dinleyicisi: mağazadaki telefonlar bu bilgisayarın yerel adresine bağlanır. Sertifika üretilemez ya da
        // port doluysa program yine çalışır (yalnız yerel ağ erişimi kapalı kalır).
        X509Certificate2? lanCertificate = null;
        string? lanFingerprint = null;
        if (config.LanEnabled)
        {
            try
            {
                if (IsFreeOnAll(config.LanPort))
                {
                    lanCertificate = LanCertificate.LoadOrCreate();
                    lanFingerprint = LanCertificate.Fingerprint(lanCertificate);
                }
                else
                {
                    Log.Warn($"Yerel ağ portu {config.LanPort} kullanımda; yerel ağ erişimi bu açılışta kapalı.");
                }
            }
            catch (Exception ex)
            {
                Log.Error("Yerel ağ sertifikası hazırlanamadı; yerel ağ erişimi kapalı", ex);
            }
        }

        LanListening = lanCertificate is not null;
        _config = config;
        var host = new DesktopRemoteAccessHost(config, lanFingerprint, LanListening);
        _app = ErpHost.Build(new ErpHostOptions
        {
            LoadDotEnv = false,
            ContentRootPath = AppContext.BaseDirectory,
            EnvironmentName = "Production",
            Configuration = settings,
            ConfigureServices = services => services.AddSingleton<IRemoteAccessHost>(host),
            ConfigureKestrel = kestrel =>
            {
                kestrel.Listen(IPAddress.Loopback, port);
                if (lanCertificate is not null)
                {
                    kestrel.Listen(IPAddress.Any, config.LanPort, listen => listen.UseHttps(lanCertificate));
                }
            },
            ConfigureLogging = logging =>
            {
                logging.ClearProviders();
                logging.AddProvider(new FileLoggerProvider());
                if (progress is not null)
                {
                    logging.AddProvider(new ProgressLoggerProvider(message => progress.Report(Translate(message))));
                }
            },
        });
    }

    /// <summary>Migration + kurulum verisi + (seçildiyse, ilk seferde) demo işletme verisi.</summary>
    public async Task InitializeDatabaseAsync(AppConfig config, IProgress<ServerProgress>? progress, CancellationToken ct)
    {
        if (config.UsesLocalDb)
        {
            progress?.Report(new ServerProgress("Veritabanı dosyası hazırlanıyor…"));
            await EnsureLocalDatabaseFilesAsync(config, ct);
        }

        progress?.Report(new ServerProgress("Veritabanı yapısı güncelleniyor…"));
        await ErpHost.InitializeDatabaseAsync(_app ?? throw new InvalidOperationException("Sunucu kurulmadı."), ct);
    }

    /// <summary>Yerel ağ (https) dinleyicisi açık mı.</summary>
    public bool LanListening { get; private set; }

    private AppConfig? _config;

    public async Task StartAsync(CancellationToken ct)
    {
        await (_app ?? throw new InvalidOperationException("Sunucu kurulmadı.")).StartAsync(ct);
        if (LanListening && _config is not null)
        {
            Log.Info($"Yerel ağ erişimi: {string.Join(", ", LanNetwork.Urls(_config.LanPort))}");
        }

        if (_config is not null)
        {
            DesktopRemoteAccessHost.StartTunnelIfConfigured(_config);
        }
    }

    private static bool IsFreeOnAll(int port)
    {
        try
        {
            var listener = new TcpListener(IPAddress.Any, port);
            listener.Start();
            listener.Stop();
            return true;
        }
        catch (SocketException)
        {
            return false;
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (_app is null)
        {
            return;
        }

        CloudflareTunnel.Instance.Stop();
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await _app.StopAsync(cts.Token);
        }
        catch (Exception ex)
        {
            Log.Warn("Sunucu durdurulurken: " + ex.Message);
        }

        await _app.DisposeAsync();
        _app = null;
    }

    /// <summary>
    /// LocalDB veritabanını uygulamanın veri klasöründe oluşturur (varsayılan kullanıcı klasörü yerine). Dosyalar duruyor
    /// ama veritabanı kayıtlı değilse (ör. LocalDB örneği yeniden oluşturulduysa) dosyaları yeniden bağlar.
    /// </summary>
    internal static async Task EnsureLocalDatabaseFilesAsync(AppConfig config, CancellationToken ct)
    {
        Directory.CreateDirectory(AppPaths.DatabaseDir);
        var name = config.DatabaseName;
        var mdf = Path.Combine(AppPaths.DatabaseDir, name + ".mdf");
        var ldf = Path.Combine(AppPaths.DatabaseDir, name + "_log.ldf");
        var master = new SqlConnectionStringBuilder(config.ConnectionString) { InitialCatalog = "master" }.ConnectionString;

        // LocalDB örneği ilk bağlantıda başlatılır; ilk açılış birkaç saniye sürebilir.
        await using var connection = new SqlConnection(master);
        await OpenWithRetryAsync(connection, ct);
        await LocalDbMemory.ApplyAsync(connection, ct);

        await using (var check = connection.CreateCommand())
        {
            check.CommandText = "SELECT DB_ID(@name)";
            check.Parameters.AddWithValue("@name", name);
            if (await check.ExecuteScalarAsync(ct) is not DBNull and not null)
            {
                return;
            }
        }

        var quotedName = "[" + name.Replace("]", "]]") + "]";
        string Literal(string value) => "N'" + value.Replace("'", "''") + "'";
        var sql = File.Exists(mdf)
            ? $"CREATE DATABASE {quotedName} ON (FILENAME = {Literal(mdf)})" + (File.Exists(ldf) ? $", (FILENAME = {Literal(ldf)})" : "") +
              (File.Exists(ldf) ? " FOR ATTACH" : " FOR ATTACH_REBUILD_LOG")
            : $"CREATE DATABASE {quotedName} ON PRIMARY (NAME = {Literal(name)}, FILENAME = {Literal(mdf)}) " +
              $"LOG ON (NAME = {Literal(name + "_log")}, FILENAME = {Literal(ldf)})";

        await using var create = connection.CreateCommand();
        create.CommandText = sql;
        create.CommandTimeout = 180;
        await create.ExecuteNonQueryAsync(ct);
        Log.Info((File.Exists(mdf) ? "Veritabanı hazır: " : "Veritabanı oluşturuldu: ") + mdf);
    }

    private static async Task OpenWithRetryAsync(SqlConnection connection, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await connection.OpenAsync(ct);
                return;
            }
            catch (SqlException ex) when (attempt < 5)
            {
                Log.Warn($"Veritabanına bağlanılamadı (deneme {attempt}/5): {ex.Message}");
                await Task.Delay(TimeSpan.FromSeconds(3), ct);
            }
        }
    }

    /// <summary>Sunucunun kurulum günlüklerini kullanıcıya gösterilecek Türkçe duruma çevirir.</summary>
    private static ServerProgress Translate(string message)
    {
        if (DayPattern().Match(message) is { Success: true } match &&
            DateOnly.TryParseExact(match.Value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
        {
            var today = DateOnly.FromDateTime(DateTime.Today);
            var fraction = Math.Clamp(1 - (today.DayNumber - day.DayNumber) / 182.0, 0, 1);
            return new ServerProgress($"Demo veriler hazırlanıyor… ({day:dd.MM.yyyy} tamamlandı)", fraction);
        }

        if (message.Contains("demo işletme verisi üretiliyor", StringComparison.OrdinalIgnoreCase))
        {
            return new ServerProgress("Demo veriler hazırlanıyor: 6 aylık üretim, satış ve tahsilat geçmişi (1–2 dakika)…", 0);
        }

        if (message.Contains("migration", StringComparison.OrdinalIgnoreCase))
        {
            return new ServerProgress("Veritabanı yapısı güncelleniyor…");
        }

        if (message.Contains("Demo veri hazır", StringComparison.OrdinalIgnoreCase))
        {
            return new ServerProgress("Demo veriler hazır.", 1);
        }

        return new ServerProgress(message);
    }

    [GeneratedRegex(@"\d{4}-\d{2}-\d{2}")]
    private static partial Regex DayPattern();
}
