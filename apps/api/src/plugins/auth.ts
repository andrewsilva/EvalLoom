import {
  UnauthorizedError,
  type AuthenticatedProjectContext,
  type ProjectService,
} from '@evalloom/core';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    authContext?: AuthenticatedProjectContext;
  }
}

export function extractRawApiKey(request: FastifyRequest): string | null {
  const authorization = request.headers.authorization;
  if (typeof authorization === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  const headerKey = request.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim().length > 0) {
    return headerKey.trim();
  }

  return null;
}

export function createApiKeyAuthPreHandler(projectService: ProjectService): preHandlerHookHandler {
  return async (request) => {
    const rawKey = extractRawApiKey(request);
    if (!rawKey) {
      throw new UnauthorizedError('Missing API key');
    }

    request.authContext = await projectService.authenticateApiKey(rawKey);
  };
}

export function getAuthContextOrThrow(request: FastifyRequest): AuthenticatedProjectContext {
  if (!request.authContext) {
    throw new UnauthorizedError('Missing authentication context');
  }
  return request.authContext;
}
