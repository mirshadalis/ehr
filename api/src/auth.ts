import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Header, Injectable,
  Module, Post, Query, Req, Res, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { getAddress, isHex, recoverMessageAddress } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import { Database, DatabaseModule } from './database.js';

const nonceTtl = 5 * 60 * 1000;
const sessionTtl = 24 * 60 * 60 * 1000;
const sessionCookie = 'ehr_session';
const challengeCookie = 'ehr_challenge';

function token() {
  return randomBytes(32).toString('hex');
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function getCookie(req: Request, name: string) {
  const prefix = name + '=';
  const value = req.headers.cookie?.split(';').map((item) => item.trim())
    .find((item) => item.startsWith(prefix))?.slice(prefix.length);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}

export function webOrigin() {
  const url = new URL(process.env.WEB_ORIGIN ?? 'http://127.0.0.1:3000');
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    throw new Error('WEB_ORIGIN must use HTTPS in production');
  }
  return url;
}

@Injectable()
export class WalletAuth {
  constructor(private readonly db: Database) {}

  async requireWallet(req: Request) {
    const session = getCookie(req, sessionCookie);
    if (!session) throw new UnauthorizedException('Sign in to continue');
    const { rows } = await this.db.query<{ wallet: string }>(
      'SELECT wallet FROM "auth_sessions" WHERE digest = $1 AND expires_at > statement_timestamp()',
      [digest(session)],
    );
    if (!rows[0]) throw new UnauthorizedException('Invalid or expired session');
    return rows[0].wallet;
  }

  async challenge(wallet: unknown) {
    if (typeof wallet !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) {
      throw new BadRequestException('A valid wallet address is required');
    }
    const address = getAddress(wallet.toLowerCase());
    const binding = token();
    const origin = webOrigin();
    const now = new Date();
    const expires = new Date(now.getTime() + nonceTtl);
    const message = createSiweMessage({
      address, chainId: 84532, domain: origin.host, scheme: origin.protocol.slice(0, -1),
      nonce: token(), uri: origin.origin, version: '1', issuedAt: now, expirationTime: expires,
      statement: 'Sign in to Blockchain EHR.',
    });
    await this.db.query(
      'INSERT INTO "auth_challenges" ("digest", "wallet", "expires_at") VALUES ($1, $2, $3)',
      [digest(binding + message), address.toLowerCase(), expires],
    );
    return { binding, message };
  }

  async verify(binding: string, body: unknown, previous?: string) {
    const { message, signature } = (body ?? {}) as Record<string, unknown>;
    if (typeof message !== 'string' || message.length > 2048 ||
        typeof signature !== 'string' || signature.length !== 132 || !isHex(signature)) {
      throw new BadRequestException('A SIWE message and wallet signature are required');
    }

    let wallet: string;
    try {
      wallet = (await recoverMessageAddress({ message, signature })).toLowerCase();
    } catch {
      throw new UnauthorizedException('Invalid wallet signature');
    }

    const session = token();
    // Deleting the challenge and inserting the session succeed or roll back together.
    const result = await this.db.query(
      `WITH consumed AS (
         DELETE FROM "auth_challenges"
         WHERE "digest" = $1 AND "wallet" = $2 AND "expires_at" > statement_timestamp()
         RETURNING "wallet"
       ), retired AS (
         DELETE FROM "auth_sessions" WHERE "digest" = $5 AND EXISTS (SELECT 1 FROM consumed)
       )
       INSERT INTO "auth_sessions" ("digest", "wallet", "expires_at")
       SELECT $3, "wallet", statement_timestamp() + $4 * interval '1 millisecond' FROM consumed`,
      [digest(binding + message), wallet, digest(session), sessionTtl, previous ? digest(previous) : null],
    );
    if (result.rowCount !== 1) throw new UnauthorizedException('Invalid or expired sign-in challenge');
    return { session, wallet };
  }

  async logout(session: string) {
    await this.db.query('DELETE FROM "auth_sessions" WHERE "digest" = $1', [digest(session)]);
  }
}

@Controller('auth')
@UseGuards(ThrottlerGuard)
class AuthController {
  constructor(private readonly auth: WalletAuth) {}

  private cookies() {
    return { httpOnly: true, sameSite: 'lax' as const, secure: webOrigin().protocol === 'https:', path: '/' };
  }

  @Get('nonce')
  @Header('Cache-Control', 'no-store')
  async nonce(@Query('wallet') wallet: unknown, @Res({ passthrough: true }) res: Response) {
    const { binding, message } = await this.auth.challenge(wallet);
    res.cookie(challengeCookie, binding, { ...this.cookies(), maxAge: nonceTtl });
    return { message };
  }

  @Post('verify')
  @Header('Cache-Control', 'no-store')
  async verify(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    requireOrigin(req);
    const binding = getCookie(req, challengeCookie);
    if (!binding) throw new UnauthorizedException('Missing sign-in challenge');
    const { session, wallet } = await this.auth.verify(binding, body, getCookie(req, sessionCookie));
    res.clearCookie(challengeCookie, this.cookies());
    res.cookie(sessionCookie, session, { ...this.cookies(), maxAge: sessionTtl });
    return { wallet };
  }

  @Post('logout')
  @Header('Cache-Control', 'no-store')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    requireOrigin(req);
    const session = getCookie(req, sessionCookie);
    if (session) await this.auth.logout(session);
    res.clearCookie(sessionCookie, this.cookies());
    return { signedOut: true };
  }
}

export function requireOrigin(req: Request) {
  if (req.headers.origin !== webOrigin().origin) throw new ForbiddenException('Invalid request origin');
}

@Module({
  imports: [DatabaseModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }])],
  controllers: [AuthController],
  providers: [WalletAuth],
  exports: [WalletAuth],
})
export class AuthModule {}
