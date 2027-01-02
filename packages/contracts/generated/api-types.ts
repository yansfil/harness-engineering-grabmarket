// 생성물, 직접 고치지 않음. packages/contracts/src의 zod 스키마에서 npm run gen이 만든다.
// 요청 쪽(Params · Query · Body)은 서버가 받는 모양, Response는 서버가 보내는 모양이다.

export type HealthResponse = {
  status: "ok";
};

export type LoginBody = {
  email: string;
  password: string;
};

export type LoginResponse = {
  user: {
    id: number;
    email: string;
    name: string;
    role: "customer" | "agent" | "admin";
    phone: string | null;
    address: string | null;
  };
};

export type MeResponse = {
  user: {
    id: number;
    email: string;
    name: string;
    role: "customer" | "agent" | "admin";
    phone: string | null;
    address: string | null;
  };
};

export type ListCategoriesResponse = {
  categories: {
    id: number;
    slug: "food" | "living" | "electronics" | "fashion";
    name: string;
    productCount: number;
  }[];
};

export type SearchProductsQuery = {
  q?: string;
  category?: "food" | "living" | "electronics" | "fashion";
  minPrice?: number;
  maxPrice?: number;
  excludeSoldOut?: string;
  sort?: "default" | "price_asc" | "price_desc";
};

export type SearchProductsResponse = {
  total: number;
  products: {
    id: number;
    name: string;
    optionLabel: string | null;
    category: {
      slug: "food" | "living" | "electronics" | "fashion";
      name: string;
    };
    price: number;
    imageUrl: string;
    stockQuantity: number;
    stockStatus: "in_stock" | "low" | "sold_out";
  }[];
  categoryCounts: {
    slug: "food" | "living" | "electronics" | "fashion";
    name: string;
    count: number;
  }[];
};

export type SuggestProductsQuery = {
  q: string;
};

export type SuggestProductsResponse = {
  category: {
    slug: "food" | "living" | "electronics" | "fashion";
    name: string;
  } | null;
  products: {
    id: number;
    name: string;
  }[];
};

export type GetProductParams = {
  productId: number;
};

export type GetProductResponse = {
  product: {
    id: number;
    name: string;
    optionLabel: string | null;
    category: {
      slug: "food" | "living" | "electronics" | "fashion";
      name: string;
    };
    price: number;
    imageUrl: string;
    stockQuantity: number;
    stockStatus: "in_stock" | "low" | "sold_out";
    description: string;
    story: {
      eyebrow: string;
      headline: string;
      intro: string;
      points: {
        title: string;
        body: string;
      }[];
      care: {
        title: string;
        body: string;
      };
      info: {
        label: string;
        value: string;
      }[];
    };
    variants: {
      id: number;
      optionLabel: string | null;
      price: number;
      stockStatus: "in_stock" | "low" | "sold_out";
      imageUrl: string;
      note: string;
    }[];
  };
};

export type ListEventsResponse = {
  events: {
    slug: string;
    title: string;
    summary: string;
    period: string;
    bannerUrl: string;
    productCount: number;
  }[];
};

export type GetEventParams = {
  slug: string;
};

export type GetEventResponse = {
  event: {
    slug: string;
    title: string;
    summary: string;
    period: string;
    bannerUrl: string;
    productCount: number;
  };
  products: {
    id: number;
    name: string;
    optionLabel: string | null;
    category: {
      slug: "food" | "living" | "electronics" | "fashion";
      name: string;
    };
    price: number;
    imageUrl: string;
    stockQuantity: number;
    stockStatus: "in_stock" | "low" | "sold_out";
  }[];
};

export type GetShippingPolicyResponse = {
  fee: number;
  freeThreshold: number;
};

export type QuoteOrderBody = {
  items: {
    productId: number;
    quantity: number;
  }[];
};

export type QuoteOrderResponse = {
  items: {
    productId: number;
    productName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }[];
  subtotal: number;
  shippingFee: number;
  total: number;
  shortages: {
    productId: number;
    productName: string;
    requested: number;
    available: number;
  }[];
};

export type CreateOrderBody = {
  idempotencyKey: string;
  items: {
    productId: number;
    quantity: number;
  }[];
  shipping: {
    recipientName: string;
    phone: string;
    address: string;
  };
  paymentMethod: "virtual";
};

export type CreateOrderResponse = {
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    items: {
      productId: number;
      productName: string;
      imageUrl: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    total: number;
    paymentMethod: "virtual";
    shipping: {
      recipientName: string;
      phone: string;
      address: string;
    };
    createdAt: string;
    updatedAt: string;
  };
};

export type ListMyOrdersQuery = {
  status?: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
};

export type ListMyOrdersResponse = {
  orders: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    total: number;
    itemCount: number;
    firstItemName: string;
    firstItemImageUrl: string;
    createdAt: string;
  }[];
};

export type GetMyOrderParams = {
  orderId: number;
};

