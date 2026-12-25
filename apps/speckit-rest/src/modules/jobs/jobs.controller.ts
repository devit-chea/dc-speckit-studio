import { Controller, Delete, Get, Inject, Param, Query, Sse, type MessageEvent } from "@nestjs/common";
import { Observable } from "rxjs";
import { ApiError } from "../../common/errors.js";
import { httpResponse } from "../../common/http-response.js";
import { JobStore } from "./job-store.service.js";

@Controller("v1/jobs")
export class JobsController {
  constructor(@Inject(JobStore) private readonly jobs: JobStore) {}

  @Get()
  list(@Query("limit") limitParam?: string) {
    const limit = Math.min(Math.max(Number(limitParam) || 50, 1), 200);
    return { ok: true, jobs: this.jobs.list(limit) };
  }

  @Get(":id")
  get(@Param("id") id: string) {
    const job = this.jobs.get(id);
    if (!job) {
      throw new ApiError(404, "not_found", "Unknown job");
    }
    return { ok: true, job };
  }

  @Delete(":id")
  cancel(@Param("id") id: string) {
    const job = this.jobs.get(id, false);
    if (!job) {
      throw new ApiError(404, "not_found", "Unknown job");
    }
    const requested = this.jobs.cancel(id);
    return httpResponse({ ok: true, cancelled: requested, job }, requested ? 202 : 200);
  }

  @Sse(":id/events")
  events(@Param("id") id: string): Observable<MessageEvent> {
    const job = this.jobs.get(id);
    if (!job) {
      throw new ApiError(404, "not_found", "Unknown job");
    }

    return new Observable<MessageEvent>((subscriber) => {
      subscriber.next({ type: "status", data: { ...job, log: undefined } });
      if (job.log) {
        subscriber.next({ type: "log", data: { stream: "stdout", text: job.log, replay: true } });
      }
      if (this.jobs.isFinished(id)) {
        subscriber.next({ type: "done", data: { ...this.jobs.get(id, false) } });
        subscriber.complete();
        return;
      }

      const ping = setInterval(() => subscriber.next({ comment: "ping" }), 15_000);
      ping.unref();

      const unsubscribe = this.jobs.subscribe(id, {
        log: (e) => subscriber.next({ type: "log", data: e }),
        status: (v) => subscriber.next({ type: "status", data: v }),
        done: (v) => {
          subscriber.next({ type: "done", data: v });
          subscriber.complete();
        },
      });

      return () => {
        clearInterval(ping);
        unsubscribe?.();
      };
    });
  }
}
