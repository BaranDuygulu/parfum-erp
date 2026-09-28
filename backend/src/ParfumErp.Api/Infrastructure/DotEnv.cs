namespace ParfumErp.Api.Infrastructure;

/// <summary>
/// Depo kökündeki <c>.env</c> dosyasını ortam değişkenlerine yükler (yalnızca daha önce tanımlanmamış olanları).
/// Böylece docker compose ve yerel <c>dotnet run</c> aynı dosyadan beslenir; sırlar Git'e girmez.
/// </summary>
public static class DotEnv
{
    public static string? Load(string startDirectory)
    {
        var dir = new DirectoryInfo(startDirectory);
        while (dir is not null)
        {
            var path = Path.Combine(dir.FullName, ".env");
            if (File.Exists(path))
            {
                foreach (var raw in File.ReadAllLines(path))
                {
                    var line = raw.Trim();
                    if (line.Length == 0 || line.StartsWith('#'))
                    {
                        continue;
                    }

                    var eq = line.IndexOf('=');
                    if (eq <= 0)
                    {
                        continue;
                    }

                    var key = line[..eq].Trim();
                    var value = line[(eq + 1)..].Trim().Trim('"');
                    if (Environment.GetEnvironmentVariable(key) is null)
                    {
                        Environment.SetEnvironmentVariable(key, value);
                    }
                }

                return path;
            }

            dir = dir.Parent;
        }

        return null;
    }
}
