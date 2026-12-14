import {
  AnswerInquiryRequestSchema,
  CreateInquiryRequestSchema,
  InboxQuerySchema,
  InquiryParamsSchema,
  InquiryPhotoParamsSchema,
  ROUTES,
  SaveDraftRequestSchema,
  buildPath,
} from "@grabmarket/contracts";
import type { Router } from "express";
import type { Controller } from "../../shared/web/controller.ts";
import { parsePhotoBody, photoBodyParser } from "../../shared/web/photo-upload.ts";
import { requireCustomer, requireStaff, requireUser } from "../../shared/web/session.ts";
import type { SupportService } from "../application/support-service.ts";
import { toAnswerDto, toDetailDto, toInboxDto, toMyInquiryDto, toTemplatesDto } from "./support-mapper.ts";

/** 상담원 머리 메뉴의 숫자 중 리뷰 신고 처리 대기 수. 리뷰 모듈이 센다. */
export interface PendingReportCounter {
  pendingReportCount(): number;
}

export class SupportController implements Controller {
  readonly #support: SupportService;
  readonly #reports: PendingReportCounter;

  constructor(support: SupportService, reports: PendingReportCounter) {
    this.#support = support;
    this.#reports = reports;
  }

  register(router: Router): void {
    router.post(ROUTES.myInquiries, (req, res) => {
      const customer = requireCustomer(res);
      const body = CreateInquiryRequestSchema.parse(req.body);
      const result = this.#support.ask(customer, body);
      res.status(result.created ? 201 : 200).json({ inquiry: toMyInquiryDto(result.inquiry) });
    });

    router.post(ROUTES.myInquiryPhotos, photoBodyParser, (req, res) => {
      const customer = requireCustomer(res);
      const id = this.#support.uploadPhoto(customer, parsePhotoBody(req.body));
      res.status(201).json({ photo: { id, url: buildPath(ROUTES.inquiryPhoto, { photoId: id }) } });
    });

    router.delete(ROUTES.inquiryPhoto, (req, res) => {
      const customer = requireCustomer(res);
      const { photoId } = InquiryPhotoParamsSchema.parse(req.params);
      this.#support.discardPhoto(customer, photoId);
      res.status(204).end();
    });

    // 세션마다 권한이 다르므로 브라우저가 사진을 다른 로그인에 다시 쓰지 않게 한다.
    router.get(ROUTES.inquiryPhoto, (req, res) => {
      const viewer = requireUser(res);
      const { photoId } = InquiryPhotoParamsSchema.parse(req.params);
      const photo = this.#support.photo(viewer, photoId);
      res.type(photo.contentType).set("Cache-Control", "no-store").send(Buffer.from(photo.data));
    });

    router.get(ROUTES.myInquiries, (_req, res) => {
      const customer = requireCustomer(res);
      res.json({ inquiries: this.#support.myInquiries(customer).map(toMyInquiryDto) });
    });

    router.get(ROUTES.supportSummary, (_req, res) => {
      requireStaff(res);
      res.json({ newInquiries: this.#support.summary().newInquiries, pendingReviewReports: this.#reports.pendingReportCount() });
    });

    router.get(ROUTES.supportInquiries, (req, res) => {
      const staff = requireStaff(res);
      const query = InboxQuerySchema.parse(req.query);
      const page = this.#support.inbox(staff, {
        status: query.status === "all" ? null : query.status,
        category: query.category ?? null,
        assignee: query.assignee,
        text: query.q ?? null,
        page: query.page,
      });
      res.json(toInboxDto(page));
    });

    router.get(ROUTES.supportInquiry, (req, res) => {
      requireStaff(res);
      const { inquiryId } = InquiryParamsSchema.parse(req.params);
      res.json(toDetailDto(this.#support.detail(inquiryId)));
    });

    router.post(ROUTES.supportInquiryAssign, (req, res) => {
      const staff = requireStaff(res);
      const { inquiryId } = InquiryParamsSchema.parse(req.params);
      res.json(toDetailDto(this.#support.assign(staff, inquiryId)));
    });

    router.post(ROUTES.supportInquiryDraft, (req, res) => {
      const staff = requireStaff(res);
      const { inquiryId } = InquiryParamsSchema.parse(req.params);
      const { body } = SaveDraftRequestSchema.parse(req.body);
      res.json(toDetailDto(this.#support.saveDraft(staff, inquiryId, body)));
    });

    router.post(ROUTES.supportInquiryAnswer, (req, res) => {
      const staff = requireStaff(res);
      const { inquiryId } = InquiryParamsSchema.parse(req.params);
      const body = AnswerInquiryRequestSchema.parse(req.body);
      res.json(toAnswerDto(this.#support.answer(staff, inquiryId, body)));
    });

    router.get(ROUTES.supportTemplates, (_req, res) => {
      requireStaff(res);
      res.json(toTemplatesDto(this.#support.templates()));
    });
  }
}
