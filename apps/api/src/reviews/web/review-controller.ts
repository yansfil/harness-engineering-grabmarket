import {
  CreateReviewRequestSchema,
  ProductReviewsQuerySchema,
  ReportReviewRequestSchema,
  ReviewOrderParamsSchema,
  ReviewParamsSchema,
  ReviewPhotoParamsSchema,
  ReviewProductParamsSchema,
  ReviewReportQueueQuerySchema,
  ROUTES,
  buildPath,
} from "@grabmarket/contracts";
import type { Router } from "express";
import type { Controller } from "../../shared/web/controller.ts";
import { parsePhotoBody, photoBodyParser } from "../../shared/web/photo-upload.ts";
import { findUser, requireCustomer, requireStaff } from "../../shared/web/session.ts";
import type { ReviewService } from "../application/review-service.ts";
import { toKeepDto, toMyReviewsDto, toOrderReviewsDto, toProductReviewsDto, toReportDto, toReportQueueDto, toReviewResponse, toVisibilityDto } from "./review-mapper.ts";

export class ReviewController implements Controller {
  readonly #reviews: ReviewService;

  constructor(reviews: ReviewService) {
    this.#reviews = reviews;
  }

  register(router: Router): void {
    router.get(ROUTES.productReviews, (req, res) => {
      const { productId } = ReviewProductParamsSchema.parse(req.params);
      const filter = ProductReviewsQuerySchema.parse(req.query);
      res.json(toProductReviewsDto(this.#reviews.productReviews(findUser(res) ?? null, productId, filter)));
    });

    router.post(ROUTES.reviewPhotos, photoBodyParser, (req, res) => {
      const customer = requireCustomer(res);
      const id = this.#reviews.uploadPhoto(customer, parsePhotoBody(req.body));
      res.status(201).json({ photo: { id, url: buildPath(ROUTES.reviewPhoto, { photoId: id }) } });
    });

    router.get(ROUTES.reviewPhoto, (req, res) => {
      const { photoId } = ReviewPhotoParamsSchema.parse(req.params);
      const photo = this.#reviews.photo(findUser(res) ?? null, photoId);
      res.type(photo.contentType).set("Cache-Control", "private, max-age=3600").send(Buffer.from(photo.data));
    });

    router.post(ROUTES.reviews, (req, res) => {
      const customer = requireCustomer(res);
      const body = CreateReviewRequestSchema.parse(req.body);
      const result = this.#reviews.write(customer, body);
      res.status(result.created ? 201 : 200).json(toReviewResponse(result.review));
    });

    router.delete(ROUTES.review, (req, res) => {
      const customer = requireCustomer(res);
      const { reviewId } = ReviewParamsSchema.parse(req.params);
      this.#reviews.remove(customer, reviewId);
      res.status(204).end();
    });

    router.post(ROUTES.reviewReports, (req, res) => {
      const customer = requireCustomer(res);
      const { reviewId } = ReviewParamsSchema.parse(req.params);
      const body = ReportReviewRequestSchema.parse(req.body);
      const result = this.#reviews.report(customer, reviewId, body.reason, body.detail);
      res.status(result.created ? 201 : 200).json(toReportDto(result.report));
    });

    router.get(ROUTES.myReviews, (_req, res) => {
      const customer = requireCustomer(res);
      res.json(toMyReviewsDto(this.#reviews.myReviews(customer)));
    });

    router.get(ROUTES.orderReviews, (req, res) => {
      const customer = requireCustomer(res);
      const { orderId } = ReviewOrderParamsSchema.parse(req.params);
      res.json(toOrderReviewsDto(this.#reviews.orderTargets(customer, orderId)));
    });

    router.get(ROUTES.adminReviewReports, (req, res) => {
      requireStaff(res);
      const { state, page } = ReviewReportQueueQuerySchema.parse(req.query);
      res.json(toReportQueueDto(this.#reviews.reportQueue(state, page)));
    });

    router.post(ROUTES.adminReviewKeep, (req, res) => {
      const staff = requireStaff(res);
      const { reviewId } = ReviewParamsSchema.parse(req.params);
      res.json(toKeepDto(this.#reviews.keep(staff, reviewId)));
    });

    router.post(ROUTES.adminReviewHide, (req, res) => {
      const staff = requireStaff(res);
      const { reviewId } = ReviewParamsSchema.parse(req.params);
      res.json(toVisibilityDto(this.#reviews.setVisibility(staff, reviewId, "hidden")));
    });

    router.post(ROUTES.adminReviewUnhide, (req, res) => {
      const staff = requireStaff(res);
      const { reviewId } = ReviewParamsSchema.parse(req.params);
      res.json(toVisibilityDto(this.#reviews.setVisibility(staff, reviewId, "visible")));
    });
  }
}
