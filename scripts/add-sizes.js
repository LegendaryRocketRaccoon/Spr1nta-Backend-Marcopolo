import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { ObjectId } from 'mongodb';

const uri = process.env.MONGODB_URI;
if (!uri) { console.error('MONGODB_URI não definido'); process.exit(1); }

const SUBCATEGORY_SIZES = {
  'Football':   ['36', '37', '38', '39', '40', '41', '42', '43', '44'],
  'Running':    ['36', '37', '38', '39', '40', '41', '42', '43', '44'],
  'Basketball': ['38', '39', '40', '41', '42', '43', '44', '45'],
  'Volleyball': ['36', '37', '38', '39', '40', '41', '42', '43'],
  'Training':   ['36', '37', '38', '39', '40', '41', '42', '43'],

  'Jerseys': ['P', 'M', 'G', 'GG', 'XGG'],
  'Shorts':  ['P', 'M', 'G', 'GG'],
  'Jackets': ['P', 'M', 'G', 'GG', 'XGG'],
  'Socks':   ['34-36', '37-39', '40-42', '43-45']
};

const CATEGORY_FALLBACK = {
  'Sports':   ['36', '37', '38', '39', '40', '41', '42', '43'],
  'Clothing': ['P', 'M', 'G', 'GG', 'XGG']
};

const client = new MongoClient(uri);

try {
  await client.connect();
  const db         = client.db();
  const products   = db.collection('products');
  const categories = db.collection('categories');

  const subcatNames = Object.keys(SUBCATEGORY_SIZES);
  const parentNames = Object.keys(CATEGORY_FALLBACK);

  const parents = await categories.find({ name: { $in: parentNames }, parent: null }).toArray();
  const parentMap = new Map(parents.map(c => [c._id.toString(), c.name]));
  const parentNameMap = new Map(parents.map(c => [c.name, c._id]));

  const subcats = await categories.find({ name: { $in: subcatNames }, parent: { $in: parents.map(p => p._id) } }).toArray();
  const subcatMap = new Map(subcats.map(c => [c._id.toString(), c.name]));
  const subcatNameMap = new Map(subcats.map(c => [`${c.name}:${c.parent.toString()}`, c._id]));

  let total = 0;

  for (const sub of subcats) {
    const subName = sub.name;
    const sizes = SUBCATEGORY_SIZES[subName];
    const result = await products.updateMany(
      { subcategory: sub._id },
      { $set: { sizes, updatedAt: new Date() } }
    );
    console.log(`[Subcategoria: ${subName}] ${result.modifiedCount} produto(s) atualizado(s) → sizes: ${sizes.join(', ')}`);
    total += result.modifiedCount;
  }

  for (const parent of parents) {
    const sizes = CATEGORY_FALLBACK[parent.name];
    const result = await products.updateMany(
      { category: parent._id, $or: [{ subcategory: { $exists: false } }, { subcategory: null }] },
      { $set: { sizes, updatedAt: new Date() } }
    );
    if (result.modifiedCount > 0) {
      console.log(`[Categoria (fallback): ${parent.name}] ${result.modifiedCount} produto(s) atualizado(s) → sizes: ${sizes.join(', ')}`);
      total += result.modifiedCount;
    }
  }

  console.log(`\nMigração concluída. Total de produtos atualizados: ${total}`);
} catch (e) {
  console.error('Erro:', e);
  process.exit(1);
} finally {
  await client.close();
}