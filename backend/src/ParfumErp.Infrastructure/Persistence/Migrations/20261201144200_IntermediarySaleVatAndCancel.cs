using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParfumErp.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class IntermediarySaleVatAndCancel : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CancelReason",
                table: "IntermediarySales",
                type: "nvarchar(400)",
                maxLength: 400,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "CancelledAt",
                table: "IntermediarySales",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "EndGrandTotal",
                table: "IntermediarySales",
                type: "decimal(18,4)",
                precision: 18,
                scale: 4,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "EndVatTotal",
                table: "IntermediarySales",
                type: "decimal(18,4)",
                precision: 18,
                scale: 4,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<bool>(
                name: "PricesIncludeVat",
                table: "IntermediarySales",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<decimal>(
                name: "EndVatAmount",
                table: "IntermediarySaleItems",
                type: "decimal(18,4)",
                precision: 18,
                scale: 4,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "VatRate",
                table: "IntermediarySaleItems",
                type: "decimal(18,4)",
                precision: 18,
                scale: 4,
                nullable: false,
                defaultValue: 0m);

            // Eski kayıtlar KDV ayrımı olmadan girildi: genel toplam = girilen (KDV hariç kabul edilen) tutar. Veri silinmez.
            migrationBuilder.Sql("UPDATE IntermediarySales SET EndGrandTotal = EndTotal WHERE EndGrandTotal = 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CancelReason",
                table: "IntermediarySales");

            migrationBuilder.DropColumn(
                name: "CancelledAt",
                table: "IntermediarySales");

            migrationBuilder.DropColumn(
                name: "EndGrandTotal",
                table: "IntermediarySales");

            migrationBuilder.DropColumn(
                name: "EndVatTotal",
                table: "IntermediarySales");

            migrationBuilder.DropColumn(
                name: "PricesIncludeVat",
                table: "IntermediarySales");

            migrationBuilder.DropColumn(
                name: "EndVatAmount",
                table: "IntermediarySaleItems");

            migrationBuilder.DropColumn(
                name: "VatRate",
                table: "IntermediarySaleItems");
        }
    }
}
