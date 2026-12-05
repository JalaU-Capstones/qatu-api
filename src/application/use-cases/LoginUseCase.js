import { ROLES, ROLE_DEFINITIONS } from '../../domain/constants/roles.js';
import { Email } from '../../domain/value-objects/Email.js';
import { LoginResponseDTO } from '../dtos/LoginDTO.js';

function resolveRoles(profile, isoNow) {
  if (profile?.roles && profile.roles.length > 0) {
    return profile.roles.map((role) => ({
      id: role.id,
      name: role.name,
      created_at: role.created_at || isoNow,
    }));
  }
  return [{ id: ROLE_DEFINITIONS[ROLES.BUYER].id, name: ROLES.BUYER, created_at: isoNow }];
}

function resolveFallbackUsername(authResult, email) {
  return authResult.user_metadata?.username || email.split('@')[0];
}

function buildExistingProfileData(profile, authResult, fallbackUsername, isoNow) {
  return {
    id: profile.id,
    username: profile.username,
    full_name: profile.fullName || profile.full_name || fallbackUsername,
    email: profile.email || authResult.email,
    avatar_path: profile.avatarPath ?? profile.avatar_path ?? null,
    bio: profile.bio ?? null,
    locale: profile.locale || 'en',
    created_at: profile.createdAt
      ? profile.createdAt.toISOString()
      : authResult.created_at || isoNow,
    updated_at: profile.updatedAt
      ? profile.updatedAt.toISOString()
      : authResult.created_at || isoNow,
  };
}

function buildFallbackProfileData(authResult, fallbackUsername, isoNow) {
  return {
    id: authResult.id,
    username: fallbackUsername,
    full_name: authResult.user_metadata?.full_name || fallbackUsername,
    email: authResult.email,
    avatar_path: null,
    bio: null,
    locale: 'en',
    created_at: authResult.created_at || isoNow,
    updated_at: authResult.created_at || isoNow,
  };
}

export class LoginUseCase {
  /**
   * @param {Object} dependencies
   * @param {import('../ports/IAuthService.js').IAuthService} dependencies.authService
   * @param {import('../../domain/repositories/IProfileRepository.js').IProfileRepository} dependencies.profileRepository
   */
  constructor({ authService, profileRepository }) {
    if (!authService) throw new Error('authService is required');
    if (!profileRepository) throw new Error('profileRepository is required');
    this.authService = authService;
    this.profileRepository = profileRepository;
  }

  /**
   * @param {import('../dtos/LoginDTO.js').LoginRequestDTO} request
   * @returns {Promise<{ response: LoginResponseDTO, session: { accessToken: string, refreshToken: string } }>}
   */
  async execute(request) {
    if (!request?.email) {
      const err = new Error('Email is required');
      err.statusCode = 400;
      throw err;
    }

    if (!request?.password || typeof request.password !== 'string') {
      const err = new Error('Password is required');
      err.statusCode = 400;
      throw err;
    }

    const emailVO = new Email(request.email);

    const authResult = await this.authService.loginUser({
      email: emailVO.getValue(),
      password: request.password,
    });

    const isoNow = new Date().toISOString();
    const existingProfile = await this.profileRepository.findById(authResult.id);

    const roles = resolveRoles(existingProfile, isoNow);
    const fallbackUsername = resolveFallbackUsername(authResult, emailVO.getValue());
    const profileData = existingProfile
      ? buildExistingProfileData(existingProfile, authResult, fallbackUsername, isoNow)
      : buildFallbackProfileData(authResult, fallbackUsername, isoNow);

    return {
      response: new LoginResponseDTO({
        user: {
          id: authResult.id,
          email: authResult.email,
          created_at: authResult.created_at || isoNow,
        },
        profile: profileData,
        roles,
        timestamp: isoNow,
      }),
      session: {
        accessToken: authResult.token,
        refreshToken: authResult.refresh_token,
      },
    };
  }
}
