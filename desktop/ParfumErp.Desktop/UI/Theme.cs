using System.Drawing.Drawing2D;
using System.Drawing.Text;

namespace ParfumErp.Desktop.UI;

/// <summary>Uygulamanın web arayüzüyle aynı renk dili: kömür, beyaz, yumuşak gri; altın yalnız vurgu.</summary>
internal static class Theme
{
    public static readonly Color Charcoal = Color.FromArgb(0x1B, 0x1A, 0x18);
    public static readonly Color Ink = Color.FromArgb(0x1C, 0x19, 0x17);
    public static readonly Color Muted = Color.FromArgb(0x78, 0x71, 0x6C);
    public static readonly Color Surface = Color.FromArgb(0xFA, 0xFA, 0xF9);
    public static readonly Color Border = Color.FromArgb(0xE7, 0xE5, 0xE4);
    public static readonly Color Gold = Color.FromArgb(0xC9, 0xA1, 0x5A);
    public static readonly Color GoldLight = Color.FromArgb(0xD8, 0xB6, 0x73);
    public static readonly Color GoldDark = Color.FromArgb(0xA0, 0x76, 0x2F);
    public static readonly Color Success = Color.FromArgb(0x15, 0x80, 0x3D);
    public static readonly Color Danger = Color.FromArgb(0xB9, 0x1C, 0x1C);

    public static Font Body { get; } = new("Segoe UI", 9.75f);
    public static Font Small { get; } = new("Segoe UI", 8.75f);
    public static Font Strong { get; } = new("Segoe UI Semibold", 9.75f);
    public static Font Title { get; } = new("Segoe UI Semibold", 17f);
    public static Font Symbol { get; } = new("Segoe UI Symbol", 11f);

    /// <summary>Marka işareti: altın geçişli yuvarlak kare üzerinde "E" (web uygulamasının simgesiyle aynı).</summary>
    public static void DrawBrandMark(Graphics g, Rectangle bounds)
    {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        var radius = bounds.Width * 14 / 64;
        using var path = RoundedRect(bounds, radius);
        using var brush = new LinearGradientBrush(bounds, GoldLight, GoldDark, LinearGradientMode.ForwardDiagonal);
        g.FillPath(brush, path);
        using var font = new Font("Georgia", bounds.Height * 0.56f, FontStyle.Bold, GraphicsUnit.Pixel);
        using var ink = new SolidBrush(Charcoal);
        var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
        var textBounds = new RectangleF(bounds.X, bounds.Y + bounds.Height * 0.04f, bounds.Width, bounds.Height);
        g.DrawString("E", font, ink, textBounds, format);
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
