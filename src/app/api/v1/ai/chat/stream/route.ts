import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { AIOrchestratorService } from '@/services/ai-orchestrator-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { AppError } from '@/lib/errors/app-error';
import { AIStreamEventType } from '@/types/enums';
import type { AIStreamEvent } from '@/types/ai';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    await connectToDatabase();

    const encoder = new TextEncoder();
    const abortController = new AbortController();

    request.signal.addEventListener(
      'abort',
      () => {
        abortController.abort();
      },
      { once: true }
    );

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const sendEvent = (event: AIStreamEvent) => {
          try {
            const line = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
            controller.enqueue(encoder.encode(line));
          } catch {
            // Stream already closed by client
          }
        };

        try {
          await AIOrchestratorService.chatStream(
            user._id,
            body,
            sendEvent,
            {},
            abortController.signal
          );
        } catch (err) {
          const code = err instanceof AppError ? err.name : 'AI_STREAM_ERROR';
          const message =
            err instanceof Error ? err.message : 'An unexpected streaming error occurred.';
          sendEvent({
            type: AIStreamEventType.ERROR,
            code,
            message,
          });
        } finally {
          try {
            controller.close();
          } catch {
            // Already closed
          }
        }
      },
      cancel() {
        abortController.abort();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
