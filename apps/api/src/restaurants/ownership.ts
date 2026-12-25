import { db } from '../db/client.js';
import { selectedProviderAccount } from '../providers/scope.js';
import { getPlatformEnvironment } from '../lib/settings.js';

export async function ownedRestaurantRows(userId: string) {
  const selected = selectedProviderAccount('food');
  const environment = await getPlatformEnvironment();
  return db.execute({
    sql: 'SELECT * FROM restaurants WHERE owner_id = ? AND environment = ?' + (selected ? ' AND id = ?' : ''),
    args: selected ? [userId, environment, selected] : [userId, environment],
  });
}
