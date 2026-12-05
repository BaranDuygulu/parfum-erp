using ParfumErp.Api.Infrastructure;
using Microsoft.AspNetCore.Mvc;
using ParfumErp.Api.Security;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Parties;
using ParfumErp.Application.Features.Pricing;
using ParfumErp.Application.Features.Sales;
using ParfumErp.Application.Features.Wholesale;
using P = ParfumErp.Domain.Identity.Permissions;

namespace ParfumErp.Api.Controllers;

[ApiController]
[Route("api/pos")]
[HasPermission(P.PosUse)]
public sealed class PosController(PosService pos) : ControllerBase
{
    /// <summary>Perakende satış: stok düşümü, ödeme(ler), kasa ve (varsa) müşteri carisi tek işlemde.</summary>
    [HttpPost("sales"), MobileSync("pos-sale", androidOnly: true)]
    public Task<PosSaleResult> CreateSale(PosSaleInput input, CancellationToken ct) => pos.CreateSaleAsync(input, ct);

    /// <summary>Seçili müşteriye göre perakende fiyatları (POS sepeti canlı fiyatlandırma).</summary>
    [HttpPost("prices")]
    public Task<IReadOnlyList<PosPriceDto>> Prices(PosPriceRequest request, CancellationToken ct) => pos.PricesAsync(request, ct);
}

[ApiController]
[Route("api/sales")]
[HasPermission(P.SalesView, P.PosUse)]
public sealed class SalesController(SalesService sales, SaleCancellationService cancellation) : ControllerBase
{
    [HttpGet]
    public Task<SaleListResult> List([FromQuery] SaleQuery query, CancellationToken ct) => sales.ListAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<SaleDetailDto> Get(int id, CancellationToken ct) => sales.GetAsync(id, ct);

    /// <summary>Perakende satışı iptal eder (silinmez; stok, kasa ve cari ters kayıtla geri alınır).</summary>
    [HttpPost("{id:int}/cancel"), HasPermission(P.SalesCancel)]
    public Task<SaleDetailDto> Cancel(int id, CancelSaleInput input, CancellationToken ct) => cancellation.CancelAsync(id, input, ct);
}

[ApiController]
[Route("api/returns")]
[HasPermission(P.ReturnsManage, P.SalesView)]
public sealed class ReturnsController(ReturnService returns) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<ReturnListItemDto>> List([FromQuery] ReturnQuery query, CancellationToken ct) => returns.ListAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<ReturnDetailDto> Get(int id, CancellationToken ct) => returns.GetAsync(id, ct);

    [HttpPost, HasPermission(P.ReturnsManage)]
    public Task<ReturnDetailDto> Create(ReturnInput input, CancellationToken ct) => returns.CreateAsync(input, ct);
}

[ApiController]
[Route("api/wholesale-orders")]
[HasPermission(P.WholesaleView)]
public sealed class WholesaleOrdersController(WholesaleOrderService orders) : ControllerBase
{
    [HttpGet]
    public Task<WholesaleOrderListResult> List([FromQuery] WholesaleOrderQuery query, CancellationToken ct) => orders.ListAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<WholesaleOrderDetailDto> Get(int id, CancellationToken ct) => orders.GetAsync(id, ct);

    /// <summary>Sipariş oluştur. ShipNow=true ile hızlı toptan satış (oluştur + sevk et + isteğe bağlı tahsilat).</summary>
    [HttpPost, HasPermission(P.WholesaleManage)]
    public Task<WholesaleOrderDetailDto> Create(WholesaleOrderInput input, CancellationToken ct) => orders.CreateAsync(input, ct);

    [HttpPut("{id:int}"), HasPermission(P.WholesaleManage)]
    public Task<WholesaleOrderDetailDto> Update(int id, WholesaleOrderInput input, CancellationToken ct) => orders.UpdateAsync(id, input, ct);

    [HttpPost("{id:int}/status"), HasPermission(P.WholesaleManage, P.WholesaleFulfill)]
    public Task<WholesaleOrderDetailDto> Status(int id, OrderStatusInput input, CancellationToken ct) => orders.ChangeStatusAsync(id, input, ct);

