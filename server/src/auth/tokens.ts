import jwt, { type SignOptions } from 'jsonwebtoken';

export interface TokenPayload {
  userId: string;
}

export function signAccessToken(
  userId: string,
  secret: string,
  expiresIn: string = '7d'
): string {
  const payload: TokenPayload = { userId };
  const options: SignOptions = {
    expiresIn: expiresIn as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, secret, options);
}

export function verifyAccessToken(token: string, secret: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, secret);
    if (!decoded || typeof decoded !== 'object') {
      return null;
    }
    const userId = (decoded as { userId?: unknown }).userId;
    if (typeof userId !== 'string' || userId.length === 0) {
      return null;
    }
    return { userId };
  } catch {
    return null;
  }
}