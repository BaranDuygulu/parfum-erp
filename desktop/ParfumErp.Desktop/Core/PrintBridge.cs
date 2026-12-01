using System.Drawing.Printing;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ParfumErp.Desktop.Core;

/// <summary>
/// Arayüzden gelen yazdırma isteklerini Windows'a iletir (yalnız masaüstü uygulamasında).
/// <list type="bullet">
/// <item><c>printers.list</c>: kurulu yazıcılar ve varsayılan yazıcı.</item>
/// <item><c>labels.print</c>: etiket HTML'i görünmez bir WebView2'de açılır ve Windows yazıcı sürücüsüyle, sayfa boyutu = etiket boyutu,
/// kenar boşluğu 0 olarak basılır. Sonuç WebView2'nin baskı durumudur (yazıcıya/kuyruğa gönderildi ya da hata).</item>
/// <item><c>raw.print</c>: yazıcının komut dili (örn. TSPL) ham bayt olarak Windows kuyruğuna "RAW" türüyle gönderilir.</item>
/// </list>
/// Not: Windows "gönderildi" bilgisini verir; kâğıt bitmesi ya da sıkışma her yazıcı sürücüsünde bildirilmez. Arayüz bu ayrımı kullanıcıya söyler.
/// </summary>
internal sealed class PrintBridge(Control host, CoreWebView2Environment environment)
{
    private WebView2? _printer;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public async Task<JsonObject> HandleAsync(string json)
    {
        var message = JsonNode.Parse(json)?.AsObject() ?? throw new InvalidOperationException("Geçersiz mesaj.");
        var type = message["type"]?.GetValue<string>();
        var requestId = message["requestId"]?.GetValue<string>();
        var reply = new JsonObject { ["requestId"] = requestId, ["type"] = type };
        try
        {
            switch (type)
            {
                case "printers.list":
                    reply["printers"] = new JsonArray(PrinterSettings.InstalledPrinters.Cast<string>().Select(p => (JsonNode)p).ToArray());
                    reply["defaultPrinter"] = new PrinterSettings().PrinterName;
                    reply["ok"] = true;
                    break;
                case "labels.print":
                    var status = await PrintHtmlAsync(message["html"]!.GetValue<string>(), message["widthMm"]!.GetValue<double>(),
                        message["heightMm"]!.GetValue<double>(), message["printerName"]?.GetValue<string>());
                    reply["ok"] = status == CoreWebView2PrintStatus.Succeeded;
                    reply["status"] = status.ToString();
                    reply["message"] = status switch
                    {
                        CoreWebView2PrintStatus.Succeeded => "Etiketler yazıcıya gönderildi.",
                        CoreWebView2PrintStatus.PrinterUnavailable => "Yazıcı bulunamadı ya da çevrimdışı. Bağlantısını ve sürücüsünü kontrol edin.",
                        _ => "Yazdırma başarısız oldu.",
                    };
                    break;
                case "raw.print":
                    var bytes = Convert.FromBase64String(message["base64"]!.GetValue<string>());
                    var printer = message["printerName"]?.GetValue<string>() ?? throw new InvalidOperationException("Yazıcı seçilmedi.");
                    RawPrinter.Send(printer, bytes, message["documentName"]?.GetValue<string>() ?? "Altayli etiket");
                    reply["ok"] = true;
                    reply["message"] = $"{bytes.Length} bayt komut yazıcı kuyruğuna gönderildi.";
                    break;
                default:
                    throw new InvalidOperationException($"Bilinmeyen istek: {type}");
            }
        }
        catch (Exception ex)
        {
            Log.Error($"Yazdırma isteği başarısız ({type})", ex);
            reply["ok"] = false;
            reply["message"] = ex.Message;
        }

        return reply;
    }

