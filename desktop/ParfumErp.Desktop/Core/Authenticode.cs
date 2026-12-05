using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;

namespace ParfumErp.Desktop.Core;

/// <summary>
/// İndirilen kurulum dosyalarının Microsoft tarafından imzalandığını ve değiştirilmediğini doğrular
/// (Windows WinVerifyTrust + imzalayan sertifikanın kuruluşu). İmzasız / değiştirilmiş dosya çalıştırılmaz.
/// </summary>
internal static class Authenticode
{
    public static bool IsSignedByMicrosoft(string path, out string detail)
    {
        var result = Verify(path);
        if (result != 0)
        {
            detail = $"İmza doğrulanamadı (0x{result:X8}).";
            return false;
        }

        try
        {
#pragma warning disable SYSLIB0057
            using var certificate = new X509Certificate2(X509Certificate.CreateFromSignedFile(path));
#pragma warning restore SYSLIB0057
            var organization = certificate.GetNameInfo(X509NameType.SimpleName, false);
            detail = certificate.Subject;
            return certificate.Subject.Contains("O=Microsoft Corporation", StringComparison.Ordinal) ||
                   organization.StartsWith("Microsoft", StringComparison.Ordinal);
        }
        catch (Exception ex)
        {
            detail = "İmza sertifikası okunamadı: " + ex.Message;
            return false;
        }
    }

    /// <summary>Geçerli Authenticode imzası var ve imzalayan kuruluş (O=) verilen ad mı (ör. "Cloudflare, Inc.")?</summary>
    public static bool IsSignedBy(string path, string organization, out string detail)
    {
        var result = Verify(path);
        if (result != 0)
        {
            detail = $"İmza doğrulanamadı (0x{result:X8}).";
            return false;
        }

        try
        {
#pragma warning disable SYSLIB0057
            using var certificate = new X509Certificate2(X509Certificate.CreateFromSignedFile(path));
#pragma warning restore SYSLIB0057
            detail = certificate.Subject;
            return certificate.Subject.Contains($"O=\"{organization}\"", StringComparison.Ordinal) ||
                   certificate.Subject.Contains($"O={organization},", StringComparison.Ordinal) ||
                   certificate.Subject.EndsWith($"O={organization}", StringComparison.Ordinal);
        }
        catch (Exception ex)
        {
            detail = "İmza sertifikası okunamadı: " + ex.Message;
            return false;
        }
    }

    private static readonly Guid GenericVerifyV2 = new("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");

    private static int Verify(string path)
    {
        var fileInfo = new WintrustFileInfo
        {
            cbStruct = (uint)Marshal.SizeOf<WintrustFileInfo>(),
            pcwszFilePath = path,
        };
        var filePtr = Marshal.AllocHGlobal(Marshal.SizeOf<WintrustFileInfo>());
        var dataPtr = Marshal.AllocHGlobal(Marshal.SizeOf<WintrustData>());
        try
        {
            Marshal.StructureToPtr(fileInfo, filePtr, false);
            var data = new WintrustData
            {
                cbStruct = (uint)Marshal.SizeOf<WintrustData>(),
                dwUIChoice = 2,           // WTD_UI_NONE
                fdwRevocationChecks = 0,  // WTD_REVOKE_NONE
                dwUnionChoice = 1,        // WTD_CHOICE_FILE
                pFile = filePtr,
                dwStateAction = 0,
                dwProvFlags = 0x00000080, // WTD_REVOCATION_CHECK_NONE
            };
            Marshal.StructureToPtr(data, dataPtr, false);
            return WinVerifyTrust(new IntPtr(-1), GenericVerifyV2, dataPtr);
        }
        finally
        {
            Marshal.DestroyStructure<WintrustFileInfo>(filePtr);
            Marshal.FreeHGlobal(filePtr);
            Marshal.FreeHGlobal(dataPtr);
        }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WintrustFileInfo
    {
        public uint cbStruct;
        [MarshalAs(UnmanagedType.LPWStr)] public string pcwszFilePath;
        public IntPtr hFile;
        public IntPtr pgKnownSubject;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WintrustData
    {
        public uint cbStruct;
        public IntPtr pPolicyCallbackData;
        public IntPtr pSIPClientData;
        public uint dwUIChoice;
        public uint fdwRevocationChecks;
        public uint dwUnionChoice;
        public IntPtr pFile;
        public uint dwStateAction;
        public IntPtr hWVTStateData;
        public IntPtr pwszURLReference;
        public uint dwProvFlags;
        public uint dwUIContext;
        public IntPtr pSignatureSettings;
    }

    [DllImport("wintrust.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
    private static extern int WinVerifyTrust(IntPtr hwnd, [MarshalAs(UnmanagedType.LPStruct)] Guid pgActionId, IntPtr pWvtData);
}
