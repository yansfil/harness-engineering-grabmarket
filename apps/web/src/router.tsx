import { Navigate, type RouteObject } from "react-router";
import { AdminGuard } from "./layouts/admin-layout.tsx";
import { SupportGuard, supportLayoutLoader } from "./layouts/support-layout.tsx";
import { MyInquiriesPage, NewInquiryPage, myInquiriesLoader, newInquiryLoader } from "./routes/inquiry-pages.tsx";
import { SupportInboxPage, supportInboxLoader } from "./routes/support-inbox-page.tsx";
import { SupportInquiryPage, supportInquiryLoader } from "./routes/support-inquiry-page.tsx";
import { SupportReviewsPage, supportReviewsLoader } from "./routes/support-reviews-page.tsx";
import { SupportTemplatesPage, supportTemplatesLoader } from "./routes/support-templates-page.tsx";
import { CustomerLayout } from "./layouts/customer-layout.tsx";
import { AdminOrderPage, AdminOrdersPage, adminOrderLoader, adminOrdersLoader } from "./routes/admin-orders-pages.tsx";
import { AdminInventoryPage, inventoryLoader } from "./routes/admin-inventory-page.tsx";
import { CartPage, cartLoader } from "./routes/cart-page.tsx";
import { CategoryPage, categoryLoader } from "./routes/category-page.tsx";
import { CheckoutPage, checkoutLoader } from "./routes/checkout-page.tsx";
import { EventPage, EventsPage, eventLoader, eventsLoader } from "./routes/events-pages.tsx";
import { HelpPage, helpLoader } from "./routes/help-page.tsx";
import { HomePage, homeLoader } from "./routes/home-page.tsx";
import { LoginPage, loginAction } from "./routes/login-page.tsx";
import { NotFoundPage } from "./routes/not-found-page.tsx";
import { MyReviewsPage, myReviewsLoader } from "./routes/my-reviews-page.tsx";
import { MyOrdersPage, OrderCompletePage, myOrderLoader, myOrdersLoader } from "./routes/orders-pages.tsx";
import { AccountLayout } from "./legacy/account-layout.tsx";
import { OrderDetailPage, orderDetailLoader } from "./legacy/order-detail-page.tsx";
import { PointsPage, pointsLoader } from "./legacy/points-page.tsx";
import { CouponsPage, couponsLoader } from "./legacy/coupons-page.tsx";
import { TrackingPage, trackingLoader } from "./legacy/tracking-page.tsx";
import { ShipmentsPage, shipmentsLoader } from "./legacy/shipments-page.tsx";
import { MyReturnsPage, ReturnFormPage, myReturnsLoader, returnFormLoader } from "./legacy/returns-pages.tsx";
import { NotificationsPage, notificationsLoader } from "./legacy/notifications-page.tsx";
import {
  BreakdownPage,
  DailySettlementPage,
  MonthlySettlementPage,
  PaymentsPage,
  PayoutsPage,
  breakdownLoader,
  dailyLoader,
  monthlyLoader,
  paymentsLoader,
  payoutsLoader,
} from "./legacy/admin/settlement-pages.tsx";
import { AdminCouponsPage, adminCouponsLoader } from "./legacy/admin/coupon-page.tsx";
import { AdminPointsPage, adminPointsLoader } from "./legacy/admin/points-admin-page.tsx";
import { AdminShipmentsPage, adminShipmentsLoader } from "./legacy/admin/shipments-admin-page.tsx";
import { AdminReturnsPage, adminReturnsLoader } from "./legacy/admin/returns-admin-page.tsx";
import { QueuePage, queueLoader } from "./legacy/admin/queue-page.tsx";
import { BatchPage, batchLoader } from "./legacy/admin/batch-page.tsx";
import { ProductPage, productLoader } from "./routes/product-page.tsx";
import { RootError, RootFallback, logoutAction, logoutLoader, rootLoader } from "./routes/root.tsx";
import { SearchPage, searchLoader } from "./routes/search-page.tsx";
import { ROOT_ROUTE_ID } from "./state/root-data.ts";
import {
  PartnerOutboxPage,
  PartnerParcelsPage,
  PartnerPaymentsPage,
  PartnersLayout,
  partnerOutboxLoader,
  partnerParcelsLoader,
  partnerPaymentsLoader,
} from "./routes/partners-console.tsx";

/** 개발 모드에서만 붙는 바깥 시스템 콘솔. 아니면 /_partners는 없는 경로(찾을 수 없음)다. */
const partnersConsoleRoute: RouteObject = {
  path: "_partners",
  element: <PartnersLayout />,
  children: [
    { index: true, element: <PartnerPaymentsPage />, loader: partnerPaymentsLoader },
    { path: "parcels", element: <PartnerParcelsPage />, loader: partnerParcelsLoader },
    { path: "outbox", element: <PartnerOutboxPage />, loader: partnerOutboxLoader },
  ],
};