export type GetMyOrderResponse = {
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    items: {
      productId: number;
      productName: string;
      imageUrl: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    total: number;
    paymentMethod: "virtual";
    shipping: {
      recipientName: string;
      phone: string;
      address: string;
    };
    createdAt: string;
    updatedAt: string;
    elapsedDays: number;
  };
};

export type CancelOrderParams = {
  orderId: number;
};

export type CancelOrderBody = {
  reason?: string;
};

export type CancelOrderResponse = {
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    items: {
      productId: number;
      productName: string;
      imageUrl: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    total: number;
    paymentMethod: "virtual";
    shipping: {
      recipientName: string;
      phone: string;
      address: string;
    };
    createdAt: string;
    updatedAt: string;
  };
};

export type ListAdminOrdersResponse = {
  orders: {
    id: number;
    orderNumber: string;
    customerName: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    total: number;
    itemCount: number;
    firstItemName: string;
    createdAt: string;
  }[];
};

export type GetAdminOrderParams = {
  orderId: number;
};

export type GetAdminOrderResponse = {
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    items: {
      productId: number;
      productName: string;
      imageUrl: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    total: number;
    paymentMethod: "virtual";
    shipping: {
      recipientName: string;
      phone: string;
      address: string;
    };
    createdAt: string;
    updatedAt: string;
    customer: {
      id: number;
      name: string;
      email: string;
    };
    nextStatus: "paid" | "preparing" | "shipping" | "delivered" | "cancelled" | null;
  };
};

export type ChangeOrderStatusParams = {
  orderId: number;
};

export type ChangeOrderStatusBody = {
  status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
};

export type ChangeOrderStatusResponse = {
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    items: {
      productId: number;
      productName: string;
      imageUrl: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    total: number;
    paymentMethod: "virtual";
    shipping: {
      recipientName: string;
      phone: string;
      address: string;
    };
    createdAt: string;
    updatedAt: string;
    customer: {
      id: number;
      name: string;
      email: string;
    };
    nextStatus: "paid" | "preparing" | "shipping" | "delivered" | "cancelled" | null;
  };
};

export type ListInventoryResponse = {
  items: {
    productId: number;
    productName: string;
    categoryName: string;
    quantity: number;
    updatedAt: string;
  }[];
};

export type ListInventoryMovementsParams = {
  productId: number;
};

export type ListInventoryMovementsResponse = {
  item: {
    productId: number;
    productName: string;
    categoryName: string;
    quantity: number;
    updatedAt: string;
  };
  movements: {
    id: number;
    kind: "inbound" | "outbound";
    quantityDelta: number;
    quantityAfter: number;
    orderNumber: string | null;
    memo: string | null;
    createdByName: string | null;
    createdAt: string;
  }[];
};

export type RegisterInboundParams = {
  productId: number;
};

export type RegisterInboundBody = {
  idempotencyKey: string;
  quantity: number;
  memo?: string;
};

export type RegisterInboundResponse = {
  item: {
    productId: number;
    productName: string;
    categoryName: string;
    quantity: number;
    updatedAt: string;
  };
  movement: {
    id: number;
    kind: "inbound" | "outbound";
    quantityDelta: number;
    quantityAfter: number;
    orderNumber: string | null;
    memo: string | null;
    createdByName: string | null;
    createdAt: string;
  };
};

export type ListPartnerPaymentsQuery = {
  q?: string;
  from?: string;
};

export type ListPartnerPaymentsResponse = {
  payments: {
    id: string;
    orderNumber: string;
    amount: number;
    cancelledAmount: number;
    status: "approved" | "partially_cancelled" | "cancelled";
    cardLabel: string;
    approvedAt: string;
    webhookCount: number;
  }[];
  counts: {
    total: number;
    approved: number;
    partiallyCancelled: number;
    cancelled: number;
  };
  truncated: boolean;
};

export type GetPartnerPaymentParams = {
  paymentId: string;
};

export type GetPartnerPaymentResponse = {
  payment: {
    id: string;
    orderNumber: string;
    amount: number;
    cancelledAmount: number;
    status: "approved" | "partially_cancelled" | "cancelled";
    cardLabel: string;
    approvedAt: string;
    webhookCount: number;
  };
  idempotencyKey: string;
  cancels: {
    amount: number;
    reason: string;
    createdAt: string;
  }[];
  logs: {
    message: string;
    at: string;
  }[];
};

export type CancelPartnerPaymentParams = {
  paymentId: string;
};

export type CancelPartnerPaymentResponse = {
  payment: {
    id: string;
    orderNumber: string;
    amount: number;
    cancelledAmount: number;
    status: "approved" | "partially_cancelled" | "cancelled";
    cardLabel: string;
    approvedAt: string;
    webhookCount: number;
  };
  idempotencyKey: string;
  cancels: {
    amount: number;
    reason: string;
    createdAt: string;
  }[];
  logs: {
    message: string;
    at: string;
  }[];
};

