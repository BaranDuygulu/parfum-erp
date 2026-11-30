using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParfumErp.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddSaleItemReferencePrice : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "ReferencePrice",
                table: "SaleItems",
                type: "decimal(18,4)",
                precision: 18,
                scale: 4,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ReferencePrice",
                table: "SaleItems");
        }
    }
}
