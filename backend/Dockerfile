# Parfüm ERP API — çok aşamalı derleme
#   docker compose --profile full up -d --build   (depo kökünden)

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

# Önce yalnız proje dosyaları: paket geri yükleme katmanı kod değiştikçe yeniden çalışmaz.
COPY Directory.Build.props ./
COPY src/ParfumErp.Domain/ParfumErp.Domain.csproj src/ParfumErp.Domain/
COPY src/ParfumErp.Application/ParfumErp.Application.csproj src/ParfumErp.Application/
COPY src/ParfumErp.Infrastructure/ParfumErp.Infrastructure.csproj src/ParfumErp.Infrastructure/
COPY src/ParfumErp.Api/ParfumErp.Api.csproj src/ParfumErp.Api/
RUN dotnet restore src/ParfumErp.Api/ParfumErp.Api.csproj

COPY src/ ./src/
RUN dotnet publish src/ParfumErp.Api/ParfumErp.Api.csproj -c Release -o /app/publish --no-restore /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
# PDF raporları için Türkçe karakter destekli yazı tipi; sağlık kontrolü için curl.
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-dejavu-core curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /app/publish .

ENV ASPNETCORE_URLS=http://+:8080 \
    Storage__UploadsPath=/app/uploads \
    TZ=Europe/Istanbul

# Kök olmayan kullanıcı (aspnet imajındaki "app"); yüklenen görseller kalıcı birime yazılır.
RUN mkdir -p /app/uploads && chown -R app:app /app/uploads
USER app

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=5 \
    CMD curl -fsS http://localhost:8080/health || exit 1

ENTRYPOINT ["dotnet", "ParfumErp.Api.dll"]
