import pool, { isDatabaseEnabled } from '../config/database.js';
import { USERS_FILE } from '../config/paths.js';
import { readJsonFile, updateJsonFile } from '../utils/jsonStore.js';
import { sameUsername } from '../utils/identifiers.js';

const PUBLIC_COLUMNS = 'id, username, profile_image_url, is_admin, role';

export const ROLES = ['player', 'moderator', 'super_moderator', 'admin'];
export const ZONE_ROLES = ['moderator', 'super_moderator'];

export function isUserAdmin(user) {
  if (!user) return false;
  return user.role === 'admin' || user.is_admin === true || user.is_admin === 'true';
}

export function getUserRole(user) {
  if (!user) return 'player';
  if (isUserAdmin(user)) return 'admin';
  return ZONE_ROLES.includes(user.role) ? user.role : 'player';
}

function withAdminFlag(user) {
  if (!user) return null;
  user.role = getUserRole(user);
  user.is_admin = user.role === 'admin';
  return user;
}

function toPublicUser(user) {
  if (!user) return null;
  return withAdminFlag({
    id: user.id,
    username: user.username,
    profile_image_url: user.profile_image_url || null,
    is_admin: Boolean(user.is_admin),
    role: user.role,
  });
}

function duplicateUsernameError() {
  const error = new Error('Username already exists');
  error.code = '23505';
  return error;
}

async function readFileUsers() {
  const users = await readJsonFile(USERS_FILE, []);
  return Array.isArray(users) ? users : [];
}

function insertFileUser(fields) {
  return updateJsonFile(USERS_FILE, [], (users) => {
    if (users.some((u) => sameUsername(u.username, fields.username))) {
      throw duplicateUsernameError();
    }
    const nextId = users.reduce((max, u) => Math.max(max, Number(u.id) || 0), 0) + 1;
    const user = {
      id: nextId,
      username: fields.username,
      password: fields.password || null,
      google_id: fields.google_id || null,
      profile_image_url: fields.profile_image_url || null,
      is_admin: Boolean(fields.is_admin),
      role: fields.is_admin ? 'admin' : 'player',
    };
    users.push(user);
    return toPublicUser(user);
  });
}

function updateFileUser(predicate, changes) {
  return updateJsonFile(USERS_FILE, [], (users) => {
    const user = users.find(predicate);
    if (!user) return null;
    Object.assign(user, typeof changes === 'function' ? changes(user) : changes);
    return toPublicUser(user);
  });
}

