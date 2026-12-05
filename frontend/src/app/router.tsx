import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, Navigate } from 'react-router'
import { FullScreenLoader, HomeRedirect, RequireAuth, RequirePermission } from '@/app/guards'
import { AppShell } from '@/components/layout/AppShell'
import { P } from '@/lib/permissions'
// Giriş ekranı da ayrı yüklenir: oturumu açık kullanıcının açılışında form ve doğrulama kütüphaneleri indirilmez.
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'))

// Sayfalar ihtiyaç anında yüklenir (ilk açılış hızlı olsun).
const DashboardPage = lazy(() => import('@/pages/dashboard/DashboardPage'))
const PosPage = lazy(() => import('@/pages/pos/PosPage'))
const SalesListPage = lazy(() => import('@/pages/sales/SalesListPage'))
const EDocumentsPage = lazy(() => import('@/pages/sales/EDocumentsPage'))
const SaleDetailPage = lazy(() => import('@/pages/sales/SaleDetailPage'))
const ReturnsPage = lazy(() => import('@/pages/sales/ReturnsPage'))
const OrdersPage = lazy(() => import('@/pages/orders/OrdersPage'))
const OrderFormPage = lazy(() => import('@/pages/orders/OrderFormPage'))
const OrderDetailPage = lazy(() => import('@/pages/orders/OrderDetailPage'))
const ProductsPage = lazy(() => import('@/pages/products/ProductsPage'))
const ProductFormPage = lazy(() => import('@/pages/products/ProductFormPage'))
const ProductDetailPage = lazy(() => import('@/pages/products/ProductDetailPage'))
const CategoriesPage = lazy(() => import('@/pages/catalog/CategoriesPage'))
const BrandsPage = lazy(() => import('@/pages/catalog/BrandsPage'))
const MaterialsPage = lazy(() => import('@/pages/materials/MaterialsPage'))
const MaterialDetailPage = lazy(() => import('@/pages/materials/MaterialDetailPage'))
const ProductionOrdersPage = lazy(() => import('@/pages/production/ProductionOrdersPage'))
const ProductionOrderDetailPage = lazy(() => import('@/pages/production/ProductionOrderDetailPage'))
const RecipesPage = lazy(() => import('@/pages/production/RecipesPage'))
const RecipeDetailPage = lazy(() => import('@/pages/production/RecipeDetailPage'))
const BatchesPage = lazy(() => import('@/pages/production/BatchesPage'))
const BatchDetailPage = lazy(() => import('@/pages/production/BatchDetailPage'))
const StockPage = lazy(() => import('@/pages/stock/StockPage'))
const MovementsPage = lazy(() => import('@/pages/stock/MovementsPage'))
const LotsPage = lazy(() => import('@/pages/stock/LotsPage'))
const StockDocumentsPage = lazy(() => import('@/pages/stock/StockDocumentsPage'))
const CustomersPage = lazy(() => import('@/pages/customers/CustomersPage'))
const CustomerDetailPage = lazy(() => import('@/pages/customers/CustomerDetailPage'))
const AccountsPage = lazy(() => import('@/pages/customers/AccountsPage'))
const SuppliersPage = lazy(() => import('@/pages/suppliers/SuppliersPage'))
const SupplierDetailPage = lazy(() => import('@/pages/suppliers/SupplierDetailPage'))
const PurchaseOrdersPage = lazy(() => import('@/pages/purchasing/PurchaseOrdersPage'))
const PurchaseOrderDetailPage = lazy(() => import('@/pages/purchasing/PurchaseOrderDetailPage'))
const ReceiptsPage = lazy(() => import('@/pages/purchasing/ReceiptsPage'))
const CollectionsPage = lazy(() => import('@/pages/finance/CollectionsPage'))
const PaymentsPage = lazy(() => import('@/pages/finance/PaymentsPage'))
const CashPage = lazy(() => import('@/pages/finance/CashPage'))
const CardTransactionsPage = lazy(() => import('@/pages/finance/CardTransactionsPage'))
const AccountTransactionsPage = lazy(() => import('@/pages/finance/AccountTransactionsPage'))
const ReportsIndexPage = lazy(() => import('@/pages/reports/ReportsIndexPage'))
const ReportPage = lazy(() => import('@/pages/reports/ReportPage'))
const AssistantPage = lazy(() => import('@/pages/assistant/AssistantPage'))
const PriceCalculatorPage = lazy(() => import('@/pages/tools/PriceCalculatorPage'))
const UsersPage = lazy(() => import('@/pages/settings/UsersPage'))
const RolesPage = lazy(() => import('@/pages/settings/RolesPage'))
const PriceListsPage = lazy(() => import('@/pages/settings/PriceListsPage'))
const PriceListDetailPage = lazy(() => import('@/pages/settings/PriceListDetailPage'))
const SystemSettingsPage = lazy(() => import('@/pages/settings/SystemSettingsPage'))
const AuditLogPage = lazy(() => import('@/pages/settings/AuditLogPage'))
const BackupsPage = lazy(() => import('@/pages/settings/BackupsPage'))
const BarcodeImportPage = lazy(() => import('@/pages/barcodes/BarcodeImportPage'))
const LabelPrintPage = lazy(() => import('@/pages/barcodes/LabelPrintPage'))
const IntermediariesPage = lazy(() => import('@/pages/intermediaries/IntermediariesPage'))
const IntermediaryDetailPage = lazy(() => import('@/pages/intermediaries/IntermediaryDetailPage'))
const PortalShell = lazy(() => import('@/pages/portal/PortalShell'))
const PortalHomePage = lazy(() => import('@/pages/portal/PortalHomePage'))
const PortalSalePage = lazy(() => import('@/pages/portal/PortalSalePage'))
const PortalSalesPage = lazy(() => import('@/pages/portal/PortalSalesPage'))
const PortalStockPage = lazy(() => import('@/pages/portal/PortalStockPage'))
const PortalCustomersPage = lazy(() => import('@/pages/portal/PortalCustomersPage'))
const PortalReportPage = lazy(() => import('@/pages/portal/PortalReportPage'))
const PortalProfilePage = lazy(() => import('@/pages/portal/PortalProfilePage'))
const ConnectionSetupPage = lazy(() => import('@/pages/connection/ConnectionSetupPage'))
const BarcodeLookupPage = lazy(() => import('@/pages/barcodes/BarcodeLookupPage'))
const MobileSyncPage = lazy(() => import('@/pages/settings/MobileSyncPage'))
const ProfilePage = lazy(() => import('@/pages/auth/ProfilePage'))
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'))
const SetupWizardPage = lazy(() => import('@/pages/setup/SetupWizardPage'))
const InstallAppPage = lazy(() => import('@/pages/install/InstallAppPage'))

