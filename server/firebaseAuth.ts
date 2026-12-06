import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

function loadProjectId(): string {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
    if (raw.projectId && raw.projectId !== 'remixed-project-id') {
      return raw.projectId;
    }
  }
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID;
  }
  throw new Error('Firebase projectId is not configured.');
}

function getAdminAuth() {
  const projectId = loadProjectId();
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

/**
 * Verifies Firebase ID tokens on all protected Express API routes.
 * Uses verifyIdToken(token) without revocation checks so it operates
 * reliably with zero IAM requirements on Starter Tier and standard projects alike.
 */
export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      code: 'UNAUTHORIZED',
      message: 'Authentication required. Missing Bearer token.',
    });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({
      code: 'UNAUTHORIZED',
      message: 'Authentication token is empty.',
    });
    return;
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email address before using AI or document services.',
      });
      return;
    }

    req.user = {
      uid: decoded.uid,
      email: decoded.email ?? '',
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === 'string' ? decoded.name : (decoded.email?.split('@')[0] ?? 'User'),
    };
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid token';
    res.status(401).json({
      code: 'INVALID_TOKEN',
      message: 'Session expired or invalid authentication token. Please sign in again.',
      details: process.env.NODE_ENV === 'development' ? message : undefined,
    });
  }
}
