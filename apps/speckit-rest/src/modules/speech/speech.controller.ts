import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError } from "../../common/errors.js";
import { httpResponse, type HttpResponse } from "../../common/http-response.js";
import { withValidationCode } from "../../common/zod-validation.pipe.js";
import { SpeechService, type PlaybackLeaseResponse, type PlaybackReleaseResponse, type SpeechCapabilitiesResponse } from "./speech.service.js";
import {
  SPEECH_MAX_REQUEST_CHARS,
  SPEECH_MAX_SPEED,
  SPEECH_MIN_SPEED,
  SPEECH_PLAYBACK_ID_RE,
  SPEECH_SAMPLE_RATE,
} from "./speech.runtime.js";

// The service enforces the character limit with the dedicated `speech_text_too_long` code.
const synthesizeBodySchema = withValidationCode(
  z.strictObject({
    text: z
      .string({ error: '"text" must be a string' })
      .trim()
      .min(1, '"text" is required')
      .max(SPEECH_MAX_REQUEST_CHARS * 10, '"text" is too large'),
    voice: z
      .string({ error: '"voice" must be a string' })
      .trim()
      .min(1, '"voice" is required')
      .max(32, '"voice" is too long')
      .optional(),
    speed: z
      .number({ error: '"speed" must be a number' })
      .finite()
      .min(SPEECH_MIN_SPEED, `"speed" must be between ${SPEECH_MIN_SPEED} and ${SPEECH_MAX_SPEED}`)
      .max(SPEECH_MAX_SPEED, `"speed" must be between ${SPEECH_MIN_SPEED} and ${SPEECH_MAX_SPEED}`)
      .optional(),
  }),
  "invalid_request",
);

type SynthesizeBody = z.infer<typeof synthesizeBodySchema>;

@Controller("v1/speech")
export class SpeechController {
  constructor(@Inject(SpeechService) private readonly speech: SpeechService) {}

  @Get("capabilities")
  capabilities(): Promise<SpeechCapabilitiesResponse> {
    return this.speech.getCapabilities();
  }

  @Post("playback")
  @HttpCode(201)
  acquirePlayback(): PlaybackLeaseResponse {
    return this.speech.acquirePlayback();
  }

  @Post("playback/:id/renew")
  @HttpCode(200)
  renewPlayback(@Param("id") id: string): PlaybackLeaseResponse {
    return this.speech.renewPlayback(id);
  }

  @Post("playback/:id/release")
  @HttpCode(200)
  releasePlayback(@Param("id") id: string): PlaybackReleaseResponse {
    return this.speech.releasePlayback(id);
  }

  @Post("synthesize")
  async synthesize(
    @Headers("x-speech-playback-id") playbackId: string | undefined,
    @Body({ schema: synthesizeBodySchema }) body: SynthesizeBody,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<HttpResponse<Buffer>> {
    const id = typeof playbackId === "string" ? playbackId : "";
    if (!SPEECH_PLAYBACK_ID_RE.test(id)) {
      throw new ApiError(400, "invalid_request", "x-speech-playback-id header must be a 32-character hex id", {
        guidance: "Start read-aloud from the response control again.",
      });
    }
    const controller = new AbortController();
    const onAborted = () => controller.abort();
    const onClose = () => {
      if (!reply.raw.writableEnded) controller.abort();
    };
    req.raw?.once?.("aborted", onAborted);
    reply.raw?.once?.("close", onClose);
    try {
      const audio = await this.speech.synthesize(id, body.text, {
        signal: controller.signal,
        ...(body.voice !== undefined ? { voice: body.voice } : {}),
        ...(body.speed !== undefined ? { speed: body.speed } : {}),
      });
      const pcmBytes = Buffer.from(audio.pcm.buffer, audio.pcm.byteOffset, audio.pcm.byteLength);
      const sampleRate = audio.sampleRate || SPEECH_SAMPLE_RATE;
      return httpResponse(pcmBytes, 200, {
        "Content-Type": `audio/L16; rate=${sampleRate}; channels=1`,
        "Content-Length": String(pcmBytes.byteLength),
        "Cache-Control": "no-store",
      });
    } finally {
      req.raw?.removeListener?.("aborted", onAborted);
      reply.raw?.removeListener?.("close", onClose);
    }
  }
}
