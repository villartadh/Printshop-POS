import { db, DATA_DIR, initDatabase, closeDatabase, writeAuditLog } from '../src/server/db.ts';

function main() {
  initDatabase();

  const summary = db.transaction(() => {
    const usersDeleted = db.prepare('DELETE FROM users').run().changes;
    const sessionsDeleted = db.prepare('DELETE FROM sessions').run().changes;
    writeAuditLog(
      'system',
      'System CLI',
      'CREDENTIALS_RESET',
      'auth',
      'users',
      `CLI reset cleared ${usersDeleted} account(s) and ${sessionsDeleted} session(s).`,
    );
    return { usersDeleted, sessionsDeleted };
  })();

  closeDatabase();
  console.log(
    `Login credentials reset in ${DATA_DIR}/printshop-pos.db (cleared ${summary.usersDeleted} user(s), ${summary.sessionsDeleted} session(s)).`,
  );
  console.log('Open the app to complete First-Run Store Setup and create fresh admin credentials.');
}

main();
