import { resolveImageUrl } from '../utils/imageUrl.js';

function buildRegisteredUser(user, defaultCreatedAt) {
  return {
    id: user.id,
    email: user.email,
    created_at:
      user.created_at || (user.createdAt ? user.createdAt.toISOString() : defaultCreatedAt),
  };
}

function buildProfileFromRecord(profile, user, defaultCreatedAt) {
  return {
    id: profile.id,
    username: profile.username,
    full_name: profile.full_name !== undefined ? profile.full_name : profile.fullName || null,
    email: profile.email || user.email,
    avatar_path: resolveImageUrl(
      profile.avatar_path !== undefined ? profile.avatar_path : profile.avatarPath,
      'avatars'
    ),
    bio: profile.bio || null,
    locale: profile.locale || 'en',
    created_at:
      profile.created_at ||
      (profile.createdAt ? profile.createdAt.toISOString() : defaultCreatedAt),
    updated_at:
      profile.updated_at ||
      (profile.updatedAt ? profile.updatedAt.toISOString() : defaultCreatedAt),
  };
}

function buildFallbackProfile(user, defaultCreatedAt) {
  return {
    id: user.id,
    username: user.username || user.email.split('@')[0],
    full_name: user.fullName || user.full_name || null,
    email: user.email,
    avatar_path: null,
    bio: null,
    locale: 'en',
    created_at: defaultCreatedAt,
    updated_at: defaultCreatedAt,
  };
}

function resolveRoles(roles, defaultCreatedAt) {
  if (Array.isArray(roles) && roles.length > 0) return roles;
  return [{ id: 1, name: 'buyer', created_at: defaultCreatedAt }];
}

export class RegisterRequestDTO {
  /**
   * @param {Object} data
   * @param {string} data.email
   * @param {string} data.password
   * @param {string} data.username
   * @param {string} [data.fullName]
   * @param {string} [data.full_name]
   */
  constructor({ email, password, username, fullName, full_name }) {
    this.email = email;
    this.password = password;
    this.username = username;
    this.fullName = full_name !== undefined ? full_name : fullName;
    this.full_name = this.fullName;
  }
}

export class RegisterResponseDTO {
  /**
   * Constructs the standardized registration response matching OpenAPI contract:
   * { data: { user, profile, roles }, meta: { timestamp } }
   *
   * @param {Object} params
   * @param {Object} params.user
   * @param {string} params.user.id
   * @param {string} params.user.email
   * @param {string} [params.user.created_at]
   * @param {Object} [params.profile]
   * @param {Array<Object>} [params.roles]
   * @param {string} [params.timestamp]
   */
  constructor({ user, profile = null, roles = null, timestamp = null }) {
    const defaultCreatedAt = new Date().toISOString();
    const resolvedUser = buildRegisteredUser(user, defaultCreatedAt);
    const resolvedProfile = profile
      ? buildProfileFromRecord(profile, user, defaultCreatedAt)
      : buildFallbackProfile(user, defaultCreatedAt);
    const resolvedRoles = resolveRoles(roles, defaultCreatedAt);

    this._user = resolvedUser;
    this._profile = resolvedProfile;
    this._roles = resolvedRoles;
    this._timestamp = timestamp || new Date().toISOString();

    this.data = {
      user: resolvedUser,
      profile: resolvedProfile,
      roles: resolvedRoles,
    };

    this.meta = {
      timestamp: this._timestamp,
    };
  }

  get user() {
    return this._user;
  }

  get profile() {
    return this._profile;
  }

  get roles() {
    return this._roles;
  }

  toJSON() {
    return {
      data: {
        user: this._user,
        profile: this._profile,
        roles: this._roles,
      },
      meta: { timestamp: this._timestamp },
    };
  }
}
