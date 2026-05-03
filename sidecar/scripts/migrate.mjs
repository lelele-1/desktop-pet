import { openDatabase, migrate } from '../src/db/index.mjs';

const db = openDatabase();
const result = migrate(db);
db.close();

console.log(`database migrated: ${result.dbPath}`);

