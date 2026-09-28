using ParfumErp.Domain.Enums;

namespace ParfumErp.Api.Seeding;

/// <summary>Demo işletmenin sabit ana verisi (Türkçe, gerçekçi). Simülasyon bu tanımlardan başlar.</summary>
internal static class DemoCatalog
{
    public const string Edp = "Eau de Parfum";
    public const string Edt = "Eau de Toilette";
    public const string Extrait = "Extrait de Parfum";

    public sealed record ProductDef(
        string Name, string Code, string Brand, string Category, Gender Gender, FragranceFamily Family, decimal Retail100,
        int Popularity, bool HasThirty, string Top, string Heart, string Base, decimal EssencePricePerKg, string Description);

    public static readonly ProductDef[] Products =
    [
        new("Ocean Blue", "OB", "Essence Atelier", Edp, Gender.Male, FragranceFamily.Aquatic, 749, 10, true,
            "Deniz tuzu, bergamot", "Lavanta, adaçayı", "Amber, beyaz misk", 3900, "Serin deniz esintisi; günlük kullanım için ferah ve temiz."),
        new("Black Oud", "BO", "Privé Extrait", Extrait, Gender.Unisex, FragranceFamily.Woody, 1290, 8, true,
            "Safran, pembe biber", "Oud, gül", "Patchouli, deri", 6400, "Yoğun oud ve safran; akşam için güçlü kalıcılık."),
        new("White Musk", "WM", "Essence Atelier", Edp, Gender.Female, FragranceFamily.Musk, 849, 7, true,
            "Armut, bergamot", "Beyaz çiçekler", "Beyaz misk, kaşmir odunu", 3600, "Temiz ve yumuşak misk; ten kokusu hissi."),
        new("Vanilla Dream", "VD", "Nour Collection", Edp, Gender.Female, FragranceFamily.Gourmand, 899, 9, true,
            "Mandalina", "Yasemin, tonka", "Madagaskar vanilyası, benzoin", 4100, "Sıcak ve tatlı vanilya; kış favorisi."),
        new("Amber Nights", "AN", "Nour Collection", Edp, Gender.Unisex, FragranceFamily.Oriental, 999, 6, true,
            "Tarçın, kakule", "Amber, iris", "Labdanum, vanilya", 4500, "Baharatlı amber; gece için sofistike."),
        new("Sandal Wood", "SW", "Essence Atelier", Edp, Gender.Male, FragranceFamily.Woody, 899, 5, true,
            "Kakule, elemi", "Sandal ağacı, sedir", "Vetiver, misk", 4300, "Kremsi sandal ağacı; sakin ve zarif."),
        new("Rose Garden", "RG", "Nour Collection", Edp, Gender.Female, FragranceFamily.Floral, 849, 6, true,
            "Liçi, pembe biber", "Damask gülü, şakayık", "Misk, patchouli", 4000, "Taze kesilmiş gül bahçesi."),
        new("Jasmine Silk", "JS", "Nour Collection", Edp, Gender.Female, FragranceFamily.Floral, 879, 5, true,
            "Neroli", "Yasemin sambac, portakal çiçeği", "Sandal, misk", 4200, "İpeksi yasemin; bahar ve yaz için."),
        new("Citrus Fresh", "CF", "Essence Atelier", Edt, Gender.Unisex, FragranceFamily.Citrus, 649, 4, false,
            "Limon, greyfurt", "Neroli, fesleğen", "Vetiver", 2900, "Enerjik narenciye; spor ve ofis için."),
        new("Leather Noir", "LN", "Privé Extrait", Edp, Gender.Male, FragranceFamily.Leather, 1090, 4, false,
            "Kakule, siyah biber", "Deri, iris", "Tütün, oud", 5200, "Karakterli deri ve tütün."),
        new("Bergamot Breeze", "BB", "Essence Atelier", Edt, Gender.Male, FragranceFamily.Citrus, 649, 3, false,
            "Bergamot, nane", "Lavanta", "Sedir, misk", 2800, "Hafif bergamot; sıcak havalar için."),
        new("Lavender Field", "LF", "Essence Atelier", Edt, Gender.Unisex, FragranceFamily.Aromatic, 699, 3, false,
            "Lavanta, biberiye", "Adaçayı, jeranyum", "Tonka, misk", 3000, "Provence lavanta tarlası."),
        new("Cherry Blossom", "CB", "Nour Collection", Edp, Gender.Female, FragranceFamily.Fruity, 799, 5, false,
            "Kiraz, bergamot", "Sakura, şakayık", "Beyaz misk", 3500, "Pembe ve neşeli; genç ve canlı."),
        new("Tobacco Vanille", "TV", "Privé Extrait", Extrait, Gender.Unisex, FragranceFamily.Oriental, 1190, 6, false,
            "Tütün yaprağı, baharatlar", "Tonka, kakao", "Vanilya, kuru meyve", 5900, "Sıcak tütün ve vanilya."),
        new("Iris Poudre", "IP", "Nour Collection", Edp, Gender.Female, FragranceFamily.Floral, 949, 3, false,
            "Aldehitler, bergamot", "İris, menekşe", "Misk, sandal", 5600, "Pudralı iris; zarif ve klasik."),
        new("Vetiver Green", "VG", "Essence Atelier", Edp, Gender.Male, FragranceFamily.Woody, 899, 3, false,
            "Greyfurt, zencefil", "Vetiver, sedir", "Amber", 3800, "Yeşil ve topraksı vetiver."),
        new("Coconut Bay", "CY", "Nour Collection", Edp, Gender.Female, FragranceFamily.Gourmand, 749, 4, false,
            "Hindistan cevizi, limon", "Tiare çiçeği", "Vanilya, misk", 3300, "Tropikal koy; yaz tatili hissi."),
        new("Patchouli Soul", "PS", "Privé Extrait", Edp, Gender.Unisex, FragranceFamily.Chypre, 949, 3, false,
            "Bergamot", "Patchouli, gül", "Meşe yosunu, labdanum", 4700, "Şipre karakterli patchouli."),
        new("Aqua Marine", "AM", "Essence Atelier", Edt, Gender.Male, FragranceFamily.Aquatic, 649, 3, false,
            "Deniz notaları, limon", "Biberiye", "Amber odunu", 2900, "Ferah aquatik; günlük."),
        new("Saffron Rouge", "SR", "Privé Extrait", Extrait, Gender.Unisex, FragranceFamily.Oriental, 1350, 4, false,
            "Safran, yasemin", "Amber odunu", "Köknar reçinesi, sedir", 6800, "Işıltılı safran ve amber."),
    ];