export type ResendPartnerWebhookParams = {
  paymentId: string;
};

export type ResendPartnerWebhookResponse = {
  eventId: string;
  type: "payment.approved" | "payment.cancelled";
  responseStatus: number;
  detail: {
    payment: {
      id: string;
      orderNumber: string;
      amount: number;
      cancelledAmount: number;
      status: "approved" | "partially_cancelled" | "cancelled";
      cardLabel: string;
      approvedAt: string;
      webhookCount: number;
    };
    idempotencyKey: string;
    cancels: {
      amount: number;
      reason: string;
      createdAt: string;
    }[];
    logs: {
      message: string;
      at: string;
    }[];
  };
};

export type ListPartnerParcelsQuery = {
  q?: string;
};

export type ListPartnerParcelsResponse = {
  parcels: {
    trackingNo: string;
    courierCode: string;
    courierName: string;
    orderNumber: string;
    registeredAt: string;
    currentStep: string;
    delivered: boolean;
    events: {
      title: string;
      location: string;
      at: string;
      done: boolean;
    }[];
  }[];
  total: number;
  truncated: boolean;
};

export type ListPartnerMessagesQuery = {
  channel?: "alimtalk" | "sms" | "ops";
  q?: string;
};

export type ListPartnerMessagesResponse = {
  channel: "alimtalk" | "sms" | "ops";
  messages: {
    id: number;
    channel: "alimtalk" | "sms" | "ops";
    to: string;
    template: string;
    body: string;
    result: "sent" | "failed";
    failureReason: string | null;
    sender: string;
    createdAt: string;
  }[];
  counts: {
    alimtalk: number;
    sms: number;
    ops: number;
  };
  truncated: boolean;
};

export type ListProductReviewsParams = {
  productId: number;
};

export type ListProductReviewsQuery = {
  sort?: "latest" | "rating_desc" | "rating_asc";
  photoOnly?: string;
  offset?: number;
  limit?: number;
};

export type ListProductReviewsResponse = {
  summary: {
    average: number | null;
    count: number;
    photoCount: number;
    distribution: [number, number, number, number, number];
  };
  total: number;
  reviews: ({
    id: number;
    productId: number;
    authorName: string;
    createdAt: string;
    productName: string;
    quantity: number;
    orderNumber: string;
    mine: boolean;
    status: "visible";
    rating: number;
    body: string;
    photos: {
      id: number;
      url: string;
    }[];
    reportedByMe: boolean;
  } | {
    id: number;
    productId: number;
    authorName: string;
    createdAt: string;
    productName: string;
    quantity: number;
    orderNumber: string;
    mine: boolean;
    status: "hidden";
  })[];
};

export type UploadReviewPhotoBody = Blob;

export type UploadReviewPhotoResponse = {
  photo: {
    id: number;
    url: string;
  };
};

export type GetReviewPhotoParams = {
  photoId: number;
};

export type GetReviewPhotoResponse = Blob;

export type CreateReviewBody = {
  orderItemId: number;
  rating: number;
  body: string;
  photoIds?: number[];
};

export type CreateReviewResponse = {
  review: {
    id: number;
    productId: number;
    authorName: string;
    createdAt: string;
    productName: string;
    quantity: number;
    orderNumber: string;
    mine: boolean;
    status: "visible";
    rating: number;
    body: string;
    photos: {
      id: number;
      url: string;
    }[];
    reportedByMe: boolean;
  } | {
    id: number;
    productId: number;
    authorName: string;
    createdAt: string;
    productName: string;
    quantity: number;
    orderNumber: string;
    mine: boolean;
    status: "hidden";
  };
};

export type DeleteReviewParams = {
  reviewId: number;
};

export type ReportReviewParams = {
  reviewId: number;
};

export type ReportReviewBody = {
  reason: "spam" | "abuse" | "privacy" | "unrelated" | "other";
  detail?: string;
};

export type ReportReviewResponse = {
  report: {
    id: number;
    reviewId: number;
    reason: "spam" | "abuse" | "privacy" | "unrelated" | "other";
    createdAt: string;
  };
};

export type ListMyReviewsResponse = {
  writable: {
    orderItemId: number;
    orderId: number;
    orderNumber: string;
    productId: number;
    productName: string;
    imageUrl: string;
    quantity: number;
    deliveredAt: string | null;
    writableUntil: string | null;
    state: "writable" | "written" | "pending" | "expired";
  }[];
  written: ({
    id: number;
    productId: number;
    authorName: string;
    createdAt: string;
    productName: string;
    quantity: number;
    orderNumber: string;
    mine: boolean;
    status: "visible";
    rating: number;
    body: string;
    photos: {
      id: number;
      url: string;
    }[];
    reportedByMe: boolean;
  } | {
    id: number;
    productId: number;
    authorName: string;
    createdAt: string;
    productName: string;
    quantity: number;
    orderNumber: string;
    mine: boolean;
    status: "hidden";
  })[];
};