const guard = (permissions: string[], element: ReactNode) => <RequirePermission permissions={permissions}>{element}</RequirePermission>

export const router = createBrowserRouter([
  { path: '/login', element: <Suspense fallback={<FullScreenLoader />}><LoginPage /></Suspense> },
  // Telefona yükleme rehberi: oturum gerekmez (aracı, giriş yapmadan önce bu sayfayı açar).
  { path: '/telefona-yukle', element: <Suspense fallback={<FullScreenLoader />}><InstallAppPage /></Suspense> },
  { path: '/yukle', element: <Navigate to="/telefona-yukle" replace /> },
  // Android uygulaması: sunucu bağlantısı (QR / elle). Oturum gerekmez.
  { path: '/baglanti', element: <Suspense fallback={<FullScreenLoader />}><ConnectionSetupPage /></Suspense> },
  // İlk kurulum sihirbazı (yönetici): menüsüz tam ekran.
  {
    // Temiz kurulumun ilk açılışında oturum yoktur: sayfa kurulum anahtarını ve yetkiyi kendisi denetler
    // (anahtar yoksa / yönetici zaten oluşturulduysa giriş ekranına, yönetici değilse ana sayfaya yönlendirir).
    path: '/setup',
    element: <Suspense fallback={<FullScreenLoader />}><SetupWizardPage /></Suspense>,
  },
  // Aracı satıcı portalı: ana işletme menüsü olmadan, telefon yerleşiminde.
  {
    path: '/portal',
    element: (
      <RequireAuth>
        <RequirePermission permissions={[P.IntermediaryPortal]}>
          <Suspense fallback={<FullScreenLoader />}><PortalShell /></Suspense>
        </RequirePermission>
      </RequireAuth>
    ),
    children: [
      { index: true, element: <PortalHomePage /> },
      { path: 'satis', element: <PortalSalePage /> },
      { path: 'stok', element: <PortalStockPage /> },
      { path: 'satislar', element: <PortalSalesPage /> },
      { path: 'musteriler', element: <PortalCustomersPage /> },
      { path: 'rapor', element: <PortalReportPage /> },
      { path: 'profil', element: <PortalProfilePage /> },
    ],
  },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <HomeRedirect /> },
      { path: 'dashboard', element: guard([P.DashboardView], <DashboardPage />) },

      { path: 'pos', element: guard([P.PosUse], <PosPage />) },
      { path: 'sales/retail', element: guard([P.SalesView], <SalesListPage channel="Retail" />) },
      { path: 'sales/wholesale', element: guard([P.SalesView], <SalesListPage channel="Wholesale" />) },
      { path: 'sales/edocuments', element: guard([P.SalesView], <EDocumentsPage />) },
      { path: 'sales/:id', element: guard([P.SalesView, P.PosUse], <SaleDetailPage />) },
      { path: 'returns', element: guard([P.ReturnsManage, P.SalesView], <ReturnsPage />) },
      { path: 'orders', element: guard([P.WholesaleView], <OrdersPage />) },
      { path: 'orders/new', element: guard([P.WholesaleManage], <OrderFormPage />) },
      { path: 'orders/:id/edit', element: guard([P.WholesaleManage], <OrderFormPage />) },
      { path: 'orders/:id', element: guard([P.WholesaleView], <OrderDetailPage />) },

      { path: 'products', element: guard([P.ProductsView], <ProductsPage />) },
      { path: 'products/new', element: guard([P.ProductsManage], <ProductFormPage />) },
      { path: 'products/:id/edit', element: guard([P.ProductsManage], <ProductFormPage />) },
      { path: 'products/:id', element: guard([P.ProductsView, P.StockView], <ProductDetailPage />) },
      { path: 'catalog/categories', element: guard([P.ProductsView], <CategoriesPage />) },
      { path: 'catalog/brands', element: guard([P.ProductsView], <BrandsPage />) },
      { path: 'materials/raw', element: guard([P.MaterialsView], <MaterialsPage kind="Raw" />) },
      { path: 'materials/packaging', element: guard([P.MaterialsView], <MaterialsPage kind="Packaging" />) },
      { path: 'materials/:id', element: guard([P.MaterialsView, P.StockView], <MaterialDetailPage />) },

      { path: 'production/orders', element: guard([P.ProductionView], <ProductionOrdersPage mode="orders" />) },
      { path: 'production/history', element: guard([P.ProductionView], <ProductionOrdersPage mode="history" />) },
      { path: 'production/orders/:id', element: guard([P.ProductionView], <ProductionOrderDetailPage />) },
      { path: 'production/recipes', element: guard([P.RecipesView], <RecipesPage />) },
      { path: 'production/recipes/new', element: guard([P.RecipesManage], <RecipeDetailPage />) },
      { path: 'production/recipes/:id', element: guard([P.RecipesView], <RecipeDetailPage />) },
      { path: 'production/batches', element: guard([P.ProductionView], <BatchesPage />) },
      { path: 'production/batches/:id', element: guard([P.ProductionView], <BatchDetailPage />) },

      { path: 'stock', element: guard([P.StockView], <StockPage mode="all" />) },
      { path: 'stock/critical', element: guard([P.StockView], <StockPage mode="critical" />) },
      { path: 'stock/movements', element: guard([P.StockView], <MovementsPage />) },
      { path: 'stock/lots', element: guard([P.StockView], <LotsPage />) },
      { path: 'stock/documents', element: guard([P.StockView], <StockDocumentsPage />) },

      { path: 'customers/retail', element: guard([P.CustomersView], <CustomersPage type="Retail" />) },
      { path: 'customers/wholesale', element: guard([P.CustomersView], <CustomersPage type="Wholesale" />) },
      { path: 'customers/:id', element: guard([P.CustomersView], <CustomerDetailPage />) },
      { path: 'accounts', element: guard([P.AccountsView], <AccountsPage />) },

      { path: 'barcodes/import', element: guard([P.ProductsManage], <BarcodeImportPage />) },
      { path: 'barcodes/labels', element: guard([P.ProductsView], <LabelPrintPage />) },
      { path: 'barcodes/lookup', element: guard([P.ProductsView, P.StockView, P.PosUse], <BarcodeLookupPage />) },
      // Satışlar › Aracılı Satış (eski /intermediaries adresi buraya yönlenir)
      { path: 'sales/intermediary', element: guard([P.IntermediariesManage], <IntermediariesPage />) },
      { path: 'sales/intermediary/:id', element: guard([P.IntermediariesManage], <IntermediaryDetailPage />) },
      { path: 'intermediaries', element: <Navigate to="/sales/intermediary" replace /> },
      { path: 'intermediaries/:id', element: guard([P.IntermediariesManage], <IntermediaryDetailPage />) },
      { path: 'suppliers', element: guard([P.SuppliersView, P.PurchasingView], <SuppliersPage />) },
      { path: 'suppliers/:id', element: guard([P.SuppliersView, P.PurchasingView], <SupplierDetailPage />) },
      { path: 'purchasing', element: guard([P.PurchasingView], <PurchaseOrdersPage />) },
      { path: 'purchasing/orders/:id', element: guard([P.PurchasingView], <PurchaseOrderDetailPage />) },
      { path: 'purchasing/receipts', element: guard([P.PurchasingView], <ReceiptsPage />) },

      { path: 'finance/collections', element: guard([P.AccountsView, P.PaymentsManage], <CollectionsPage />) },
      { path: 'finance/payments', element: guard([P.AccountsView, P.PaymentsManage], <PaymentsPage />) },
      { path: 'finance/cash', element: guard([P.CashView], <CashPage />) },
      { path: 'finance/card-payments', element: guard([P.SalesView], <CardTransactionsPage />) },
      { path: 'finance/transactions', element: guard([P.AccountsView], <AccountTransactionsPage />) },

      { path: 'reports', element: guard([P.ReportsView, P.ReportsFinancial], <ReportsIndexPage />) },
      { path: 'reports/:key', element: guard([P.ReportsView, P.ReportsFinancial], <ReportPage />) },
      { path: 'assistant', element: guard([P.AssistantUse], <AssistantPage />) },
      { path: 'tools/price-calculator', element: guard([P.CostsView], <PriceCalculatorPage />) },

      { path: 'settings/users', element: guard([P.UsersManage], <UsersPage />) },
      { path: 'settings/roles', element: guard([P.UsersManage], <RolesPage />) },
      { path: 'settings/price-lists', element: guard([P.PricingManage], <PriceListsPage />) },
      { path: 'settings/price-lists/:id', element: guard([P.PricingManage], <PriceListDetailPage />) },
      { path: 'settings/system', element: guard([P.SettingsManage], <SystemSettingsPage />) },
      { path: 'settings/audit', element: guard([P.AuditView], <AuditLogPage />) },
      { path: 'settings/backups', element: guard([P.BackupsManage], <BackupsPage />) },
      { path: 'settings/mobile', element: guard([P.UsersManage], <MobileSyncPage />) },

      { path: 'profile', element: <ProfilePage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