/** 화면 경로 표. 화면을 더할 때 여기에 한 줄씩 더한다. devConsole이면 바깥 시스템 콘솔(/_partners)을 붙인다. */
export function buildRoutes({ devConsole }: { devConsole: boolean }): RouteObject[] {
  return [
  {
    id: ROOT_ROUTE_ID,
    path: "/",
    loader: rootLoader,
    HydrateFallback: RootFallback,
    errorElement: <RootError />,
    children: [
      {
        element: <CustomerLayout />,
        children: [
          { index: true, element: <HomePage />, loader: homeLoader, handle: { mobileCategories: true } },
          { path: "category/:slug", element: <CategoryPage />, loader: categoryLoader, handle: { mobileCategories: true } },
          { path: "search", element: <SearchPage />, loader: searchLoader, handle: { mobileCategories: true } },
          { path: "events", element: <EventsPage />, loader: eventsLoader },
          { path: "events/:slug", element: <EventPage />, loader: eventLoader },
          { path: "products/:productId", element: <ProductPage />, loader: productLoader },
          { path: "cart", element: <CartPage />, loader: cartLoader },
          { path: "checkout", element: <CheckoutPage />, loader: checkoutLoader },
          {
            element: <AccountLayout />,
            children: [
              { path: "orders", element: <MyOrdersPage />, loader: myOrdersLoader },
              { path: "orders/:orderId", element: <OrderDetailPage />, loader: orderDetailLoader },
              { path: "orders/:orderId/tracking", element: <TrackingPage />, loader: trackingLoader },
              { path: "shipments", element: <ShipmentsPage />, loader: shipmentsLoader },
              { path: "points", element: <PointsPage />, loader: pointsLoader },
              { path: "coupons", element: <CouponsPage />, loader: couponsLoader },
              { path: "returns", element: <MyReturnsPage />, loader: myReturnsLoader },
              { path: "returns/new", element: <ReturnFormPage />, loader: returnFormLoader },
              { path: "notifications", element: <NotificationsPage />, loader: notificationsLoader },
              { path: "reviews", element: <MyReviewsPage />, loader: myReviewsLoader },
              { path: "inquiries", element: <MyInquiriesPage />, loader: myInquiriesLoader },
              { path: "inquiries/new", element: <NewInquiryPage />, loader: newInquiryLoader },
            ],
          },
          { path: "orders/:orderId/complete", element: <OrderCompletePage />, loader: myOrderLoader },
          { path: "help", element: <HelpPage />, loader: helpLoader },
          { path: "login", element: <LoginPage />, action: loginAction },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
      { path: "admin", element: <AdminGuard />, children: [
          { index: true, element: <Navigate to="/admin/orders" replace /> },
          { path: "orders", element: <AdminOrdersPage />, loader: adminOrdersLoader },
          { path: "orders/:orderId", element: <AdminOrderPage />, loader: adminOrderLoader },
          { path: "inventory", element: <AdminInventoryPage />, loader: inventoryLoader },
          { path: "settlements", element: <DailySettlementPage />, loader: dailyLoader },
          { path: "settlements/monthly", element: <MonthlySettlementPage />, loader: monthlyLoader },
          { path: "settlements/breakdown", element: <BreakdownPage />, loader: breakdownLoader },
          { path: "settlements/payouts", element: <PayoutsPage />, loader: payoutsLoader },
          { path: "settlements/payments", element: <PaymentsPage />, loader: paymentsLoader },
          { path: "coupons", element: <AdminCouponsPage />, loader: adminCouponsLoader },
          { path: "points", element: <AdminPointsPage />, loader: adminPointsLoader },
          { path: "shipments", element: <AdminShipmentsPage />, loader: adminShipmentsLoader },
          { path: "returns", element: <AdminReturnsPage />, loader: adminReturnsLoader },
          { path: "notifications", element: <QueuePage />, loader: queueLoader },
          { path: "batch", element: <BatchPage />, loader: batchLoader },
        ],
      },
      { path: "support", element: <SupportGuard />, loader: supportLayoutLoader, children: [
          { index: true, element: <SupportInboxPage />, loader: supportInboxLoader },
          { path: "inquiries/:inquiryId", element: <SupportInquiryPage />, loader: supportInquiryLoader },
          { path: "templates", element: <SupportTemplatesPage />, loader: supportTemplatesLoader },
          { path: "reviews", element: <SupportReviewsPage />, loader: supportReviewsLoader },
        ],
      },
      { path: "logout", loader: logoutLoader, action: logoutAction },
      ...(devConsole ? [partnersConsoleRoute] : []),
    ],
  },
  ];
}

/** 앱이 쓰는 경로 표: 개발 서버(vite dev)에서만 콘솔이 붙고, 빌드한 앱에는 없다. */
export const routes: RouteObject[] = buildRoutes({ devConsole: import.meta.env.DEV });
