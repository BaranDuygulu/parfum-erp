using ParfumErp.Api;

// Sunucu kurulumu ErpHost içinde: aynı kodu Windows masaüstü uygulaması da kullanır.
var app = ErpHost.Build(new ErpHostOptions { Args = args });

// Veritabanı: migration + kurulum verisi + (boşsa) demo işletme geçmişi.
if (!app.Configuration.GetValue("Database:SkipInitialization", false))
{
    await ErpHost.InitializeDatabaseAsync(app, app.Lifetime.ApplicationStopping);
}

app.Run();

public partial class Program;
