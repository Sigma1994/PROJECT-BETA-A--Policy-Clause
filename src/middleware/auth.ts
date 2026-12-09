import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.js';

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  orgId: string;
  token: DecodedIdToken;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Authentication required. Sign in with Google to access policy search and document workflows.',
      code: 'AUTH_REQUIRED',
    });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({
      error: 'Authentication required: missing Bearer token.',
      code: 'AUTH_REQUIRED',
    });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    const customOrg =
      typeof decodedToken.org_id === 'string' && decodedToken.org_id.trim()
        ? decodedToken.org_id.trim()
        : decodedToken.uid;

    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      orgId: customOrg,
      token: decodedToken,
    };
    return next();
  } catch (err) {
    console.error('Firebase ID token verification failed:', err);
    return res.status(401).json({
      error: 'Invalid or expired authentication token. Please sign in again.',
      code: 'INVALID_TOKEN',
    });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return next();
  }

  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Invalid Authorization header format.',
      code: 'INVALID_TOKEN',
    });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({
      error: 'Authentication header missing Bearer token.',
      code: 'INVALID_TOKEN',
    });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    const customOrg =
      typeof decodedToken.org_id === 'string' && decodedToken.org_id.trim()
        ? decodedToken.org_id.trim()
        : decodedToken.uid;

    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      orgId: customOrg,
      token: decodedToken,
    };
    return next();
  } catch (err) {
    console.error('Optional Firebase ID token verification failed:', err);
    return res.status(401).json({
      error: 'Invalid or expired authentication token. Please sign in again.',
      code: 'INVALID_TOKEN',
    });
  }
};
