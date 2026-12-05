/**
 * WealthOS - Typed Allowlisted AI Tool Registry
 * Enforces strict tool allowlisting, Zod input/output validation, backend userId injection,
 * and execution timeouts. Never allows raw database or arbitrary query execution.
 */

import { z } from 'zod';
import { AI_LIMITS } from '@/lib/constants/ai';
import {
  BadRequestError,
  ForbiddenError,
  ServiceUnavailableError,
  ValidationError,
} from '@/lib/errors/app-error';
import { AIProviderToolSpec } from '../providers/ai-provider.interface';

export interface AIToolDefinition<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput>;
  outputSchema: z.ZodType<TOutput>;
  parametersJsonSchema: Record<string, unknown>;
  isReadOnly: boolean;
  requiredPermission: 'READ_FINANCIALS' | 'WRITE_PLANNING';
  requiresAudit: boolean;
  execute: (userId: string, input: TInput) => Promise<TOutput>;
}

export class AIToolRegistry {
  private readonly tools = new Map<string, AIToolDefinition<unknown, unknown>>();

  public register<TInput, TOutput>(tool: AIToolDefinition<TInput, TOutput>): void {
    this.tools.set(tool.name, tool as AIToolDefinition<unknown, unknown>);
  }

  public has(toolName: string): boolean {
    return this.tools.has(toolName);
  }

  public listToolNames(): string[] {
    return Array.from(this.tools.keys());
  }

  public getToolSpecs(): AIProviderToolSpec[] {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      parametersJsonSchema: t.parametersJsonSchema,
    }));
  }

  public async executeTool(
    authenticatedUserId: string,
    toolName: string,
    rawArguments: Record<string, unknown>
  ): Promise<{ isReadOnly: boolean; requiresAudit: boolean; output: Record<string, unknown> }> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new BadRequestError(`Unknown or disallowed AI tool: "${toolName}".`);
    }

    if (!tool.isReadOnly) {
      throw new ForbiddenError(`AI tool "${toolName}" is not marked read-only.`);
    }

    // Strip any client/AI-supplied user/owner IDs; authenticatedUserId is always injected by backend
    const sanitizedArgs: Record<string, unknown> = { ...(rawArguments || {}) };
    delete sanitizedArgs.userId;
    delete sanitizedArgs.user_id;
    delete sanitizedArgs.ownerId;
    delete sanitizedArgs.authenticatedUserId;

    const parsedInput = tool.inputSchema.safeParse(sanitizedArgs);
    if (!parsedInput.success) {
      throw new ValidationError(
        `Invalid input for AI tool "${toolName}".`,
        parsedInput.error.flatten()
      );
    }

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new ServiceUnavailableError(`AI tool "${toolName}" timed out.`));
      }, AI_LIMITS.TOOL_EXECUTION_TIMEOUT_MS);
    });

    let rawOutput: unknown;
    try {
      rawOutput = await Promise.race([
        tool.execute(authenticatedUserId, parsedInput.data),
        timeoutPromise,
      ]);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }

    const parsedOutput = tool.outputSchema.safeParse(rawOutput);
    if (!parsedOutput.success) {
      throw new BadRequestError(
        `AI tool "${toolName}" produced an invalid output structure.`
      );
    }

    const serializedSize = JSON.stringify(parsedOutput.data).length;
    if (serializedSize > AI_LIMITS.MAX_TOOL_OUTPUT_CHARS) {
      throw new BadRequestError(
        `AI tool "${toolName}" output exceeded maximum allowed size (${AI_LIMITS.MAX_TOOL_OUTPUT_CHARS} chars).`
      );
    }

    return {
      isReadOnly: tool.isReadOnly,
      requiresAudit: tool.requiresAudit,
      output: parsedOutput.data as Record<string, unknown>,
    };
  }
}
