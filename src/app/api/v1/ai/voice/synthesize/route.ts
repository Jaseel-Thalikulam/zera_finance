import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { AIProviderType } from '@/types/enums';
import { VoiceService } from '@/modules/ai/voice/voice-service';

const SynthesizeSchema = z
  .object({
    messageId: z.string().trim().min(1).max(64).optional(),
    text: z.string().trim().min(1).max(4000).optional(),
    provider: z.nativeEnum(AIProviderType).optional(),
    model: z.string().trim().min(1).max(100).optional(),
    voice: z.string().trim().min(1).max(40).optional(),
    language: z.string().trim().min(2).max(16).optional(),
  })
  .refine((d) => Boolean(d.messageId || d.text), {
    message: 'Either messageId or text is required.',
  });

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const rawBody = await request.json().catch(() => null);
    const parsed = SynthesizeSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message || 'Invalid synthesis request.');
    }

    const result = await VoiceService.synthesizeSpeech(
      {
        userId: user._id,
        messageId: parsed.data.messageId,
        text: parsed.data.text,
        provider: parsed.data.provider,
        model: parsed.data.model,
        voice: parsed.data.voice,
        language: parsed.data.language,
      },
      { signal: request.signal }
    );

    return new NextResponse(new Uint8Array(result.audioBuffer), {
      status: 200,
      headers: {
        'Content-Type': result.mimeType,
        'Content-Length': String(result.audioBuffer.length),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Voice-Provider': result.provider,
        'X-Voice-Model': result.model,
      },
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
