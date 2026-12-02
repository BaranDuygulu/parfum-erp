using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParfumErp.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Tek merkez depo: kullanılmayan "aracı deposu" alanı kaldırılır. Veri kaybı olmaz: SingleWarehouse migration'ı bu alanı zaten
    /// boşaltmıştı. Yine de alanda dolu satır varsa migration durur (hiçbir şey silinmez); uygulama migration'dan önce yedek alır.
    /// </summary>
    public partial class RemoveIntermediaryWarehouse : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(
                """
                IF EXISTS (SELECT 1 FROM Intermediaries WHERE WarehouseId IS NOT NULL)
                    THROW 50001, N'Intermediaries.WarehouseId alanında veri var; alan kaldırılmadı. Lütfen destekle iletişime geçin.', 1;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_Intermediaries_Warehouses_WarehouseId",
                table: "Intermediaries");

            migrationBuilder.DropIndex(
                name: "IX_Intermediaries_WarehouseId",
                table: "Intermediaries");

            migrationBuilder.DropColumn(
                name: "WarehouseId",
                table: "Intermediaries");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "WarehouseId",
                table: "Intermediaries",
                type: "int",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Intermediaries_WarehouseId",
                table: "Intermediaries",
                column: "WarehouseId");

            migrationBuilder.AddForeignKey(
                name: "FK_Intermediaries_Warehouses_WarehouseId",
                table: "Intermediaries",
                column: "WarehouseId",
                principalTable: "Warehouses",
                principalColumn: "Id");
        }
    }
}
