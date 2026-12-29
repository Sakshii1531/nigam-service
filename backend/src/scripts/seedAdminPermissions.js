import 'dotenv/config';
import mongoose from 'mongoose';
import { Permission } from '../modules/auth/permission.model.js';
import { listSeedAdminPermissions } from '../modules/super-admin/adminPermissions.js';

async function main() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGO_URI / MONGODB_URI is not set');
  await mongoose.connect(uri);

  const items = listSeedAdminPermissions();
  let inserted = 0;
  let existing = 0;
  for (const item of items) {
    const res = await Permission.updateOne(
      { key: item.key },
      { $setOnInsert: item },
      { upsert: true },
    );
    if (res.upsertedCount > 0) inserted += 1;
    else existing += 1;
  }

  console.log(`Admin sidebar permissions seeded: ${inserted} added, ${existing} already existed (${items.length} total).`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
