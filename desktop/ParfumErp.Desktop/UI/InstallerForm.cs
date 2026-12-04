using ParfumErp.Desktop.Core;

namespace ParfumErp.Desktop.UI;

/// <summary>Tek tuşla kurulum penceresi: "Kur ve Başlat" her şeyi sırayla yapar ve uygulamayı açar.</summary>
/// <summary>Komut satırından gelen kurulum tercihleri (BT yöneticileri / otomasyon için).</summary>
internal sealed record InstallerDefaults(string? InstallDir = null, string? ConnectionOverride = null, bool Shortcuts = true, bool Register = true);

internal sealed class InstallerForm : Form
{
    private static readonly string[] Spinner = ["◐", "◓", "◑", "◒"];

    private readonly AppConfig? _existing;
    private readonly InstallerDefaults _defaults;
    private readonly TextBox _dir = new() { ReadOnly = true, TabStop = false, BorderStyle = BorderStyle.FixedSingle, Font = Theme.Body, BackColor = Color.White };
    private readonly Button _browse = Theme.SecondaryButton("Değiştir…");
    private readonly CheckBox _demo = new() { AutoSize = true, Checked = false, Font = Theme.Body, Text = "Demo verileri ekle — yalnızca tanıtım/test için; müşteri kurulumu için kapalı bırakın" };
    private readonly CheckBox _desktop = new() { AutoSize = true, Checked = true, Font = Theme.Body, Text = "Masaüstüne kısayol ekle" };
    private readonly CheckBox _phone = new()
    {
        AutoSize = true, Checked = true, Font = Theme.Body, MaximumSize = new Size(600, 0),
        Text = "Telefondan erişim (aracı portalı): Tailscale'i kur ve ayarla — Tailscale hesabına giriş tarayıcıda istenir",
    };
    private readonly CheckBox _noSleep = new() { AutoSize = true, Checked = true, Font = Theme.Body, Text = "Prize takılıyken bilgisayar uykuya geçmesin (telefon erişimi için önerilir)" };
    private readonly RadioButton _modeUpdate = new() { AutoSize = true, Checked = true, Font = Theme.Body, Text = "Güncelle — mevcut veritabanı, kullanıcılar ve ayarlar korunur" };
    private readonly RadioButton _modeFresh = new() { AutoSize = true, Font = Theme.Body, Text = "Temiz kurulum — yeni ve boş veritabanı (eski veriler aktarılmaz)" };
    private readonly Label _dbInfo = new() { AutoSize = true, Font = Theme.Small, ForeColor = Theme.Ink, MaximumSize = new Size(600, 0), Margin = new Padding(0, 4, 0, 12) };
    private readonly ProgressBar _progress = new() { Height = 8, Style = ProgressBarStyle.Continuous, Dock = DockStyle.Fill };
    private readonly Label _status = new() { AutoSize = true, Font = Theme.Body, ForeColor = Theme.Muted, MaximumSize = new Size(600, 0) };
    private readonly LinkLabel _logLink = new() { AutoSize = true, Font = Theme.Small, Text = "Kurulum günlüğünü aç", Visible = false, LinkColor = Theme.GoldDark };
    private readonly Button _install;
    private readonly Button _close = Theme.SecondaryButton("Kapat");
    private readonly List<(Label Icon, Label Title, Label Detail)> _steps = [];
    private readonly System.Windows.Forms.Timer _spin = new() { Interval = 150 };
    private int _spinFrame;
    private int _runningStep = -1;
    private CancellationTokenSource? _cts;
    private TableLayoutPanel? _body;
    private bool _busy;

    public InstallerForm(AppConfig? existing, InstallerDefaults? defaults = null)
    {
        _existing = existing;
        _defaults = defaults ?? new InstallerDefaults();
        var updating = existing is not null && !string.IsNullOrEmpty(existing.InstallDir);
        _install = Theme.PrimaryButton(updating ? "Güncelle ve Başlat" : "Kur ve Başlat");

        Text = updating ? $"{AppPaths.DisplayName} — Güncelleme" : $"{AppPaths.DisplayName} — Kurulum";
        Icon = Theme.AppIcon();
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(680, 780);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Theme.Surface;
        Font = Theme.Body;

        Controls.Add(BuildBody(updating));
        Controls.Add(BuildFooter());
        Controls.Add(BuildHeader(updating));

        _dir.Text = updating ? existing!.InstallDir : _defaults.InstallDir ?? AppPaths.DefaultInstallDir;
        _desktop.Checked = _defaults.Shortcuts;
        _browse.Enabled = !updating;
        _browse.Click += (_, _) => BrowseFolder();
        _install.Click += async (_, _) => await InstallAsync();
        _modeUpdate.CheckedChanged += (_, _) => UpdateModeTexts();
        _modeFresh.CheckedChanged += (_, _) => UpdateModeTexts();
        UpdateModeTexts();
        _close.Click += (_, _) => Close();
        _logLink.LinkClicked += (_, _) => WindowsIntegration.OpenInShell(Log.CurrentFile);
        _spin.Tick += (_, _) => AnimateSpinner();
        AcceptButton = _install;
        ActiveControl = _install;
    }

