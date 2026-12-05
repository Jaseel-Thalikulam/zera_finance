import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { AIProviderType } from '@/types/enums';
import { VoiceService } from '@/modules/ai/voice/voice-service';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const formData = await request.formData();
    const audio = formData.get('audio');
    if (!audio || !(audio instanceof Blob)) {
      throw new BadRequestError('A valid audio recording is required.');
    }

    const rawDuration = formData.get('durationSeconds');
    const durationSeconds =
      typeof rawDuration === 'string' && rawDuration.trim() !== ''
        ? Number(rawDuration)
        : undefined;

    const rawProvider = formData.get('provider');
    const provider =
      typeof rawProvider === 'string' && rawProvider.trim()
        ? (rawProvider.trim().toUpperCase() as AIProviderType)
        : undefined;

    const rawModel = formData.get('model');
    const model = typeof rawModel === 'string' && rawModel.trim() ? rawModel.trim() : undefined;

    const rawLanguage = formData.get('language');
    const language =
      typeof rawLanguage === 'string' && rawLanguage.trim() ? rawLanguage.trim() : undefined;

    const fileName = (audio as { name?: string }).name || 'recording.webm';
    const mimeType = audio.type || 'audio/webm';
    const buffer = Buffer.from(await audio.arrayBuffer());

    const result = await VoiceService.transcribeAudio(
      {
        userId: user._id,
        audioBuffer: buffer,
        mimeType,
        fileName,
        durationSeconds,
        provider,
        model,
        language,
      },
      { signal: request.signal }
    );

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