export type ListOrderReviewsParams = {
  orderId: number;
};

export type ListOrderReviewsResponse = {
  targets: {
    orderItemId: number;
    orderId: number;
    orderNumber: string;
    productId: number;
    productName: string;
    imageUrl: string;
    quantity: number;
    deliveredAt: string | null;
    writableUntil: string | null;
    state: "writable" | "written" | "pending" | "expired";
  }[];
};

export type ListReviewReportsQuery = {
  state?: "pending" | "done";
  page?: number;
};

export type ListReviewReportsResponse = {
  rows: {
    review: {
      id: number;
      status: "visible" | "hidden";
      rating: number;
      body: string;
      authorName: string;
      createdAt: string;
      productName: string;
      quantity: number;
    };
    product: {
      id: number;
      name: string;
      imageUrl: string;
      rating: number | null;
      reviewCount: number;
    };
    reports: {
      count: number;
      reasons: {
        reason: "spam" | "abuse" | "privacy" | "unrelated" | "other";
        count: number;
      }[];
      lastReportedAt: string;
    };
    resolution: {
      outcome: "kept" | "hidden";
      at: string;
      byName: string;
    } | null;
  }[];
  total: number;
  page: number;
  pageSize: number;
  counts: {
    pending: number;
    done: number;
  };
};

export type HideReviewParams = {
  reviewId: number;
};

export type HideReviewResponse = {
  reviewId: number;
  productId: number;
  status: "visible" | "hidden";
  rating: {
    average: number | null;
    count: number;
    photoCount: number;
    distribution: [number, number, number, number, number];
  };
};

export type UnhideReviewParams = {
  reviewId: number;
};

export type UnhideReviewResponse = {
  reviewId: number;
  productId: number;
  status: "visible" | "hidden";
  rating: {
    average: number | null;
    count: number;
    photoCount: number;
    distribution: [number, number, number, number, number];
  };
};

export type KeepReviewParams = {
  reviewId: number;
};

export type KeepReviewResponse = {
  reviewId: number;
  closed: number;
};

export type CreateInquiryBody = {
  idempotencyKey: string;
  category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
  orderId: number | null;
  title: string;
  body: string;
  photoIds?: number[];
};

export type CreateInquiryResponse = {
  inquiry: {
    id: number;
    category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
    status: "new" | "working" | "answered";
    title: string;
    body: string;
    order: {
      id: number;
      orderNumber: string;
    } | null;
    createdAt: string;
    photos: {
      id: number;
      url: string;
    }[];
    answer: {
      body: string;
      agentName: string;
      answeredAt: string;
    } | null;
  };
};

export type UploadInquiryPhotoBody = Blob;

export type UploadInquiryPhotoResponse = {
  photo: {
    id: number;
    url: string;
  };
};

export type DiscardInquiryPhotoParams = {
  photoId: number;
};

export type GetInquiryPhotoParams = {
  photoId: number;
};

export type GetInquiryPhotoResponse = Blob;

export type ListMyInquiriesResponse = {
  inquiries: {
    id: number;
    category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
    status: "new" | "working" | "answered";
    title: string;
    body: string;
    order: {
      id: number;
      orderNumber: string;
    } | null;
    createdAt: string;
    photos: {
      id: number;
      url: string;
    }[];
    answer: {
      body: string;
      agentName: string;
      answeredAt: string;
    } | null;
  }[];
};

export type GetSupportSummaryResponse = {
  newInquiries: number;
  pendingReviewReports: number;
};

export type ListInquiriesQuery = {
  status?: "all" | "new" | "working" | "answered";
  category?: "order_payment" | "delivery" | "return_refund" | "product" | "other";
  assignee?: "all" | "me" | "none";
  q?: string;
  page?: number;
};

export type ListInquiriesResponse = {
  rows: {
    id: number;
    status: "new" | "working" | "answered";
    category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
    title: string;
    customerName: string;
    orderNumber: string | null;
    createdAt: string;
    assigneeName: string | null;
  }[];
  total: number;
  page: number;
  pageSize: number;
  counts: {
    all: number;
    new: number;
    working: number;
    answered: number;
  };
};

export type GetInquiryParams = {
  inquiryId: number;
};

