import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { authenticate } from '../middleware/auth.js';
import { getDB } from '../config/database.js';

const router = Router();
router.use(authenticate);


function isSameItem(a, b) {
  return a.productId === b.productId && (a.size ?? null) === (b.size ?? null);
}


function itemKey(productId, size) {
  return size ? `${productId}::${size}` : productId;
}


router.get('/', async (req, res) => {
  try {
    const db = getDB();
    const user = await db.collection('users').findOne(
      { _id: new ObjectId(req.userId) },
      { projection: { cart: 1 } }
    );
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });

    const cart = user.cart || [];
    if (cart.length === 0) return res.json([]);

    const productIds = cart.map(item => new ObjectId(item.productId));
    const products = await db.collection('products').aggregate([
      { $match: { _id: { $in: productIds } } },
      { $lookup: { from: 'categories', localField: 'category', foreignField: '_id', as: 'category' } },
      { $set: { category: { $arrayElemAt: ['$category', 0] } } },
    ]).toArray();

    const productMap = {};
    products.forEach(p => { productMap[p._id.toString()] = p; });

    const populated = cart.map(item => ({
      productId: item.productId,
      quantity:  item.quantity,
      size:      item.size ?? null,
      product:   productMap[item.productId] || null,
    }));

    res.json(populated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});


router.post('/', async (req, res) => {
  try {
    const { productId, quantity = 1, size } = req.body;
    if (!productId) return res.status(400).json({ error: 'productId é obrigatório.' });

    const db = getDB();
    const product = await db.collection('products').findOne({ _id: new ObjectId(productId) });
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });

    if (product.sizes && product.sizes.length > 0) {
      if (!size) return res.status(400).json({ error: 'Este produto requer a seleção de tamanho.' });
      if (!product.sizes.includes(size)) return res.status(400).json({ error: `Tamanho inválido: ${size}` });
    }

    const user = await db.collection('users').findOne({ _id: new ObjectId(req.userId) });
    const cart = user.cart || [];

    const newItem = { productId, quantity, size: size ?? null };
    const idx = cart.findIndex(i => isSameItem(i, newItem));

    if (idx >= 0) {
      cart[idx].quantity += quantity;
    } else {
      cart.push(newItem);
    }

    await db.collection('users').updateOne(
      { _id: new ObjectId(req.userId) },
      { $set: { cart, updatedAt: new Date() } }
    );

    res.json({ message: 'Produto adicionado ao carrinho.', cart });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});


router.patch('/:productId', async (req, res) => {
  try {
    const { productId } = req.params;
    const { quantity }  = req.body;
    const size          = req.query.size ?? req.body.size ?? null;

    if (!quantity || quantity < 1)
      return res.status(400).json({ error: 'quantity deve ser >= 1.' });

    const db = getDB();
    const user = await db.collection('users').findOne({ _id: new ObjectId(req.userId) });
    const cart = (user.cart || []).map(item =>
      isSameItem(item, { productId, size }) ? { ...item, quantity } : item
    );

    await db.collection('users').updateOne(
      { _id: new ObjectId(req.userId) },
      { $set: { cart, updatedAt: new Date() } }
    );

    res.json({ message: 'Quantidade atualizada.', cart });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});


router.delete('/:productId', async (req, res) => {
  try {
    const { productId } = req.params;
    const size          = req.query.size ?? null;

    const db = getDB();
    const user = await db.collection('users').findOne({ _id: new ObjectId(req.userId) });
    const cart = (user.cart || []).filter(item => !isSameItem(item, { productId, size }));

    await db.collection('users').updateOne(
      { _id: new ObjectId(req.userId) },
      { $set: { cart, updatedAt: new Date() } }
    );

    res.json({ message: 'Item removido do carrinho.', cart });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});


router.delete('/', async (req, res) => {
  try {
    const db = getDB();
    await db.collection('users').updateOne(
      { _id: new ObjectId(req.userId) },
      { $set: { cart: [], updatedAt: new Date() } }
    );
    res.json({ message: 'Carrinho limpo.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  }
});

export default router;