    public sealed record SupplierDef(string Key, string Name, string Contact, string Phone, string City, string TaxNo, string TaxOffice, int Term);

    public static readonly SupplierDef[] Suppliers =
    [
        new("essence", "Anadolu Esans Kimya A.Ş.", "Hakan Öztürk", "0216 444 12 34", "İstanbul", "1234560101", "Kozyatağı", 30),
        new("essence2", "Grasse Aroma İthalat Ltd. Şti.", "Nazlı Erdem", "0232 455 66 77", "İzmir", "1234560202", "Karşıyaka", 45),
        new("alcohol", "Marmara Alkol Sanayi A.Ş.", "Serkan Yalçın", "0262 311 22 33", "Kocaeli", "1234560303", "Gebze", 30),
        new("chemical", "Ege Kimya Hammadde Ltd. Şti.", "Pınar Güneş", "0232 377 88 99", "İzmir", "1234560404", "Bornova", 30),
        new("glass", "Trakya Cam Ambalaj San. A.Ş.", "Levent Aksoy", "0288 212 34 56", "Kırklareli", "1234560505", "Kırklareli", 60),
        new("pump", "Pompa Teknik Plastik Ltd. Şti.", "Orhan Bulut", "0212 555 43 21", "İstanbul", "1234560606", "İkitelli", 30),
        new("box", "Karton Kutu Matbaacılık A.Ş.", "Derya Kurt", "0212 666 12 12", "İstanbul", "1234560707", "Bağcılar", 30),
        new("label", "Etiket Baskı Merkezi Ltd. Şti.", "Tolga Şen", "0312 385 40 40", "Ankara", "1234560808", "Ostim", 30),
        new("alcohol2", "Akdeniz Kimya San. Tic. A.Ş.", "Ebru Tekin", "0324 238 11 22", "Mersin", "1234560909", "Mersin", 30),
        new("box2", "Bursa Ambalaj Sanayi Ltd. Şti.", "Murat Çınar", "0224 243 55 66", "Bursa", "1234561010", "Nilüfer", 45),
    ];