    /// <summary>Tam veya kısmi sevkiyat → toptan satış belgesi, stok düşümü, cari borç, demo e-fatura/kargo.</summary>
    [HttpPost("{id:int}/ship"), HasPermission(P.WholesaleManage, P.WholesaleFulfill)]
    public Task<WholesaleOrderDetailDto> Ship(int id, ShipInput input, CancellationToken ct) => orders.ShipAsync(id, input, ct);

    [HttpPost("{id:int}/cancel"), HasPermission(P.WholesaleManage)]
    public Task<WholesaleOrderDetailDto> Cancel(int id, CancelOrderInput input, CancellationToken ct) => orders.CancelAsync(id, input, ct);
}

[ApiController]
[Route("api/customers")]
[HasPermission(P.CustomersView)]
public sealed class CustomersController(CustomerService customers, PricingService pricing) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<CustomerListItemDto>> List([FromQuery] CustomerQuery query, CancellationToken ct) => customers.ListAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<CustomerDetailDto> Get(int id, CancellationToken ct) => customers.GetAsync(id, ct);

    [HttpPost, HasPermission(P.CustomersManage)]
    public Task<CustomerDetailDto> Create(CustomerInput input, CancellationToken ct) => customers.SaveAsync(null, input, ct);

    [HttpPut("{id:int}"), HasPermission(P.CustomersManage)]
    public Task<CustomerDetailDto> Update(int id, CustomerInput input, CancellationToken ct) => customers.SaveAsync(id, input, ct);

    [HttpDelete("{id:int}"), HasPermission(P.CustomersManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await customers.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpGet("{id:int}/statement"), HasPermission(P.AccountsView)]
    public Task<StatementDto> Statement(int id, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct) =>
        customers.StatementAsync(id, from, to, ct);

    [HttpGet("{id:int}/open-invoices"), HasPermission(P.AccountsView, P.PaymentsManage)]
    public Task<IReadOnlyList<OpenInvoiceDto>> OpenInvoices(int id, CancellationToken ct) => customers.OpenInvoicesAsync(id, ct);

    [HttpGet("{id:int}/special-prices"), HasPermission(P.PricingManage, P.WholesaleManage)]
    public Task<IReadOnlyList<SpecialPriceDto>> SpecialPrices(int id, CancellationToken ct) => pricing.ListSpecialPricesAsync(id, ct);

    [HttpPut("{id:int}/special-prices/{variantId:int}"), HasPermission(P.PricingManage)]
    public Task<SpecialPriceDto> SetSpecialPrice(int id, int variantId, SpecialPriceInput input, CancellationToken ct) =>
        pricing.SetSpecialPriceAsync(id, variantId, input, ct);

    [HttpDelete("{id:int}/special-prices/{variantId:int}"), HasPermission(P.PricingManage)]
    public async Task<IActionResult> RemoveSpecialPrice(int id, int variantId, CancellationToken ct)
    {
        await pricing.RemoveSpecialPriceAsync(id, variantId, ct);
        return NoContent();
    }
}

[ApiController]
[Route("api/suppliers")]
[HasPermission(P.SuppliersView, P.PurchasingView)]
public sealed class SuppliersController(SupplierService suppliers) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<SupplierListItemDto>> List([FromQuery] SupplierQuery query, CancellationToken ct) => suppliers.ListAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<SupplierDetailDto> Get(int id, CancellationToken ct) => suppliers.GetAsync(id, ct);

    [HttpPost, HasPermission(P.SuppliersManage)]
    public Task<SupplierDetailDto> Create(SupplierInput input, CancellationToken ct) => suppliers.SaveAsync(null, input, ct);

    [HttpPut("{id:int}"), HasPermission(P.SuppliersManage)]
    public Task<SupplierDetailDto> Update(int id, SupplierInput input, CancellationToken ct) => suppliers.SaveAsync(id, input, ct);

    [HttpDelete("{id:int}"), HasPermission(P.SuppliersManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await suppliers.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpGet("{id:int}/statement"), HasPermission(P.AccountsView)]
    public Task<StatementDto> Statement(int id, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct) =>
        suppliers.StatementAsync(id, from, to, ct);
}

