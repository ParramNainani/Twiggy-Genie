/** Creates the tables and loads the dataset. Optional: the app does the same on its first request. */
import { db } from '../lib/db';

const { query } = await db();
const [n] = await query('select (select count(*) from restaurants)::int as restaurants, (select count(*) from dishes)::int as dishes');
console.log(`Ready: ${n.restaurants} restaurants, ${n.dishes} dishes.`);
process.exit(0);