    private Control BuildHeader(bool updating)
    {
        var header = new Panel { Dock = DockStyle.Top, Height = 100, BackColor = Theme.Charcoal };
        header.Controls.Add(new BrandMark { Location = new Point(30, 24), Size = new Size(52, 52) });
        header.Controls.Add(new Label
        {
            Text = AppPaths.DisplayName, ForeColor = Color.White, Font = Theme.Title, AutoSize = true, Location = new Point(98, 22),
            BackColor = Color.Transparent,
        });
        header.Controls.Add(new Label
        {
            Text = (updating ? "Güncelleme" : "Kurulum") + $" · sürüm {AppPaths.Version}", ForeColor = Theme.GoldLight, Font = Theme.Body,
            AutoSize = true, Location = new Point(101, 58), BackColor = Color.Transparent,
        });
        return header;
    }

    private Control BuildFooter()
    {
        var footer = new Panel { Dock = DockStyle.Bottom, Height = 72, BackColor = Color.White, Padding = new Padding(28, 16, 28, 16) };
        footer.Paint += (_, e) =>
        {
            using var pen = new Pen(Theme.Border);
            e.Graphics.DrawLine(pen, 0, 0, footer.Width, 0);
        };
        var buttons = new FlowLayoutPanel
        {
            Dock = DockStyle.Right, FlowDirection = FlowDirection.RightToLeft, AutoSize = true, WrapContents = false,
            BackColor = Color.Transparent,
        };
        buttons.Controls.Add(_install);
        buttons.Controls.Add(_close);
        footer.Controls.Add(buttons);
        _logLink.Location = new Point(28, 28);
        footer.Controls.Add(_logLink);
        return footer;
    }