[ApiController]
[Route("api/accounts")]
[HasPermission(P.AccountsView)]
public sealed class AccountsController(AccountService accounts) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<AccountSummaryDto>> List([FromQuery] AccountQuery query, CancellationToken ct) => accounts.ListAsync(query, ct);

    [HttpGet("aging")]
    public Task<IReadOnlyList<AgingBucketDto>> Aging(CancellationToken ct) => accounts.ReceivablesAgingAsync(ct);

    [HttpGet("transactions")]
    public Task<PagedResult<AccountTransactionRowDto>> Transactions([FromQuery] AccountTransactionQuery query, CancellationToken ct) =>
        accounts.TransactionsAsync(query, ct);
}

[ApiController]
[Route("api/payments")]
[HasPermission(P.AccountsView, P.PaymentsManage)]
public sealed class PaymentsController(PaymentService payments) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<PaymentListItemDto>> List([FromQuery] PaymentQuery query, CancellationToken ct) => payments.ListAsync(query, ct);

    [HttpGet("{id:int}")]
    public Task<PaymentDetailDto> Get(int id, CancellationToken ct) => payments.GetAsync(id, ct);

    /// <summary>Müşteriden tahsilat (cari bakiyeyi ve açık belgeleri otomatik günceller).</summary>
    [HttpPost("collections"), HasPermission(P.PaymentsManage)]
    public Task<PaymentDetailDto> Collect(CollectionInput input, CancellationToken ct) => payments.CollectAsync(input, ct);

    [HttpPost("supplier-payments"), HasPermission(P.PaymentsManage)]
    public Task<PaymentDetailDto> PaySupplier(SupplierPaymentInput input, CancellationToken ct) => payments.PaySupplierAsync(input, ct);

    /// <summary>Geri al: kasa ve cari ters kayıtla düzeltilir.</summary>
    [HttpPost("{id:int}/cancel"), HasPermission(P.PaymentsManage)]
    public Task<PaymentDetailDto> Cancel(int id, CancellationToken ct) => payments.CancelAsync(id, ct);
}

[ApiController]
[Route("api/cash")]
[HasPermission(P.CashView)]
public sealed class CashController(CashService cash) : ControllerBase
{
    [HttpGet("overview")]
    public Task<CashOverviewDto> Overview(CancellationToken ct) => cash.OverviewAsync(ct);

    [HttpGet("accounts")]
    public Task<IReadOnlyList<CashAccountDto>> Accounts(CancellationToken ct) => cash.ListAccountsAsync(ct);

    [HttpPost("accounts"), HasPermission(P.CashManage)]
    public Task<CashAccountDto> CreateAccount(CashAccountInput input, CancellationToken ct) => cash.SaveAccountAsync(null, input, ct);

    [HttpPut("accounts/{id:int}"), HasPermission(P.CashManage)]
    public Task<CashAccountDto> UpdateAccount(int id, CashAccountInput input, CancellationToken ct) => cash.SaveAccountAsync(id, input, ct);

    [HttpGet("transactions")]
    public Task<PagedResult<CashTransactionDto>> Transactions([FromQuery] CashTransactionQuery query, CancellationToken ct) =>
        cash.TransactionsAsync(query, ct);

    [HttpPost("entries"), HasPermission(P.CashManage)]
    public Task<CashTransactionDto> AddEntry(CashEntryInput input, CancellationToken ct) => cash.AddEntryAsync(input, ct);

    [HttpPost("transfers"), HasPermission(P.CashManage)]
    public Task<IReadOnlyList<CashTransactionDto>> Transfer(CashTransferInput input, CancellationToken ct) => cash.TransferAsync(input, ct);

    [HttpPost("transactions/{id:int}/reverse"), HasPermission(P.CashManage)]
    public Task<CashTransactionDto> Reverse(int id, CancellationToken ct) => cash.ReverseAsync(id, ct);
}
