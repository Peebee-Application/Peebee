import { db } from '../db/client.js';
import { selectedProviderAccount } from '../providers/scope.js';
import { getPlatformEnvironment } from '../lib/settings.js';

export async function ownedRestaurantRows(userId: string) {
  const selected = selectedProviderAccount('food');
  return db.execute({sql: 'SELECT * FROM restaurants WHERE owner_id = ?' + (selected ? ' AND id = ? AND environment = ?' : ''),
    args: selected ? [userId, selected, await getPlatformEnvironment()] : [userId]});
}