    private Control BuildBody(bool updating)
    {
        var body = _body = new TableLayoutPanel
        {
            Dock = DockStyle.Fill, ColumnCount = 1, Padding = new Padding(28, 18, 28, 8), AutoScroll = true, BackColor = Theme.Surface,
        };
        body.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));

        var intro = new Label
        {
            AutoSize = true, MaximumSize = new Size(620, 0), Font = Theme.Body, ForeColor = Theme.Ink, Margin = new Padding(0, 0, 0, 14),
            Text = updating
                ? $"{AppPaths.DisplayName} bu bilgisayarda kurulu (sürüm {_existing?.InstalledVersion}). Yeni sürüm kurulacak; verileriniz, ayarlarınız ve kullanıcılarınız korunur."
                : $"{AppPaths.DisplayName} bu bilgisayara kurulacak. Gerekli her şey (veritabanı motoru dahil) otomatik indirilip kurulur. " +
                  "Windows bir kez yönetici onayı isteyebilir; \"Evet\"i seçmeniz yeterli.",
        };
        body.Controls.Add(intro);

        body.Controls.Add(new Label { Text = "Kurulum konumu", AutoSize = true, Font = Theme.Strong, Margin = new Padding(0, 0, 0, 4) });
        var location = new TableLayoutPanel { ColumnCount = 2, Dock = DockStyle.Top, AutoSize = true, Margin = new Padding(0, 0, 0, 10) };
        location.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        location.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        _dir.Dock = DockStyle.Fill;
        _dir.Margin = new Padding(0, 8, 8, 0);
        _browse.Height = 34;
        location.Controls.Add(_dir, 0, 0);
        location.Controls.Add(_browse, 1, 0);
        body.Controls.Add(location);

        if (updating)
        {
            body.Controls.Add(new Label { Text = "Kurulum türü", AutoSize = true, Font = Theme.Strong, Margin = new Padding(0, 4, 0, 2) });
            _modeUpdate.Margin = new Padding(0, 2, 0, 0);
            _modeFresh.Margin = new Padding(0, 2, 0, 0);
            body.Controls.Add(_modeUpdate);
            body.Controls.Add(_modeFresh);
        }

        // Hangi veritabanının kullanılacağı her durumda açıkça yazılır.
        body.Controls.Add(_dbInfo);

        _demo.Margin = new Padding(0, 4, 0, 2);
        body.Controls.Add(_demo);

        _desktop.Margin = new Padding(0, 2, 0, 2);
        body.Controls.Add(_desktop);
        _phone.Margin = new Padding(0, 2, 0, 2);
        body.Controls.Add(_phone);
        _noSleep.Margin = new Padding(0, 2, 0, 14);
        body.Controls.Add(_noSleep);
        _phone.CheckedChanged += (_, _) => { if (!_phone.Checked) _noSleep.Checked = false; };

        var steps = new TableLayoutPanel { ColumnCount = 2, Dock = DockStyle.Top, AutoSize = true, BackColor = Color.White, Padding = new Padding(12, 8, 12, 8) };
        steps.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 30));
        steps.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        steps.Paint += (_, e) =>
        {
            using var pen = new Pen(Theme.Border);
            e.Graphics.DrawRectangle(pen, 0, 0, steps.Width - 1, steps.Height - 1);
        };
        for (var i = 0; i < Installer.Steps.Length; i++)
        {
            var icon = new Label { Text = "○", Font = Theme.Symbol, ForeColor = Theme.Muted, AutoSize = true, Margin = new Padding(0, 2, 0, 0) };
            var text = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, AutoSize = true, WrapContents = false, Margin = new Padding(0, 2, 0, 3) };
            var title = new Label { Text = Installer.Steps[i], Font = Theme.Strong, ForeColor = Theme.Muted, AutoSize = true, Margin = Padding.Empty };
            // Ayrıntı satırı yalnız doluyken görünür (liste kısa kalsın).
            var detail = new Label { Text = "", Font = Theme.Small, ForeColor = Theme.Muted, AutoSize = true, MaximumSize = new Size(560, 0), Margin = new Padding(0, 1, 0, 0), Visible = false };
            text.Controls.Add(title);
            text.Controls.Add(detail);
            steps.Controls.Add(icon, 0, i);
            steps.Controls.Add(text, 1, i);
            _steps.Add((icon, title, detail));
        }

        body.Controls.Add(steps);

        var license = new LinkLabel
        {
            AutoSize = true, MaximumSize = new Size(620, 0), Font = Theme.Small, LinkColor = Theme.GoldDark, Margin = new Padding(0, 8, 0, 0),
            Text = "\"Kur ve Başlat\" ile gerekirse kurulan Microsoft SQL Server Express LocalDB ve Microsoft Edge WebView2 lisans koşullarını kabul etmiş olursunuz.",
        };
        license.LinkArea = new LinkArea(license.Text.IndexOf("lisans koşullarını", StringComparison.Ordinal), "lisans koşullarını".Length);
        license.LinkClicked += (_, _) => WindowsIntegration.OpenInShell("https://www.microsoft.com/en-us/useterms");
        if (!updating)
        {
            body.Controls.Add(license);
        }

        var progressHost = new Panel { Dock = DockStyle.Top, Height = 8, Margin = new Padding(0, 14, 0, 6) };
        progressHost.Controls.Add(_progress);
        body.Controls.Add(progressHost);
        body.Controls.Add(_status);
        return body;
    }

    private bool Updating => _existing is not null && !string.IsNullOrEmpty(_existing.InstallDir);
    private bool Fresh => Updating && _modeFresh.Checked;

    private void UpdateModeTexts()
    {
        var newDb = $"{AppConfig.LocalDbServer} › {AppConfig.FreshDatabaseName} (bu ad kullanılıyorsa sonuna sayı eklenir), dosyası: {AppPaths.DatabaseDir}";
        if (!Updating)
        {
            _dbInfo.Text = "Kullanılacak veritabanı: YENİ ve BOŞ — " + newDb;
        }
        else if (Fresh)
        {
            _dbInfo.ForeColor = Theme.Danger;
            _dbInfo.Text =
                "Kullanılacak veritabanı: YENİ ve BOŞ — " + newDb + "\n" +
                $"Eski veritabanı '{_existing!.DatabaseName}' önce yedeklenip doğrulanır, LocalDB'den ayrılır ve eski veri klasörüyle birlikte " +
                $"{Installer.ArchiveRoot} altına taşınır. SİLİNMEZ, yeni programa AKTARILMAZ. Yönetici hesabını ilk açılışta siz oluşturursunuz.";
        }
        else
        {
            _dbInfo.ForeColor = Theme.Ink;
            _dbInfo.Text = $"Kullanılacak veritabanı: MEVCUT — {AppConfig.LocalDbServer} › {_existing!.DatabaseName} (verileriniz korunur; güncellemeden önce otomatik yedek alınır).";
        }

        _demo.Visible = !Updating || Fresh;
        if (Updating)
        {
            _install.Text = Fresh ? "Temiz kur ve Başlat" : "Güncelle ve Başlat";
            Text = $"{AppPaths.DisplayName} — " + (Fresh ? "Temiz kurulum" : "Güncelleme");
        }
    }

    private void BrowseFolder()
    {
        using var dialog = new FolderBrowserDialog { Description = "Programın kurulacağı klasörü seçin", UseDescriptionForTitle = true };
        if (dialog.ShowDialog(this) == DialogResult.OK)
        {
            var path = dialog.SelectedPath;
            _dir.Text = path.EndsWith(AppPaths.AppId, StringComparison.OrdinalIgnoreCase) ? path : Path.Combine(path, AppPaths.AppId);
        }
    }

    private async Task InstallAsync()
    {
        if (Fresh)
        {
            var answer = MessageBox.Show(this,
                "TEMİZ KURULUM\n\n" +
                $"• Eski veritabanı '{_existing!.DatabaseName}' ve eski veri klasörü yedeklenip arşivlenecek:\n  {Installer.ArchiveRoot}\n" +
                "• Hiçbir veri silinmeyecek; ama eski kayıtlar (ürün, stok, müşteri, satış, cari, finans, kullanıcılar, ayarlar) yeni programda GÖRÜNMEYECEK.\n" +
                $"• Yeni program yeni ve boş bir veritabanıyla ({AppConfig.FreshDatabaseName}) başlayacak; yönetici hesabını ilk açılışta oluşturacaksınız.\n\n" +
                "Devam edilsin mi?",
                "Temiz kurulum onayı", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
            if (answer != DialogResult.Yes)
            {
                return;
            }
        }

        _busy = true;
        _cts = new CancellationTokenSource();
        SetInputsEnabled(false);
        _logLink.Visible = false;
        _status.ForeColor = Theme.Muted;
        _status.Text = "Kurulum başladı…";
        _progress.Value = 0;
        for (var i = 0; i < _steps.Count; i++)
        {
            SetStep(i, StepState.Pending, "");
        }

        var demo = _demo.Visible && _demo.Checked;
        var firstRunPassword = demo ? null : AppConfig.NewTemporaryPassword();
        var options = new InstallOptions(_dir.Text, DemoData: demo, InitialAdminPassword: firstRunPassword, DesktopShortcut: _desktop.Checked,
            StartMenuShortcut: _defaults.Shortcuts, RegisterUninstall: _defaults.Register, ConnectionOverride: _defaults.ConnectionOverride,
            FreshInstall: Fresh, PhoneAccess: _phone.Checked, PreventSleepOnAc: _noSleep.Checked);
        var installer = new Installer(options, new Progress<StepUpdate>(OnStep));
        _spin.Start();
        try
        {
            // Kurulum (özellikle demo veri üretimi) arayüzü dondurmasın diye arka planda çalışır.
            await Task.Run(() => installer.RunAsync(_cts.Token));
            _progress.Value = 100;
            _status.ForeColor = Theme.Success;
            _status.Text = options.DemoData && (_existing is null || options.FreshInstall)
                ? "Kurulum tamamlandı. Program açılıyor… Giriş ekranındaki \"Yönetici\" düğmesiyle demo hesabına girebilirsiniz."
                : "Kurulum tamamlandı. Program açılıyor…";
            _busy = false;
            if (installer.UsesSetupWizardAdmin || options.FreshInstall || options.PhoneAccess)
            {
                MessageBox.Show(this,
                    "Kurulum tamamlandı.\n\n" +
                    $"Kullanılan veritabanı: {installer.DatabaseSummary}\n" +
                    (installer.ArchiveFolder is { } archive ? $"Eski kurulumun yedeği ve arşivi: {archive}\n" : "") +
                    (installer.PhoneUrl is { } phone
                        ? $"Telefon adresi (aracıya gönderin): {phone}/telefona-yukle\n"
                        : options.PhoneAccess ? "Telefon erişimi tamamlanamadı; ayrıntı kurulum adımlarında. Sonra: ParfumERP.exe --setup-phone-access\n" : "") +
                    (installer.UsesSetupWizardAdmin ? "\nProgram açılınca ilk kurulum sihirbazı gelecek: yönetici kullanıcı adı ve şifrenizi orada oluşturun." : ""),
                    "Kurulum özeti", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            else if (_existing is null && !options.DemoData && firstRunPassword is not null)
            {
                MessageBox.Show(this,
                    $"İlk yönetici hesabı hazır.\n\nE-posta: admin@example.com\nGeçici şifre: {firstRunPassword}\n\nİlk girişte yeni bir şifre belirlemeniz istenecek. Bu geçici şifre tekrar gösterilmeyecek.",
                    "Yönetici hesabı", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            await Task.Delay(1500);
            installer.LaunchInstalledApp();
            Close();
        }
        catch (Exception ex)
        {
            _busy = false;
            _status.ForeColor = Theme.Danger;
            _status.Text = ex is InstallException or OperationCanceledException
                ? ex.Message
                : "Kurulum tamamlanamadı: " + ex.Message;
            _logLink.Visible = true;
            _install.Text = "Tekrar dene";
            SetInputsEnabled(true);
        }
        finally
        {
            _spin.Stop();
            _cts.Dispose();
            _cts = null;
        }
    }

    private void OnStep(StepUpdate update)
    {
        SetStep(update.Step, update.State, update.Detail);
        var completed = update.State is StepState.Done or StepState.Skipped ? update.Step + 1 : update.Step;
        var fraction = update.State == StepState.Running ? update.Fraction ?? 0 : 0;
        _progress.Value = (int)Math.Clamp((completed + fraction) / Installer.Steps.Length * 100, 0, 100);
        if (update.State == StepState.Running)
        {
            _status.Text = update.Detail ?? Installer.Steps[update.Step] + "…";
        }

        // Küçük ekranda içerik kayarsa güncel durum görünür kalsın.
        _body?.ScrollControlIntoView(_status);
    }

    private void SetStep(int index, StepState state, string? detail)
    {
        var (icon, title, label) = _steps[index];
        _runningStep = state == StepState.Running ? index : _runningStep == index ? -1 : _runningStep;
        (icon.Text, icon.ForeColor, title.ForeColor) = state switch
        {
            StepState.Running => (Spinner[_spinFrame], Theme.GoldDark, Theme.Ink),
            StepState.Done => ("✓", Theme.Success, Theme.Ink),
            StepState.Skipped => ("✓", Theme.Muted, Theme.Ink),
            StepState.Failed => ("✕", Theme.Danger, Theme.Danger),
            _ => ("○", Theme.Muted, Theme.Muted),
        };
        if (detail is not null)
        {
            label.Text = detail;
            label.Visible = detail.Length > 0;
            label.ForeColor = state == StepState.Failed ? Theme.Danger : Theme.Muted;
        }
    }

    private void AnimateSpinner()
    {
        if (_runningStep < 0)
        {
            return;
        }

        _spinFrame = (_spinFrame + 1) % Spinner.Length;
        _steps[_runningStep].Icon.Text = Spinner[_spinFrame];
    }

    private void SetInputsEnabled(bool enabled)
    {
        _install.Enabled = enabled;
        if (!enabled)
        {
            _install.Text = "Kuruluyor…";
        }

        _browse.Enabled = enabled && _existing is null;
        _demo.Enabled = enabled;
        _modeUpdate.Enabled = enabled;
        _modeFresh.Enabled = enabled;
        _phone.Enabled = enabled;
        _noSleep.Enabled = enabled;
        _desktop.Enabled = enabled;
        _close.Enabled = true;
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        // 1366×768 gibi küçük ekranlarda pencere ekrana sığsın (düğmeler altta sabit, içerik kayar).
        var area = Screen.FromControl(this).WorkingArea;
        if (Height > area.Height)
        {
            Height = area.Height;
            Top = area.Top;
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (_busy && e.CloseReason == CloseReason.UserClosing)
        {
            var answer = MessageBox.Show(this, "Kurulum sürüyor. İptal etmek istiyor musunuz?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
            if (answer != DialogResult.Yes)
            {
                e.Cancel = true;
                return;
            }

            _cts?.Cancel();
        }

        base.OnFormClosing(e);
    }
}
