using System.Drawing.Drawing2D;
using System.Drawing.Text;

namespace ParfumErp.Desktop.UI;

/// <summary>Altaylı Parfüme renk dili (web arayüzüyle aynı): logonun lacivert-siyah zemini + metalik altın.</summary>
internal static class Theme
{
    public static readonly Color Charcoal = Color.FromArgb(0x03, 0x09, 0x12);
    public static readonly Color Ink = Color.FromArgb(0x10, 0x14, 0x1C);
    public static readonly Color Muted = Color.FromArgb(0x5F, 0x64, 0x6E);
    public static readonly Color Surface = Color.FromArgb(0xF7, 0xF5, 0xF0);
    public static readonly Color Border = Color.FromArgb(0xE4, 0xDF, 0xD4);
    public static readonly Color Gold = Color.FromArgb(0xE9, 0xA2, 0x3B);
    public static readonly Color GoldLight = Color.FromArgb(0xF8, 0xC1, 0x5A);
    public static readonly Color GoldDark = Color.FromArgb(0xC8, 0x6B, 0x0E);

    private static readonly Lazy<Image?> Emblem = new(() =>
    {
        try
        {
            using var stream = typeof(Theme).Assembly.GetManifestResourceStream("ParfumErp.Desktop.Emblem.png");
            return stream is null ? null : Image.FromStream(new MemoryStream(ReadAll(stream)));
        }
        catch
        {
            return null;
        }
    });

    private static byte[] ReadAll(Stream stream)
    {
        using var memory = new MemoryStream();
        stream.CopyTo(memory);
        return memory.ToArray();
    }
    public static readonly Color Success = Color.FromArgb(0x15, 0x80, 0x3D);
    public static readonly Color Danger = Color.FromArgb(0xB9, 0x1C, 0x1C);

    public static Font Body { get; } = new("Segoe UI", 9.75f);
    public static Font Small { get; } = new("Segoe UI", 8.75f);
    public static Font Strong { get; } = new("Segoe UI Semibold", 9.75f);
    public static Font Title { get; } = new("Segoe UI Semibold", 17f);
    public static Font Symbol { get; } = new("Segoe UI Symbol", 11f);

    /// <summary>Marka işareti: Altaylı Parfüme amblemi (gömülü PNG); bulunamazsa altın kare üzerinde "A".</summary>
    public static void DrawBrandMark(Graphics g, Rectangle bounds)
    {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        if (Emblem.Value is { } emblem)
        {
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.DrawImage(emblem, bounds);
            return;
        }

        var radius = bounds.Width * 14 / 64;
        using var path = RoundedRect(bounds, radius);
        using var brush = new LinearGradientBrush(bounds, GoldLight, GoldDark, LinearGradientMode.ForwardDiagonal);
        g.FillPath(brush, path);
        using var font = new Font("Georgia", bounds.Height * 0.56f, FontStyle.Bold, GraphicsUnit.Pixel);
        using var ink = new SolidBrush(Charcoal);
        var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
        var textBounds = new RectangleF(bounds.X, bounds.Y + bounds.Height * 0.04f, bounds.Width, bounds.Height);
        g.DrawString("A", font, ink, textBounds, format);
    }

    public static GraphicsPath RoundedRect(Rectangle r, int radius)
    {
        var d = radius * 2;
        var path = new GraphicsPath();
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    public static Button PrimaryButton(string text) => new()
    {
        Text = text,
        AutoSize = false,
        Height = 40,
        Width = 190,
        FlatStyle = FlatStyle.Flat,
        BackColor = Gold,
        ForeColor = Charcoal,
        Font = Strong,
        Cursor = Cursors.Hand,
        FlatAppearance = { BorderSize = 0, MouseOverBackColor = GoldLight, MouseDownBackColor = GoldDark },
    };

    public static Button SecondaryButton(string text) => new()
    {
        Text = text,
        AutoSize = false,
        Height = 40,
        Width = 120,
        FlatStyle = FlatStyle.Flat,
        BackColor = Color.White,
        ForeColor = Ink,
        Font = Body,
        Cursor = Cursors.Hand,
        FlatAppearance = { BorderColor = Border, MouseOverBackColor = Surface },
    };

    public static Icon AppIcon()
    {
        try
        {
            return Icon.ExtractAssociatedIcon(Core.AppPaths.CurrentExe) ?? SystemIcons.Application;
        }
        catch
        {
            return SystemIcons.Application;
        }
    }
}

/// <summary>Marka işaretini çizen küçük kontrol.</summary>
internal sealed class BrandMark : Control
{
    public BrandMark()
    {
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint |
                 ControlStyles.SupportsTransparentBackColor, true);
        BackColor = Color.Transparent;
    }

    protected override void OnPaint(PaintEventArgs e) => Theme.DrawBrandMark(e.Graphics, new Rectangle(0, 0, Width - 1, Height - 1));
}