    private async Task<CoreWebView2PrintStatus> PrintHtmlAsync(string html, double widthMm, double heightMm, string? printerName)
    {
        await _gate.WaitAsync();
        try
        {
            var view = await EnsurePrinterViewAsync();
            var loaded = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            void OnCompleted(object? sender, CoreWebView2NavigationCompletedEventArgs e) => loaded.TrySetResult(e.IsSuccess);
            view.CoreWebView2.NavigationCompleted += OnCompleted;
            try
            {
                view.CoreWebView2.NavigateToString(html);
                if (!await loaded.Task.WaitAsync(TimeSpan.FromSeconds(30)))
                {
                    throw new InvalidOperationException("Etiket sayfası hazırlanamadı.");
                }
            }
            finally
            {
                view.CoreWebView2.NavigationCompleted -= OnCompleted;
            }

            var settings = environment.CreatePrintSettings();
            settings.PageWidth = widthMm / 25.4;
            settings.PageHeight = heightMm / 25.4;
            settings.MarginTop = settings.MarginBottom = settings.MarginLeft = settings.MarginRight = 0;
            settings.ScaleFactor = 1;
            settings.ShouldPrintBackgrounds = true;
            settings.ShouldPrintHeaderAndFooter = false;
            settings.Orientation = widthMm > heightMm ? CoreWebView2PrintOrientation.Landscape : CoreWebView2PrintOrientation.Portrait;
            if (!string.IsNullOrWhiteSpace(printerName))
            {
                settings.PrinterName = printerName;
            }

            return await view.CoreWebView2.PrintAsync(settings);
        }
        finally
        {
            _gate.Release();
        }
    }

    private async Task<WebView2> EnsurePrinterViewAsync()
    {
        if (_printer?.CoreWebView2 is not null)
        {
            return _printer;
        }

        // Görünmez ama gerçek boyutlu: yazdırma için sayfanın düzenlenmesi gerekir.
        _printer = new WebView2 { Size = new Size(400, 400), Location = new Point(-2000, -2000), Visible = true, TabStop = false };
        host.Controls.Add(_printer);
        _printer.SendToBack();
        await _printer.EnsureCoreWebView2Async(environment);
        _printer.CoreWebView2.Settings.AreDevToolsEnabled = false;
        _printer.CoreWebView2.Settings.IsScriptEnabled = false; // etiket HTML'i hazır SVG içerir; betik çalıştırılmaz
        return _printer;
    }
}

/// <summary>Windows yazdırma kuyruğuna ham ("RAW") veri gönderir (TSPL, ZPL, ESC/POS gibi yazıcı komut dilleri için).</summary>
internal static class RawPrinter
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private sealed class DocInfo
    {
        public string? DocName;
        public string? OutputFile;
        public string? DataType;
    }

    [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool OpenPrinter(string printerName, out IntPtr handle, IntPtr defaults);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool ClosePrinter(IntPtr handle);

    [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern int StartDocPrinter(IntPtr handle, int level, [In] DocInfo info);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndDocPrinter(IntPtr handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool StartPagePrinter(IntPtr handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndPagePrinter(IntPtr handle);

    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool WritePrinter(IntPtr handle, IntPtr bytes, int count, out int written);

    public static void Send(string printerName, byte[] data, string documentName)
    {
        if (!OpenPrinter(printerName, out var handle, IntPtr.Zero))
        {
            throw new InvalidOperationException($"Yazıcı açılamadı: {printerName} (Windows hata {Marshal.GetLastWin32Error()}).");
        }

        var buffer = Marshal.AllocHGlobal(data.Length);
        try
        {
            Marshal.Copy(data, 0, buffer, data.Length);
            if (StartDocPrinter(handle, 1, new DocInfo { DocName = documentName, DataType = "RAW" }) == 0)
            {
                throw new InvalidOperationException($"Yazdırma işi başlatılamadı (Windows hata {Marshal.GetLastWin32Error()}).");
            }

            try
            {
                StartPagePrinter(handle);
                if (!WritePrinter(handle, buffer, data.Length, out var written) || written != data.Length)
                {
                    throw new InvalidOperationException($"Komutların tamamı yazıcıya gönderilemedi ({written}/{data.Length} bayt).");
                }

                EndPagePrinter(handle);
            }
            finally
            {
                EndDocPrinter(handle);
            }
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
            ClosePrinter(handle);
        }
    }
}