export type GetInquiryResponse = {
  inquiry: {
    id: number;
    status: "new" | "working" | "answered";
    category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
    title: string;
    body: string;
    createdAt: string;
    photos: {
      id: number;
      url: string;
    }[];
    assignee: {
      id: number;
      name: string;
    } | null;
    draftAnswer: string | null;
    answer: {
      body: string;
      agentName: string;
      answeredAt: string;
      templateId: number | null;
      notification: {
        result: "sent" | "failed";
        failureReason: string | null;
        sentAt: string;
      } | null;
    } | null;
  };
  customer: {
    id: number;
    name: string;
    email: string;
    phone: string | null;
    address: string | null;
    joinedAt: string;
    orderCount: number;
    inquiryCount: number;
  };
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    createdAt: string;
    items: {
      productName: string;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    couponDiscount: number;
    pointUsed: number;
    paidAmount: number;
    refundedAmount: number;
  } | null;
  recentOrders: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    total: number;
    createdAt: string;
    firstItemName: string;
    itemCount: number;
  }[];
  payments: {
    id: string;
    status: "approved" | "partially_cancelled" | "cancelled";
    amount: number;
    cancelledAmount: number;
    cardLabel: string;
    approvedAt: string;
    webhookCount: number;
  }[];
  parcels: {
    trackingNo: string;
    courierName: string;
    delivered: boolean;
    lastEvent: {
      title: string;
      at: string;
    } | null;
  }[];
  messages: {
    id: number;
    channel: "alimtalk" | "sms";
    template: string;
    body: string;
    result: "sent" | "failed";
    failureReason: string | null;
    createdAt: string;
  }[];
};

export type AssignInquiryParams = {
  inquiryId: number;
};

export type AssignInquiryResponse = {
  inquiry: {
    id: number;
    status: "new" | "working" | "answered";
    category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
    title: string;
    body: string;
    createdAt: string;
    photos: {
      id: number;
      url: string;
    }[];
    assignee: {
      id: number;
      name: string;
    } | null;
    draftAnswer: string | null;
    answer: {
      body: string;
      agentName: string;
      answeredAt: string;
      templateId: number | null;
      notification: {
        result: "sent" | "failed";
        failureReason: string | null;
        sentAt: string;
      } | null;
    } | null;
  };
  customer: {
    id: number;
    name: string;
    email: string;
    phone: string | null;
    address: string | null;
    joinedAt: string;
    orderCount: number;
    inquiryCount: number;
  };
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    createdAt: string;
    items: {
      productName: string;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    couponDiscount: number;
    pointUsed: number;
    paidAmount: number;
    refundedAmount: number;
  } | null;
  recentOrders: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    total: number;
    createdAt: string;
    firstItemName: string;
    itemCount: number;
  }[];
  payments: {
    id: string;
    status: "approved" | "partially_cancelled" | "cancelled";
    amount: number;
    cancelledAmount: number;
    cardLabel: string;
    approvedAt: string;
    webhookCount: number;
  }[];
  parcels: {
    trackingNo: string;
    courierName: string;
    delivered: boolean;
    lastEvent: {
      title: string;
      at: string;
    } | null;
  }[];
  messages: {
    id: number;
    channel: "alimtalk" | "sms";
    template: string;
    body: string;
    result: "sent" | "failed";
    failureReason: string | null;
    createdAt: string;
  }[];
};

export type SaveInquiryDraftParams = {
  inquiryId: number;
};

export type SaveInquiryDraftBody = {
  body: string;
};

export type SaveInquiryDraftResponse = {
  inquiry: {
    id: number;
    status: "new" | "working" | "answered";
    category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
    title: string;
    body: string;
    createdAt: string;
    photos: {
      id: number;
      url: string;
    }[];
    assignee: {
      id: number;
      name: string;
    } | null;
    draftAnswer: string | null;
    answer: {
      body: string;
      agentName: string;
      answeredAt: string;
      templateId: number | null;
      notification: {
        result: "sent" | "failed";
        failureReason: string | null;
        sentAt: string;
      } | null;
    } | null;
  };
  customer: {
    id: number;
    name: string;
    email: string;
    phone: string | null;
    address: string | null;
    joinedAt: string;
    orderCount: number;
    inquiryCount: number;
  };
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    createdAt: string;
    items: {
      productName: string;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    couponDiscount: number;
    pointUsed: number;
    paidAmount: number;
    refundedAmount: number;
  } | null;
  recentOrders: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    total: number;
    createdAt: string;
    firstItemName: string;
    itemCount: number;
  }[];
  payments: {
    id: string;
    status: "approved" | "partially_cancelled" | "cancelled";
    amount: number;
    cancelledAmount: number;
    cardLabel: string;
    approvedAt: string;
    webhookCount: number;
  }[];
  parcels: {
    trackingNo: string;
    courierName: string;
    delivered: boolean;
    lastEvent: {
      title: string;
      at: string;
    } | null;
  }[];
  messages: {
    id: number;
    channel: "alimtalk" | "sms";
    template: string;
    body: string;
    result: "sent" | "failed";
    failureReason: string | null;
    createdAt: string;
  }[];
};

export type AnswerInquiryParams = {
  inquiryId: number;
};

export type AnswerInquiryBody = {
  body: string;
  templateId: number | null;
};