    public sealed record MaterialDef(string Key, string Name, MaterialType Type, UnitOfMeasure Unit, decimal Price, decimal MinStock, decimal ReorderQty,
        string Supplier, int? ShelfLifeDays, decimal? Density = null);

    public static readonly MaterialDef[] BaseMaterials =
    [
        new("alcohol", "Parfüm Alkolü 96° (Denatüre)", MaterialType.Alcohol, UnitOfMeasure.Liter, 110m, 150, 400, "alcohol", 1095),
        new("fixative", "Fiksatif (Sabitleyici)", MaterialType.Fixative, UnitOfMeasure.Liter, 860m, 8, 25, "chemical", 730),
        new("dpg", "DPG (Dipropilen Glikol)", MaterialType.Solvent, UnitOfMeasure.Liter, 185m, 10, 30, "chemical", 1095),
        new("water", "Deiyonize Su", MaterialType.Solvent, UnitOfMeasure.Liter, 14m, 10, 40, "alcohol2", 365),
        new("bottle30", "Şişe 30 ml (Cam, Silindir)", MaterialType.Bottle, UnitOfMeasure.Piece, 17.5m, 250, 1200, "glass", null),
        new("bottle50", "Şişe 50 ml (Cam, Silindir)", MaterialType.Bottle, UnitOfMeasure.Piece, 23m, 300, 1500, "glass", null),
        new("bottle100", "Şişe 100 ml (Cam, Silindir)", MaterialType.Bottle, UnitOfMeasure.Piece, 36m, 400, 2000, "glass", null),
        new("pump", "Sprey Pompa 15 mm (Altın)", MaterialType.Pump, UnitOfMeasure.Piece, 8.5m, 800, 4000, "pump", null),
        new("cap30", "Kapak 30 ml (Zamak, Altın)", MaterialType.Cap, UnitOfMeasure.Piece, 9m, 250, 1200, "pump", null),
        new("cap50", "Kapak 50 ml (Zamak, Altın)", MaterialType.Cap, UnitOfMeasure.Piece, 11m, 300, 1500, "pump", null),
        new("cap100", "Kapak 100 ml (Zamak, Altın)", MaterialType.Cap, UnitOfMeasure.Piece, 14m, 400, 2000, "pump", null),
        new("box30", "Kutu 30 ml (Sert Karton, Varak)", MaterialType.Box, UnitOfMeasure.Piece, 15m, 250, 1200, "box", null),
        new("box50", "Kutu 50 ml (Sert Karton, Varak)", MaterialType.Box, UnitOfMeasure.Piece, 20m, 300, 1500, "box", null),
        new("box100", "Kutu 100 ml (Sert Karton, Varak)", MaterialType.Box, UnitOfMeasure.Piece, 27m, 400, 2000, "box", null),
        new("label", "Etiket Seti (Ön + Arka)", MaterialType.Label, UnitOfMeasure.Piece, 5.5m, 1000, 5000, "label", null),
    ];

    public sealed record CustomerDef(string? First, string? Last, string? Company, string Phone, string? Email, string City, string? District,
        string? TaxNo, string? TaxOffice, int Term, decimal CreditLimit, int Weight, int PayDelay, bool PaysPartially, bool Bayi);

