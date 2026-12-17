import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { AuthService } from './auth.service.js';
import {
  ChangePasswordDto,
  DeleteAccountDto,
  ForgotPasswordDto,
  LoginDto,
  RefreshDto,
  ResetPasswordDto,
  SignupDto,
  VerifyEmailDto,
} from './auth.dto.js';
import { AuthGuard } from './auth.guard.js';
import { CsrfGuard } from './csrf.guard.js';
import { Principal, AuthenticatedPrincipal } from '../../common/request-context.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { Turnstile, TurnstileGuard } from '../turnstile/turnstile.guard.js';
import { GoogleOAuthService } from './google-oauth.service.js';
import {
  authCookieOptions,
  clearRootCookieOptions,
  cookieNames,
  csrfCookieOptions,
  oauthStateCookieOptions,
} from '../../config/cookies.js';
import { AuthSession, CsrfToken, Session } from '../../contracts/web-contract.dto.js';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleOAuthService,
    private readonly features: FeatureFlagsService,
  ) {}

  @Get('csrf')
  @ApiOkResponse({ type: CsrfToken })
  csrf(@Res({ passthrough: true }) reply: FastifyReply) {
    const token = randomBytes(32).toString('base64url');
    reply.setCookie(cookieNames.csrf, token, csrfCookieOptions());
    return { csrfToken: token };
  }

  @Post('signup')
  @ApiCreatedResponse({ type: Session })
  @RateLimit({ category: 'signup', limit: 5, windowSeconds: 60 })
  @Turnstile('signup')
  @UseGuards(CsrfGuard, TurnstileGuard)
  async signup(@Body() dto: SignupDto, @Res({ passthrough: true }) reply: FastifyReply) {
    await this.features.require('signup');
    const result = await this.auth.signup(dto);
    this.cookies(reply, result);
    return this.auth.sessionView(result.user);
  }

  @Post('login')
  @HttpCode(200)
  @ApiOkResponse({ type: Session })
  @RateLimit({ category: 'login', limit: 10, accountLimit: 30, windowSeconds: 60 })
  @Turnstile('login')
  @UseGuards(CsrfGuard, TurnstileGuard)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) reply: FastifyReply) {
    const result = await this.auth.login(dto);
    this.cookies(reply, result);
    return this.auth.sessionView(result.user);
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiOkResponse({ type: Session })
  @UseGuards(CsrfGuard)
  async refresh(
    @Body() _dto: RefreshDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.auth.refresh(req.cookies[cookieNames.refresh] ?? '');
    this.cookies(reply, result);
    return this.auth.sessionView(result.user);
  }

  @Post('logout')
  @UseGuards(AuthGuard, CsrfGuard)
  async logout(
    @Principal() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.auth.revoke(principal.userId, principal.sessionId);
    this.clearCookies(reply);
    return { success: true };
  }

  @Get('session')
  @ApiOkResponse({ type: Session })
  @UseGuards(AuthGuard)
  session(@Principal() principal: AuthenticatedPrincipal) {
    return this.auth.currentSession(principal.userId);
  }

  @Get('me')
  @ApiOkResponse({ type: Session })
  @UseGuards(AuthGuard)
  me(@Principal() principal: AuthenticatedPrincipal) {
    return this.auth.currentSession(principal.userId);
  }

  @Post('forgot-password')
  @RateLimit({ category: 'forgot-password', limit: 5, accountLimit: 10, windowSeconds: 300 })
  @Turnstile('forgot_password')
  @UseGuards(CsrfGuard, TurnstileGuard)
  async forgot(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgot(dto.email);
    return { accepted: true };
  }

  @Post('reset-password')
  @RateLimit({ category: 'reset-password', limit: 10, windowSeconds: 300 })
  @UseGuards(CsrfGuard)
  async reset(@Body() dto: ResetPasswordDto) {
    await this.auth.reset(dto.token, dto.password);
    return { updated: true };
  }

  @Post('verify-email')
  @UseGuards(CsrfGuard)
  async verify(@Body() dto: VerifyEmailDto) {
    await this.auth.verifyEmail(dto.token);
    return { verified: true };
  }

  @Post('password')
  @UseGuards(AuthGuard, CsrfGuard)
  password(@Principal() principal: AuthenticatedPrincipal, @Body() dto: ChangePasswordDto) {
    return this.changePassword(principal, dto);
  }

  @Post('change-password')
  @UseGuards(AuthGuard, CsrfGuard)
  async changePassword(
    @Principal() principal: AuthenticatedPrincipal,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.auth.changePassword(principal.userId, dto.currentPassword, dto.newPassword);
    return { updated: true, reauthenticate: true };
  }

  @Get('sessions')
  @ApiOkResponse({ type: AuthSession, isArray: true })
  @UseGuards(AuthGuard)
  sessions(@Principal() principal: AuthenticatedPrincipal) {
    return this.auth.listSessions(principal.userId, principal.sessionId);
  }

  @Delete('sessions/:sessionId')
  @UseGuards(AuthGuard, CsrfGuard)
  async revoke(
    @Principal() principal: AuthenticatedPrincipal,
    @Param('sessionId') sessionId: string,
  ) {
    await this.auth.revokeOwned(principal.userId, sessionId);
    return { revoked: true };
  }

  @Delete('sessions')
  @UseGuards(AuthGuard, CsrfGuard)
  async revokeAll(@Principal() principal: AuthenticatedPrincipal) {
    await this.auth.revokeAll(principal.userId);
    return { revoked: true };
  }

  @Delete('account')
  @UseGuards(AuthGuard, CsrfGuard)
  async deleteAccount(
    @Principal() principal: AuthenticatedPrincipal,
    @Body() _dto: DeleteAccountDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.auth.deleteAccount(principal.userId);
    this.clearCookies(reply);
    return { deleted: true };
  }

  @Get('oauth/google/start')
  @RateLimit({ category: 'oauth', limit: 20, windowSeconds: 300 })
  googleStart(@Query('returnTo') returnTo: string | undefined, @Res() reply: FastifyReply) {
    return this.startGoogle(returnTo, reply);
  }

  @Get('oauth/google')
  @RateLimit({ category: 'oauth', limit: 20, windowSeconds: 300 })
  googleStartCompatibility(
    @Query('returnTo') returnTo: string | undefined,
    @Res() reply: FastifyReply,
  ) {
    return this.startGoogle(returnTo, reply);
  }

  @Get('oauth/google/callback')
  @RateLimit({ category: 'oauth', limit: 30, windowSeconds: 300 })
  async googleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    await this.features.require('googleOAuth');
    const result = await this.google.callback(code, state, req.cookies[cookieNames.oauthState]);
    this.cookies(reply, result.session);
    reply.clearCookie(cookieNames.oauthState, { path: '/api/v1/auth/oauth/google' });
    return reply.redirect(`${process.env.WEB_URL}${result.returnPath}`);
  }

  private async startGoogle(returnTo: string | undefined, reply: FastifyReply) {
    await this.features.require('googleOAuth');
    const result = await this.google.begin(returnTo);
    reply.setCookie(cookieNames.oauthState, result.state, oauthStateCookieOptions());
    return reply.redirect(result.url);
  }

  private cookies(reply: FastifyReply, tokens: { access: string; refresh: string }) {
    reply.setCookie(cookieNames.access, tokens.access, authCookieOptions(900));
    reply.setCookie(cookieNames.refresh, tokens.refresh, authCookieOptions(2_592_000));
  }

  private clearCookies(reply: FastifyReply) {
    reply
      .clearCookie(cookieNames.access, clearRootCookieOptions)
      .clearCookie(cookieNames.refresh, clearRootCookieOptions);
  }
}