export class User {
  static async create(username, hashedPassword) {
    const isAdmin = isUserAdmin({ username });
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        `INSERT INTO users (username, password, is_admin, role) VALUES ($1, $2, $3, $4) RETURNING ${PUBLIC_COLUMNS}`,
        [username, hashedPassword, isAdmin, isAdmin ? 'admin' : 'player'],
      );
      return withAdminFlag(result.rows[0]);
    }
    return insertFileUser({ username, password: hashedPassword, is_admin: isAdmin });
  }

  static async createGoogleUser(username, googleId, profileImageUrl) {
    const isAdmin = isUserAdmin({ username });
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        `INSERT INTO users (username, google_id, profile_image_url, is_admin, role) VALUES ($1, $2, $3, $4, $5) RETURNING ${PUBLIC_COLUMNS}`,
        [username, googleId, profileImageUrl, isAdmin, isAdmin ? 'admin' : 'player'],
      );
      return withAdminFlag(result.rows[0]);
    }
    return insertFileUser({
      username,
      google_id: googleId,
      profile_image_url: profileImageUrl,
      is_admin: isAdmin,
    });
  }

  static async findByUsername(username) {
    if (!username || typeof username !== 'string') return null;
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        'SELECT * FROM users WHERE LOWER(username) = LOWER($1)',
        [username.trim()],
      );
      return withAdminFlag(result.rows[0]);
    }
    const users = await readFileUsers();
    return withAdminFlag(users.find((u) => sameUsername(u.username, username)));
  }

  static async findById(id) {
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) return null;
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        `SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`,
        [numericId],
      );
      return withAdminFlag(result.rows[0]);
    }
    const users = await readFileUsers();
    return toPublicUser(users.find((u) => Number(u.id) === numericId));
  }

  static async findForSession(session) {
    if (!session || session.is_guest) return null;
    const user = await this.findById(session.id);
    if (!user || !sameUsername(user.username, session.username)) return null;
    return user;
  }

  static async importFileUsersIntoDatabase() {
    if (!isDatabaseEnabled()) return 0;
    const fileUsers = await readFileUsers();
    let imported = 0;
    for (const user of fileUsers) {
      if (!user || typeof user.username !== 'string' || !user.username.trim()) continue;
      const result = await pool.query(
        `INSERT INTO users (username, password, google_id, profile_image_url, is_admin, role)
         SELECT $1::text, $2::text, $3::text, $4::text, $5::boolean, $6::text
         WHERE NOT EXISTS (SELECT 1 FROM users WHERE LOWER(username) = LOWER($1::text))
         ON CONFLICT DO NOTHING`,
        [
          user.username.trim(),
          user.password || null,
          user.google_id || null,
          user.profile_image_url || null,
          user.is_admin === true || user.is_admin === 'true',
          getUserRole(user),
        ],
      );
      imported += result.rowCount || 0;
    }
    if (imported > 0) {
      console.log(`[users] ${imported} compte(s) présent(s) seulement dans users.json ajouté(s) à PostgreSQL.`);
    }
    return imported;
  }

  static async findByGoogleId(googleId) {
    if (!googleId) return null;
    if (isDatabaseEnabled()) {
      const result = await pool.query('SELECT * FROM users WHERE google_id = $1', [googleId]);
      return withAdminFlag(result.rows[0]);
    }
    const users = await readFileUsers();
    return withAdminFlag(users.find((u) => u.google_id === googleId));
  }

  static async updateProfileImage(id, profileImageUrl) {
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        `UPDATE users SET profile_image_url = $1 WHERE id = $2 RETURNING ${PUBLIC_COLUMNS}`,
        [profileImageUrl, id],
      );
      return withAdminFlag(result.rows[0]);
    }
    return updateFileUser((u) => Number(u.id) === Number(id), {
      profile_image_url: profileImageUrl,
    });
  }

  static async linkGoogleAccount(id, googleId, profileImageUrl) {
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        `UPDATE users SET google_id = $1, profile_image_url = COALESCE(profile_image_url, $2) WHERE id = $3 RETURNING ${PUBLIC_COLUMNS}`,
        [googleId, profileImageUrl, id],
      );
      return withAdminFlag(result.rows[0]);
    }
    return updateFileUser(
      (u) => Number(u.id) === Number(id),
      (u) => ({
        google_id: googleId,
        profile_image_url: u.profile_image_url || profileImageUrl,
      }),
    );
  }

  static async setAdminStatus(username, isAdmin = true) {
    if (!username || typeof username !== 'string') return null;
    const user = await User.findByUsername(username);
    if (!user) return null;
    if (isAdmin) return User.setRole(user.username, 'admin');
    return user.role === 'admin' ? User.setRole(user.username, 'player') : toPublicUser(user);
  }

  static async setRole(username, role) {
    if (!username || typeof username !== 'string') return null;
    if (!ROLES.includes(role)) throw new Error(`Invalid role: ${role}`);
    const isAdmin = role === 'admin';
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        `UPDATE users SET role = $1, is_admin = $2 WHERE LOWER(username) = LOWER($3) RETURNING ${PUBLIC_COLUMNS}`,
        [role, isAdmin, username.trim()],
      );
      return result.rows[0] ? withAdminFlag(result.rows[0]) : null;
    }
    return updateFileUser((u) => sameUsername(u.username, username), { role, is_admin: isAdmin });
  }

  static async listStaff() {
    if (isDatabaseEnabled()) {
      const result = await pool.query(
        `SELECT ${PUBLIC_COLUMNS} FROM users WHERE role <> 'player' OR is_admin = TRUE ORDER BY LOWER(username)`,
      );
      return result.rows.map(withAdminFlag).map(({ id, username, role }) => ({ id, username, role }));
    }
    const users = await readFileUsers();
    return users
      .map(toPublicUser)
      .filter((u) => u.role !== 'player')
      .sort((a, b) => a.username.toLowerCase().localeCompare(b.username.toLowerCase()))
      .map(({ id, username, role }) => ({ id, username, role }));
  }
}