    public static readonly CustomerDef[] Wholesale =
    [
        new(null, null, "ABC Kozmetik Ltd. Şti.", "0212 290 11 22", "satinalma@abckozmetik.example", "İstanbul", "Şişli", "4561237890", "Mecidiyeköy", 30, 600_000, 30, 0, false, false),
        new(null, null, "Nova Parfüm Mağazaları A.Ş.", "0224 452 33 44", "tedarik@novaparfum.example", "Bursa", "Nilüfer", "4561237891", "Nilüfer", 30, 500_000, 20, -4, false, true),
        new(null, null, "Ege Kozmetik Toptan Ltd. Şti.", "0232 461 55 66", "muhasebe@egekozmetik.example", "İzmir", "Konak", "4561237892", "Konak", 45, 400_000, 15, 9, false, false),
        new(null, null, "Güzellik Dünyası Parfümeri", "0312 419 77 88", "info@guzellikdunyasi.example", "Ankara", "Çankaya", "4561237893", "Çankaya", 30, 250_000, 15, 4, true, false),
        new(null, null, "Işıltı Kişisel Bakım A.Ş.", "0242 322 99 00", "siparis@isilti.example", "Antalya", "Muratpaşa", "4561237894", "Antalya Kurumlar", 30, 300_000, 12, 1, false, true),
        new(null, null, "Karadeniz Kozmetik Ltd. Şti.", "0462 321 12 13", "karadeniz@kozmetik.example", "Trabzon", "Ortahisar", "4561237895", "Trabzon", 30, 150_000, 8, 45, true, false),
    ];

    public static readonly CustomerDef[] Retail =
    [
        new("Ayşe", "Yılmaz", null, "0532 111 22 33", "ayse.yilmaz@example.com", "İstanbul", "Beşiktaş", null, null, 30, 20_000, 6, 12, false, false),
        new("Mehmet", "Kaya", null, "0533 222 33 44", "mehmet.kaya@example.com", "İstanbul", "Şişli", null, null, 0, 0, 5, 0, false, false),
        new("Zeynep", "Demir", null, "0535 333 44 55", "zeynep.demir@example.com", "İstanbul", "Kadıköy", null, null, 0, 0, 5, 0, false, false),
        new("Can", "Öztürk", null, "0536 444 55 66", "can.ozturk@example.com", "İstanbul", "Sarıyer", null, null, 0, 0, 4, 0, false, false),
        new("Elif", "Şahin", null, "0537 555 66 77", "elif.sahin@example.com", "İstanbul", "Beyoğlu", null, null, 15, 10_000, 4, 20, false, false),
        new("Burak", "Arslan", null, "0538 666 77 88", "burak.arslan@example.com", "İstanbul", "Üsküdar", null, null, 0, 0, 3, 0, false, false),
        new("Selin", "Koç", null, "0539 777 88 99", "selin.koc@example.com", "İstanbul", "Ataşehir", null, null, 0, 0, 3, 0, false, false),
        new("Emre", "Çelik", null, "0541 888 99 00", "emre.celik@example.com", "İstanbul", "Bakırköy", null, null, 0, 0, 3, 0, false, false),
        new("Deniz", "Aydın", null, "0542 999 00 11", "deniz.aydin@example.com", "İstanbul", "Maltepe", null, null, 0, 0, 2, 0, false, false),
        new("Gizem", "Yıldız", null, "0543 123 45 67", "gizem.yildiz@example.com", "İstanbul", "Nişantaşı", null, null, 0, 0, 2, 0, false, false),
        new("Kerem", "Aksoy", null, "0544 234 56 78", "kerem.aksoy@example.com", "Ankara", "Çankaya", null, null, 0, 0, 1, 0, false, false),
        new("Merve", "Polat", null, "0545 345 67 89", "merve.polat@example.com", "İzmir", "Karşıyaka", null, null, 0, 0, 1, 0, false, false),
    ];

    public static readonly string[] Carriers = ["Aras Kargo", "Yurtiçi Kargo", "MNG Kargo", "Sürat Kargo"];

    public static readonly string[] ReturnReasons =
    [
        "Koku beklentisini karşılamadı", "Hediye değişimi", "Yanlış boyut alındı", "Alerjik reaksiyon şüphesi",
    ];
}
