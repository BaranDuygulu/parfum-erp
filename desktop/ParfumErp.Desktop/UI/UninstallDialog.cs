using ParfumErp.Desktop.Core;

namespace ParfumErp.Desktop.UI;

/// <summary>"Uygulamalar ve özellikler"den kaldırma: onay + isteğe bağlı veri silme.</summary>
internal static class UninstallDialog
{
    public static int Run(bool silent, bool deleteDataSilently)
    {
        if (silent)
        {
            Uninstaller.RunAsync(deleteDataSilently).GetAwaiter().GetResult();
            return 0;
        }

        var deleteData = new TaskDialogVerificationCheckBox("Tüm verileri de sil (veritabanı, ürün görselleri, ayarlar; yedekler korunur)");
        var remove = new TaskDialogButton("Kaldır");
        var page = new TaskDialogPage
        {
            Caption = AppPaths.DisplayName,
            Heading = $"{AppPaths.DisplayName} bu bilgisayardan kaldırılsın mı?",
            Text = "Verileri silmezseniz yeniden kurduğunuzda kayıtlarınız (ürünler, satışlar, cariler) olduğu gibi geri gelir.\n\n" +
                   "SQL Server LocalDB başka programlar da kullanabileceği için kaldırılmaz; isterseniz Uygulamalar ve özellikler'den ayrıca kaldırabilirsiniz.",
            Icon = TaskDialogIcon.Warning,
            Verification = deleteData,
            Buttons = { remove, TaskDialogButton.Cancel },
            DefaultButton = TaskDialogButton.Cancel,
        };

        if (TaskDialog.ShowDialog(page) != remove)
        {
            return 1;
        }

        if (deleteData.Checked)
        {
            var confirm = TaskDialog.ShowDialog(new TaskDialogPage
            {
                Caption = AppPaths.DisplayName,
                Heading = "Tüm veriler kalıcı olarak silinecek",
                Text = $"Veritabanı ve {AppPaths.DataRoot} klasöründeki veriler silinecek. Bu işlem geri alınamaz.\n\n" +
                       $"Veritabanı yedekleri silinmez: {AppPaths.BackupsDir}. Yedekleri de silmek isterseniz bu klasörü kendiniz silin.",
                Icon = TaskDialogIcon.ShieldWarningYellowBar,
                Buttons = { TaskDialogButton.Yes, TaskDialogButton.No },
                DefaultButton = TaskDialogButton.No,
            });
            if (confirm != TaskDialogButton.Yes)
            {
                return 1;
            }
        }

        try
        {
            Uninstaller.RunAsync(deleteData.Checked).GetAwaiter().GetResult();
            TaskDialog.ShowDialog(new TaskDialogPage
            {
                Caption = AppPaths.DisplayName,
                Heading = $"{AppPaths.DisplayName} kaldırıldı",
                Text = deleteData.Checked
                    ? $"Uygulama ve veriler silindi. Veritabanı yedekleri korunuyor: {AppPaths.BackupsDir}"
                    : $"Uygulama kaldırıldı. Verileriniz korunuyor: {AppPaths.DataRoot}",
                Icon = TaskDialogIcon.ShieldSuccessGreenBar,
            });
            return 0;
        }
        catch (Exception ex)
        {
            Log.Error("Kaldırma", ex);
            TaskDialog.ShowDialog(new TaskDialogPage
            {
                Caption = AppPaths.DisplayName,
                Heading = "Kaldırma tamamlanamadı",
                Text = ex.Message,
                Icon = TaskDialogIcon.Error,
            });
            return 2;
        }
    }
}
