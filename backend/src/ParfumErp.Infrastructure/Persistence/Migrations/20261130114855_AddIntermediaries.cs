using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParfumErp.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddIntermediaries : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Intermediaries",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    Phone = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: true),
                    Email = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    Notes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    IsActive = table.Column<bool>(type: "bit", nullable: false),
                    CustomerId = table.Column<int>(type: "int", nullable: false),
                    UserId = table.Column<int>(type: "int", nullable: true),
                    WarehouseId = table.Column<int>(type: "int", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    CreatedById = table.Column<int>(type: "int", nullable: true),
                    UpdatedById = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Intermediaries", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Intermediaries_Customers_CustomerId",
                        column: x => x.CustomerId,
                        principalTable: "Customers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Intermediaries_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_Intermediaries_Warehouses_WarehouseId",
                        column: x => x.WarehouseId,
                        principalTable: "Warehouses",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "IntermediaryCustomers",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IntermediaryId = table.Column<int>(type: "int", nullable: false),
                    Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    Phone = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: true),
                    Notes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    CreatedById = table.Column<int>(type: "int", nullable: true),
                    UpdatedById = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_IntermediaryCustomers", x => x.Id);
                    table.ForeignKey(
                        name: "FK_IntermediaryCustomers_Intermediaries_IntermediaryId",
                        column: x => x.IntermediaryId,
                        principalTable: "Intermediaries",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "IntermediarySales",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    SaleNo = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    IntermediaryId = table.Column<int>(type: "int", nullable: false),
                    IntermediaryCustomerId = table.Column<int>(type: "int", nullable: true),
                    SaleDate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    SaleId = table.Column<int>(type: "int", nullable: false),
                    EndTotal = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    PurchaseTotal = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    Margin = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    Notes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    ClientRequestId = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    CreatedById = table.Column<int>(type: "int", nullable: true),
                    UpdatedById = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_IntermediarySales", x => x.Id);
                    table.ForeignKey(
                        name: "FK_IntermediarySales_Intermediaries_IntermediaryId",
                        column: x => x.IntermediaryId,
                        principalTable: "Intermediaries",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_IntermediarySales_IntermediaryCustomers_IntermediaryCustomerId",
                        column: x => x.IntermediaryCustomerId,
                        principalTable: "IntermediaryCustomers",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_IntermediarySales_Sales_SaleId",
                        column: x => x.SaleId,
                        principalTable: "Sales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "IntermediaryCollections",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IntermediaryId = table.Column<int>(type: "int", nullable: false),
                    IntermediaryCustomerId = table.Column<int>(type: "int", nullable: true),
                    IntermediarySaleId = table.Column<int>(type: "int", nullable: true),
                    CollectedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Amount = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    Method = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    Notes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    ClientRequestId = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    CreatedById = table.Column<int>(type: "int", nullable: true),
                    UpdatedById = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_IntermediaryCollections", x => x.Id);
                    table.ForeignKey(
                        name: "FK_IntermediaryCollections_Intermediaries_IntermediaryId",
                        column: x => x.IntermediaryId,
                        principalTable: "Intermediaries",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_IntermediaryCollections_IntermediaryCustomers_IntermediaryCustomerId",
                        column: x => x.IntermediaryCustomerId,
                        principalTable: "IntermediaryCustomers",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_IntermediaryCollections_IntermediarySales_IntermediarySaleId",
                        column: x => x.IntermediarySaleId,
                        principalTable: "IntermediarySales",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "IntermediarySaleItems",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IntermediarySaleId = table.Column<int>(type: "int", nullable: false),
                    ProductVariantId = table.Column<int>(type: "int", nullable: false),
                    Quantity = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    ReferencePrice = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    PurchaseUnitPrice = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    EndUnitPrice = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    PurchaseTotal = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    EndTotal = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_IntermediarySaleItems", x => x.Id);
                    table.ForeignKey(
                        name: "FK_IntermediarySaleItems_IntermediarySales_IntermediarySaleId",
                        column: x => x.IntermediarySaleId,
                        principalTable: "IntermediarySales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_IntermediarySaleItems_ProductVariants_ProductVariantId",
                        column: x => x.ProductVariantId,
                        principalTable: "ProductVariants",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Intermediaries_CustomerId",
                table: "Intermediaries",
                column: "CustomerId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Intermediaries_UserId",
                table: "Intermediaries",
                column: "UserId",
                unique: true,
                filter: "[UserId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_Intermediaries_WarehouseId",
                table: "Intermediaries",
                column: "WarehouseId");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediaryCollections_ClientRequestId",
                table: "IntermediaryCollections",
                column: "ClientRequestId",
                unique: true,
                filter: "[ClientRequestId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediaryCollections_IntermediaryCustomerId",
                table: "IntermediaryCollections",
                column: "IntermediaryCustomerId");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediaryCollections_IntermediaryId_CollectedAt",
                table: "IntermediaryCollections",
                columns: new[] { "IntermediaryId", "CollectedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_IntermediaryCollections_IntermediarySaleId",
                table: "IntermediaryCollections",
                column: "IntermediarySaleId");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediaryCustomers_IntermediaryId_Name",
                table: "IntermediaryCustomers",
                columns: new[] { "IntermediaryId", "Name" });

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySaleItems_IntermediarySaleId",
                table: "IntermediarySaleItems",
                column: "IntermediarySaleId");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySaleItems_ProductVariantId",
                table: "IntermediarySaleItems",
                column: "ProductVariantId");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySales_ClientRequestId",
                table: "IntermediarySales",
                column: "ClientRequestId",
                unique: true,
                filter: "[ClientRequestId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySales_IntermediaryCustomerId",
                table: "IntermediarySales",
                column: "IntermediaryCustomerId");

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySales_IntermediaryId_SaleDate",
                table: "IntermediarySales",
                columns: new[] { "IntermediaryId", "SaleDate" });

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySales_SaleId",
                table: "IntermediarySales",
                column: "SaleId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_IntermediarySales_SaleNo",
                table: "IntermediarySales",
                column: "SaleNo",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "IntermediaryCollections");

            migrationBuilder.DropTable(
                name: "IntermediarySaleItems");

            migrationBuilder.DropTable(
                name: "IntermediarySales");

            migrationBuilder.DropTable(
                name: "IntermediaryCustomers");

            migrationBuilder.DropTable(
                name: "Intermediaries");
        }
    }
}
