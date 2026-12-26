import { openHouse } from './database.mjs';
import { cabin } from './server.mjs';

const email = 'host@example.com';
const db = await openHouse('memory://', email);
const id = await db.admit('sample', email);
await db.write(id, {
  op: 'add',
  table: 'members',
  row: { name: 'Alex', phone: '', email: 'alex@example.com', color: '#ffa32e' },
});
const origin = 'http://127.0.0.1:8080';
const auth = { member: () => id, revoke() {}, logout() {}, begin: () => '/cabin/', finish: () => false };
cabin(db, origin, auth).listen(8080, '127.0.0.1', () =>
  console.log('Temporary demo at ' + origin + '/cabin/'),
);
