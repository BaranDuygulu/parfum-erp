using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParfumErp.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class IntermediaryTwoStep : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_IntermediarySales_Sales_SaleId",
                table: "IntermediarySales");

            migrationBuilder.DropIndex(
                name: "IX_IntermediarySales_SaleId",
                table: "IntermediarySales");

            migrationBuilder.AlterColumn<int>(
                name: "SaleId",
                table: "IntermediarySales",
                type: "int",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "int");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySales_SaleId",
                table: "IntermediarySales",
                column: "SaleId",
                unique: true,
                filter: "[SaleId] IS NOT NULL");

            migrationBuilder.AddForeignKey(
                name: "FK_IntermediarySales_Sales_SaleId",
                table: "IntermediarySales",
                column: "SaleId",
                principalTable: "Sales",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_IntermediarySales_Sales_SaleId",
                table: "IntermediarySales");

            migrationBuilder.DropIndex(
                name: "IX_IntermediarySales_SaleId",
                table: "IntermediarySales");

            migrationBuilder.AlterColumn<int>(
                name: "SaleId",
                table: "IntermediarySales",
                type: "int",
                nullable: false,
                defaultValue: 0,
                oldClrType: typeof(int),
                oldType: "int",
                oldNullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySales_SaleId",
                table: "IntermediarySales",
                column: "SaleId",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_IntermediarySales_Sales_SaleId",
                table: "IntermediarySales",
                column: "SaleId",
                principalTable: "Sales",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }
    }
}