export type AnswerInquiryResponse = {
  inquiry: {
    id: number;
    status: "new" | "working" | "answered";
    category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
    title: string;
    body: string;
    createdAt: string;
    photos: {
      id: number;
      url: string;
    }[];
    assignee: {
      id: number;
      name: string;
    } | null;
    draftAnswer: string | null;
    answer: {
      body: string;
      agentName: string;
      answeredAt: string;
      templateId: number | null;
      notification: {
        result: "sent" | "failed";
        failureReason: string | null;
        sentAt: string;
      } | null;
    } | null;
  };
  customer: {
    id: number;
    name: string;
    email: string;
    phone: string | null;
    address: string | null;
    joinedAt: string;
    orderCount: number;
    inquiryCount: number;
  };
  order: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    createdAt: string;
    items: {
      productName: string;
      quantity: number;
      lineTotal: number;
    }[];
    subtotal: number;
    shippingFee: number;
    couponDiscount: number;
    pointUsed: number;
    paidAmount: number;
    refundedAmount: number;
  } | null;
  recentOrders: {
    id: number;
    orderNumber: string;
    status: "paid" | "preparing" | "shipping" | "delivered" | "cancelled";
    total: number;
    createdAt: string;
    firstItemName: string;
    itemCount: number;
  }[];
  payments: {
    id: string;
    status: "approved" | "partially_cancelled" | "cancelled";
    amount: number;
    cancelledAmount: number;
    cardLabel: string;
    approvedAt: string;
    webhookCount: number;
  }[];
  parcels: {
    trackingNo: string;
    courierName: string;
    delivered: boolean;
    lastEvent: {
      title: string;
      at: string;
    } | null;
  }[];
  messages: {
    id: number;
    channel: "alimtalk" | "sms";
    template: string;
    body: string;
    result: "sent" | "failed";
    failureReason: string | null;
    createdAt: string;
  }[];
  repeated: boolean;
};

export type ListReplyTemplatesResponse = {
  templates: {
    id: number;
    category: "order_payment" | "delivery" | "return_refund" | "product" | "other";
    title: string;
    body: string;
    usedLast30Days: number;
    updatedAt: string;
  }[];
};

export type ApiErrorResponse = {
  error: {
    code: "VALIDATION_FAILED" | "INVALID_CREDENTIALS" | "UNAUTHENTICATED" | "FORBIDDEN" | "ADMIN_CANNOT_ORDER" | "NOT_FOUND" | "REVIEW_NOT_WRITABLE" | "REVIEW_ALREADY_WRITTEN" | "INSUFFICIENT_STOCK" | "INVALID_STATUS_TRANSITION" | "IDEMPOTENCY_KEY_REUSED" | "ORDER_NOT_CANCELLABLE" | "PAYMENT_NOT_CANCELLABLE" | "INQUIRY_ALREADY_ANSWERED" | "INTERNAL_ERROR";
    message: string;
    fieldErrors?: {
      [key: string]: string[];
    };
    shortages?: {
      productId: number;
      productName: string;
      requested: number;
      available: number;
    }[];
  };
};

