export function authRepository(db) {
  if (!db) throw new Error('Database binding DB is unavailable');
  return {
    async needsSetup() {
      const state = await db.prepare("SELECT EXISTS (SELECT 1 FROM admin_users) OR EXISTS (SELECT 1 FROM data_seeds WHERE id = 'admin-credentials-v1') AS ready").first();
      return !state.ready;
    },
    async createFirstAdmin(username, passwordHash, now) {
      const id = crypto.randomUUID();
      const results = await db.batch([
        db.prepare("INSERT INTO admin_users (id,username,password_hash,created_at) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM admin_users) AND NOT EXISTS (SELECT 1 FROM data_seeds WHERE id = 'admin-credentials-v1')")
          .bind(id, username, passwordHash, now),
        db.prepare("INSERT OR IGNORE INTO data_seeds (id) SELECT 'admin-credentials-v1' WHERE EXISTS (SELECT 1 FROM admin_users WHERE id=?)").bind(id),
      ]);
      return results[0].meta.changes ? { id, username, credential_version: 1 } : null;
    },
    findUser(username) { return db.prepare('SELECT * FROM admin_users WHERE username=?').bind(username).first(); },
    session(tokenHash, now) {
      return db.prepare('SELECT u.id,u.username,u.credential_version FROM admin_sessions s JOIN admin_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1 AND s.credential_version=u.credential_version')
        .bind(tokenHash, now).first();
    },
    async startSession(tokenHash, user, expiresAt, now, previousHash) {
      await db.batch([
        db.prepare('DELETE FROM admin_sessions WHERE expires_at<=? OR token_hash=?').bind(now, previousHash || ''),
        db.prepare('INSERT INTO admin_sessions (token_hash,user_id,credential_version,expires_at) VALUES (?,?,?,?)')
          .bind(tokenHash, user.id, user.credential_version, expiresAt),
      ]);
    },
    endSession(tokenHash) { return db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(tokenHash).run(); },
    async changePassword(id, version, passwordHash) {
      const result = await db.batch([
        db.prepare('UPDATE admin_users SET password_hash=?,credential_version=credential_version+1 WHERE id=? AND credential_version=? AND active=1').bind(passwordHash, id, version),
        db.prepare('DELETE FROM admin_sessions WHERE user_id=? AND credential_version<?').bind(id, version + 1),
      ]);
      return result[0].meta.changes;
    },
    async attempt(key, now, windowSeconds) {
      // Increment atomically, before password verification, including concurrent requests.
      return db.prepare('INSERT INTO auth_attempts (key,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END, expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END RETURNING attempts')
        .bind(key, now + windowSeconds, now, now).first();
    },
    cleanupAttempts(now) { return db.prepare('DELETE FROM auth_attempts WHERE expires_at<=?').bind(now).run(); },
  };
}
