using Microsoft.Extensions.Logging;

namespace ParfumErp.Desktop.Core;

/// <summary>Basit dosya günlüğü: %LOCALAPPDATA%\ParfumERP\logs\parfumerp-YYYYMMDD.log (destek için).</summary>
internal static class Log
{
    private static readonly Lock Gate = new();

    /// <summary>Sessiz kurulumda ilerleme konsola da yazılır.</summary>
    public static bool Echo { get; set; }

    public static string CurrentFile => Path.Combine(AppPaths.LogsDir, $"parfumerp-{DateTime.Now:yyyyMMdd}.log");

    public static void Info(string message) => Write("INF", message);

    public static void Warn(string message) => Write("WRN", message);

    public static void Error(string message, Exception? ex = null) => Write("ERR", ex is null ? message : $"{message}: {ex}");

    private static void Write(string level, string message)
    {
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} [{level}] {message}";
        lock (Gate)
        {
            try
            {
                Directory.CreateDirectory(AppPaths.LogsDir);
                File.AppendAllText(CurrentFile, line + Environment.NewLine);
            }
            catch
            {
                // Günlük yazılamaması uygulamayı durdurmamalı.
            }
        }

        if (Echo)
        {
            Console.WriteLine(line);
        }
    }
}

/// <summary>Sunucu günlüklerini (uyarı ve üzeri + ParfumErp bilgi kayıtları) aynı dosyaya yazar.</summary>
internal sealed class FileLoggerProvider : ILoggerProvider
{
    public ILogger CreateLogger(string categoryName) => new FileLogger(categoryName);

    public void Dispose()
    {
    }

    private sealed class FileLogger(string category) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel != LogLevel.None;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            var text = $"{category}: {formatter(state, exception)}";
            switch (logLevel)
            {
                case >= LogLevel.Error:
                    Core.Log.Error(text, exception);
                    break;
                case LogLevel.Warning:
                    Core.Log.Warn(text);
                    break;
                default:
                    Core.Log.Info(text);
                    break;
            }
        }
    }
}

/// <summary>Veritabanı hazırlama / demo veri üretimi ilerlemesini ekrana taşır.</summary>
internal sealed class ProgressLoggerProvider(Action<string> onMessage) : ILoggerProvider
{
    public ILogger CreateLogger(string categoryName) =>
        categoryName.StartsWith("ParfumErp.Api.Seeding", StringComparison.Ordinal) ? new ProgressLogger(onMessage) : NullLogger;

    public void Dispose()
    {
    }

    private static readonly ILogger NullLogger = Microsoft.Extensions.Logging.Abstractions.NullLogger.Instance;

    private sealed class ProgressLogger(Action<string> onMessage) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Information;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (logLevel >= LogLevel.Information)
            {
                onMessage(formatter(state, exception));
            }
        }
    }
}