/** ENDPOINTS 표와 같은 순서. 없는 부분은 never, 본문 없는 응답은 null이다. */
export interface ApiEndpoints {
  health: {
    method: "GET";
    path: "/api/health";
    access: "public";
    params: never;
    query: never;
    body: never;
    response: HealthResponse;
  };
  login: {
    method: "POST";
    path: "/api/auth/login";
    access: "public";
    params: never;
    query: never;
    body: LoginBody;
    response: LoginResponse;
  };
  logout: {
    method: "POST";
    path: "/api/auth/logout";
    access: "public";
    params: never;
    query: never;
    body: never;
    response: null;
  };
  me: {
    method: "GET";
    path: "/api/auth/me";
    access: "user";
    params: never;
    query: never;
    body: never;
    response: MeResponse;
  };
  listCategories: {
    method: "GET";
    path: "/api/categories";
    access: "public";
    params: never;
    query: never;
    body: never;
    response: ListCategoriesResponse;
  };
  searchProducts: {
    method: "GET";
    path: "/api/products";
    access: "public";
    params: never;
    query: SearchProductsQuery;
    body: never;
    response: SearchProductsResponse;
  };
  suggestProducts: {
    method: "GET";
    path: "/api/products/suggest";
    access: "public";
    params: never;
    query: SuggestProductsQuery;
    body: never;
    response: SuggestProductsResponse;
  };
  getProduct: {
    method: "GET";
    path: "/api/products/:productId";
    access: "public";
    params: GetProductParams;
    query: never;
    body: never;
    response: GetProductResponse;
  };
  listEvents: {
    method: "GET";
    path: "/api/events";
    access: "public";
    params: never;
    query: never;
    body: never;
    response: ListEventsResponse;
  };
  getEvent: {
    method: "GET";
    path: "/api/events/:slug";
    access: "public";
    params: GetEventParams;
    query: never;
    body: never;
    response: GetEventResponse;
  };
  getShippingPolicy: {
    method: "GET";
    path: "/api/shipping-policy";
    access: "public";
    params: never;
    query: never;
    body: never;
    response: GetShippingPolicyResponse;
  };
  quoteOrder: {
    method: "POST";
    path: "/api/orders/quote";
    access: "public";
    params: never;
    query: never;
    body: QuoteOrderBody;
    response: QuoteOrderResponse;
  };
  createOrder: {
    method: "POST";
    path: "/api/orders";
    access: "customer";
    created: "first";
    params: never;
    query: never;
    body: CreateOrderBody;
    response: CreateOrderResponse;
  };
  listMyOrders: {
    method: "GET";
    path: "/api/orders";
    access: "customer";
    params: never;
    query: ListMyOrdersQuery;
    body: never;
    response: ListMyOrdersResponse;
  };
  getMyOrder: {
    method: "GET";
    path: "/api/orders/:orderId";
    access: "customer";
    params: GetMyOrderParams;
    query: never;
    body: never;
    response: GetMyOrderResponse;
  };
  cancelOrder: {
    method: "POST";
    path: "/api/orders/:orderId/cancel";
    access: "customer";
    params: CancelOrderParams;
    query: never;
    body: CancelOrderBody;
    response: CancelOrderResponse;
  };
  listAdminOrders: {
    method: "GET";
    path: "/api/admin/orders";
    access: "admin";
    params: never;
    query: never;
    body: never;
    response: ListAdminOrdersResponse;
  };
  getAdminOrder: {
    method: "GET";
    path: "/api/admin/orders/:orderId";
    access: "admin";
    params: GetAdminOrderParams;
    query: never;
    body: never;
    response: GetAdminOrderResponse;
  };
  changeOrderStatus: {
    method: "POST";
    path: "/api/admin/orders/:orderId/status";
    access: "admin";
    params: ChangeOrderStatusParams;
    query: never;
    body: ChangeOrderStatusBody;
    response: ChangeOrderStatusResponse;
  };
  listInventory: {
    method: "GET";
    path: "/api/admin/inventory";
    access: "admin";
    params: never;
    query: never;
    body: never;
    response: ListInventoryResponse;
  };
  listInventoryMovements: {
    method: "GET";
    path: "/api/admin/inventory/:productId/movements";
    access: "admin";
    params: ListInventoryMovementsParams;
    query: never;
    body: never;
    response: ListInventoryMovementsResponse;
  };
  registerInbound: {
    method: "POST";
    path: "/api/admin/inventory/:productId/inbound";
    access: "admin";
    created: "first";
    params: RegisterInboundParams;
    query: never;
    body: RegisterInboundBody;
    response: RegisterInboundResponse;
  };
  listPartnerPayments: {
    method: "GET";
    path: "/_partners/api/payments";
    access: "dev";
    params: never;
    query: ListPartnerPaymentsQuery;
    body: never;
    response: ListPartnerPaymentsResponse;
  };
  getPartnerPayment: {
    method: "GET";
    path: "/_partners/api/payments/:paymentId";
    access: "dev";
    params: GetPartnerPaymentParams;
    query: never;
    body: never;
    response: GetPartnerPaymentResponse;
  };
  cancelPartnerPayment: {
    method: "POST";
    path: "/_partners/api/payments/:paymentId/cancel";
    access: "dev";
    params: CancelPartnerPaymentParams;
    query: never;
    body: never;
    response: CancelPartnerPaymentResponse;
  };
  resendPartnerWebhook: {
    method: "POST";
    path: "/_partners/api/payments/:paymentId/webhook/resend";
    access: "dev";
    params: ResendPartnerWebhookParams;
    query: never;
    body: never;
    response: ResendPartnerWebhookResponse;
  };
  listPartnerParcels: {
    method: "GET";
    path: "/_partners/api/parcels";
    access: "dev";
    params: never;
    query: ListPartnerParcelsQuery;
    body: never;
    response: ListPartnerParcelsResponse;
  };
  listPartnerMessages: {
    method: "GET";
    path: "/_partners/api/messages";
    access: "dev";
    params: never;
    query: ListPartnerMessagesQuery;
    body: never;
    response: ListPartnerMessagesResponse;
  };
  listProductReviews: {
    method: "GET";
    path: "/api/products/:productId/reviews";
    access: "public";
    params: ListProductReviewsParams;
    query: ListProductReviewsQuery;
    body: never;
    response: ListProductReviewsResponse;
  };
  uploadReviewPhoto: {
    method: "POST";
    path: "/api/review-photos";
    access: "customer";
    created: "always";
    params: never;
    query: never;
    body: UploadReviewPhotoBody;
    response: UploadReviewPhotoResponse;
  };
  getReviewPhoto: {
    method: "GET";
    path: "/api/review-photos/:photoId";
    access: "public";
    params: GetReviewPhotoParams;
    query: never;
    body: never;
    response: GetReviewPhotoResponse;
  };
  createReview: {
    method: "POST";
    path: "/api/reviews";
    access: "customer";
    created: "first";
    params: never;
    query: never;
    body: CreateReviewBody;
    response: CreateReviewResponse;
  };
  deleteReview: {
    method: "DELETE";
    path: "/api/reviews/:reviewId";
    access: "customer";
    params: DeleteReviewParams;
    query: never;
    body: never;
    response: null;
  };
  reportReview: {
    method: "POST";
    path: "/api/reviews/:reviewId/reports";
    access: "customer";
    created: "first";
    params: ReportReviewParams;
    query: never;
    body: ReportReviewBody;
    response: ReportReviewResponse;
  };
  listMyReviews: {
    method: "GET";
    path: "/api/my/reviews";
    access: "customer";
    params: never;
    query: never;
    body: never;
    response: ListMyReviewsResponse;
  };
  listOrderReviews: {
    method: "GET";
    path: "/api/orders/:orderId/reviews";
    access: "customer";
    params: ListOrderReviewsParams;
    query: never;
    body: never;
    response: ListOrderReviewsResponse;
  };
  listReviewReports: {
    method: "GET";
    path: "/api/admin/reviews/reports";
    access: "staff";
    params: never;
    query: ListReviewReportsQuery;
    body: never;
    response: ListReviewReportsResponse;
  };
  hideReview: {
    method: "POST";
    path: "/api/admin/reviews/:reviewId/hide";
    access: "staff";
    params: HideReviewParams;
    query: never;
    body: never;
    response: HideReviewResponse;
  };
  unhideReview: {
    method: "POST";
    path: "/api/admin/reviews/:reviewId/unhide";
    access: "staff";
    params: UnhideReviewParams;
    query: never;
    body: never;
    response: UnhideReviewResponse;
  };
  keepReview: {
    method: "POST";
    path: "/api/admin/reviews/:reviewId/keep";
    access: "staff";
    params: KeepReviewParams;
    query: never;
    body: never;
    response: KeepReviewResponse;
  };
  createInquiry: {
    method: "POST";
    path: "/api/my/inquiries";
    access: "customer";
    created: "first";
    params: never;
    query: never;
    body: CreateInquiryBody;
    response: CreateInquiryResponse;
  };
  uploadInquiryPhoto: {
    method: "POST";
    path: "/api/my/inquiry-photos";
    access: "customer";
    created: "always";
    params: never;
    query: never;
    body: UploadInquiryPhotoBody;
    response: UploadInquiryPhotoResponse;
  };
  discardInquiryPhoto: {
    method: "DELETE";
    path: "/api/inquiry-photos/:photoId";
    access: "customer";
    params: DiscardInquiryPhotoParams;
    query: never;
    body: never;
    response: null;
  };
  getInquiryPhoto: {
    method: "GET";
    path: "/api/inquiry-photos/:photoId";
    access: "user";
    params: GetInquiryPhotoParams;
    query: never;
    body: never;
    response: GetInquiryPhotoResponse;
  };
  listMyInquiries: {
    method: "GET";
    path: "/api/my/inquiries";
    access: "customer";
    params: never;
    query: never;
    body: never;
    response: ListMyInquiriesResponse;
  };
  getSupportSummary: {
    method: "GET";
    path: "/api/support/summary";
    access: "staff";
    params: never;
    query: never;
    body: never;
    response: GetSupportSummaryResponse;
  };
  listInquiries: {
    method: "GET";
    path: "/api/support/inquiries";
    access: "staff";
    params: never;
    query: ListInquiriesQuery;
    body: never;
    response: ListInquiriesResponse;
  };
  getInquiry: {
    method: "GET";
    path: "/api/support/inquiries/:inquiryId";
    access: "staff";
    params: GetInquiryParams;
    query: never;
    body: never;
    response: GetInquiryResponse;
  };
  assignInquiry: {
    method: "POST";
    path: "/api/support/inquiries/:inquiryId/assign";
    access: "staff";
    params: AssignInquiryParams;
    query: never;
    body: never;
    response: AssignInquiryResponse;
  };
  saveInquiryDraft: {
    method: "POST";
    path: "/api/support/inquiries/:inquiryId/draft";
    access: "staff";
    params: SaveInquiryDraftParams;
    query: never;
    body: SaveInquiryDraftBody;
    response: SaveInquiryDraftResponse;
  };
  answerInquiry: {
    method: "POST";
    path: "/api/support/inquiries/:inquiryId/answer";
    access: "staff";
    params: AnswerInquiryParams;
    query: never;
    body: AnswerInquiryBody;
    response: AnswerInquiryResponse;
  };
  listReplyTemplates: {
    method: "GET";
    path: "/api/support/templates";
    access: "staff";
    params: never;
    query: never;
    body: never;
    response: ListReplyTemplatesResponse;
  };
}
