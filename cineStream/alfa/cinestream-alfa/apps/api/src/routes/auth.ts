import { AuthResponse, LoginRequest, Me, SignupRequest, type PublishAsOption } from '@cs/contracts';
import {
  countIncoming,
  findUserByEmail,
  insertOrgWithOwner,
  insertUser,
  orgsOfUser,
  uniqueViolation,
  type UserRow,
} from '@cs/db';
import { clearSessionCookie, createSession, endSession, sessionCookie } from '../auth';
import { ApiError } from '../errors';
import { dummyPasswordHash, hashPassword, verifyPassword } from '../passwords';
import { route, type Deps } from '../route';

const meUser = (u: UserRow) => ({ handle: u.handle, displayName: u.displayName, email: u.email, isRoot: u.isRoot });

export function uniqueToError(constraint: string): ApiError {
  if (constraint.includes('email')) return new ApiError(409, 'email_taken', 'Email já registado');
  if (constraint.includes('handle')) return new ApiError(409, 'handle_taken', 'Handle já usado');
  if (constraint.includes('slug')) return new ApiError(409, 'slug_taken', 'Endereço já usado');
  return new ApiError(409, 'bad_request', 'Já existe');
}

export function authRoutes({ sql, config }: Deps) {
  const maxAge = config.sessionDays * 86_400;

  return [
    route({
      method: 'POST',
      url: '/api/v1/auth/signup',
      summary: 'Registo (estudante ou instituição)',
      access: 'public',
      body: SignupRequest,
      response: AuthResponse,
      status: 201,
      handler: async ({ body, reply }) => {
        if (body.kind === 'institution' && !body.org) {
          throw new ApiError(400, 'validation_failed', 'Faltam os dados da organização', { 'body.org': 'required' });
        }
        const passwordHash = await hashPassword(body.password);
        let user: UserRow;
        try {
          user = await sql.begin(async (tx) => {
            const u = await insertUser(tx, {
              email: body.email,
              handle: body.handle,
              displayName: body.displayName,
              passwordHash,
              signupKind: body.kind,
            });
            if (body.kind === 'institution' && body.org) {
              await insertOrgWithOwner(tx, {
                slug: body.org.slug,
                name: body.org.name,
                institutionId: body.org.institutionId ?? null,
                country: body.org.country,
                ownerId: u.id,
              });
            }
            return u;
          });
        } catch (err) {
          const c = uniqueViolation(err);
          if (c) throw uniqueToError(c);
          throw err;
        }
        const client = body.client ?? 'web';
        const { token } = await createSession(sql, user.id, client, config.sessionDays);
        if (client === 'web') {
          reply.header('set-cookie', sessionCookie(token, maxAge, config.cookieSecure));
          return { user: meUser(user) };
        }
        return { user: meUser(user), token };
      },
    }),

    route({
      method: 'POST',
      url: '/api/v1/auth/login',
      summary: 'Entrar (cookie na web, token no telemóvel)',
      access: 'public',
      body: LoginRequest,
      response: AuthResponse,
      handler: async ({ body, reply }) => {
        const user = await findUserByEmail(sql, body.email);
        const ok = user
          ? await verifyPassword(body.password, user.passwordHash)
          : (await verifyPassword(body.password, await dummyPasswordHash()), false);
        if (!user || !ok) throw new ApiError(401, 'invalid_credentials', 'Email ou palavra-passe errados');
        const client = body.client ?? 'web';
        const { token } = await createSession(sql, user.id, client, config.sessionDays);
        if (client === 'web') {
          reply.header('set-cookie', sessionCookie(token, maxAge, config.cookieSecure));
          return { user: meUser(user) };
        }
        return { user: meUser(user), token };
      },
    }),

    route({
      method: 'POST',
      url: '/api/v1/auth/logout',
      summary: 'Sair',
      access: 'public',
      handler: async ({ auth, reply }) => {
        await endSession(sql, auth.sessionId);
        reply.header('set-cookie', clearSessionCookie(config.cookieSecure));
      },
    }),

    route({
      method: 'GET',
      url: '/api/v1/me',
      summary: 'Utilizador actual, organizações e opções de "Publicar como"',
      access: 'user',
      response: Me,
      handler: async ({ auth }) => {
        const user = auth.user!;
        const orgs = await orgsOfUser(sql, user.id);
        const publishAs: PublishAsOption[] = [
          { type: 'user', handle: user.handle, displayName: user.displayName },
          ...orgs
            .filter((o) => o.role === 'owner' || o.role === 'admin')
            .map((o) => ({ type: 'org' as const, slug: o.slug, name: o.name })),
        ];
        return {
          user: meUser(user),
          orgs: orgs.map(({ slug, name, role }) => ({ slug, name, role })),
          publishAs,
          pendingIncomingTransfers: await countIncoming(sql, user.id),
        };
      },
    }),
  ];
}
