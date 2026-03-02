require('dotenv').config();
const { MongoClient, ObjectId } = require('mongodb');

const toSlug = (str = '') =>
  str
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI não definido no .env');
  process.exit(1);
}

const parents = [
  { name: 'Sports',   description: 'Equipamentos e calçados esportivos' },
  { name: 'Clothing', description: 'Vestuário esportivo' }
];

const childrenByParent = {
  Sports: [
    { name: 'Football',   description: 'Futebol' },
    { name: 'Running',    description: 'Corrida' },
    { name: 'Basketball', description: 'Basquete' },
    { name: 'Volleyball', description: 'Vôlei' },
    { name: 'Training',   description: 'Treino e academia' }
  ],
  Clothing: [
    { name: 'Jerseys', description: 'Camisetas e camisas de time' },
    { name: 'Shorts',  description: 'Bermudas e shorts esportivos' },
    { name: 'Jackets', description: 'Jaquetas e corta-vento' },
    { name: 'Socks',   description: 'Meias e meiões' }
  ]
};

const productTemplates = [
  {
    title: 'Chuteira de Campo Pro',
    price: 249.9,
    description: 'Chuteira de campo com travas firmes e cabedal em material sintético resistente.',
    categoryName: 'Sports',
    subcategoryName: 'Football',
    imageUrl: 'https://static.topper.com.br/produtos/chuteira-campo-topper-maestro-pro-iv/20/D30-5350-120/D30-5350-120_zoom1.jpg?ts=1772250585&ims=544x',
    rating: { total: 87, sum: 391.5, avg: 4.5 }
  },
  {
    title: 'Chuteira Society Speed',
    price: 219.9,
    description: 'Chuteira para society com solado em borracha de alta durabilidade.',
    categoryName: 'Sports',
    subcategoryName: 'Football',
    imageUrl: 'https://umbro.vtexassets.com/arquivos/ids/474172/U03FB00240_828.jpg?v=638869018524800000',
    rating: { total: 54, sum: 232.2, avg: 4.3 }
  },
  {
    title: 'Bola de Futebol Oficial',
    price: 169.9,
    description: 'Bola costurada com 12 gomos, ótima esfericidade e controle.',
    categoryName: 'Sports',
    subcategoryName: 'Football',
    imageUrl: 'https://images.tcdn.com.br/img/img_prod/1376235/bola_futebol_de_campo_nike_cbf_academy_su23_2049_2_02f38b79e4b77fc181bc34aaeffd9114.jpg',
    rating: { total: 201, sum: 924.6, avg: 4.6 }
  },

  {
    title: 'Tênis de Corrida Performance',
    price: 399.9,
    description: 'Tênis leve com ótima resposta para treinos e provas.',
    categoryName: 'Sports',
    subcategoryName: 'Running',
    imageUrl: 'https://cdn.atletis.com.br/atletis-website/base/32c/bf6/878/melhores-tenis-corrida-masculino-feminino-2024-asics-novablast-3.jpg',
    rating: { total: 312, sum: 1447.2, avg: 4.64 }
  },

  {
    title: 'Bola de Basquete Indoor/Outdoor',
    price: 189.9,
    description: 'Textura em borracha premium para quadras internas e externas.',
    categoryName: 'Sports',
    subcategoryName: 'Basketball',
    imageUrl: 'https://imgcentauro-a.akamaihd.net/1200x1200/M11UQ515A6.jpg',
    rating: { total: 98, sum: 450.8, avg: 4.6 }
  },

  {
    title: 'Caneleira Pro Shield',
    price: 59.9,
    description: 'Proteção leve com absorção de impacto para futebol.',
    categoryName: 'Sports',
    subcategoryName: 'Training',
    imageUrl: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQS20qTWV9HWb16bt3XHtAM3k38KoyNRwmU3Q&s',
    rating: { total: 77, sum: 338.8, avg: 4.4 }
  },
  {
    title: 'Luva de Goleiro Elite Grip',
    price: 229.9,
    description: 'Aderência superior em diferentes condições climáticas.',
    categoryName: 'Sports',
    subcategoryName: 'Training',
    imageUrl: 'https://m.media-amazon.com/images/I/61R9QBv-M3L._AC_UF1000,1000_QL80_.jpg',
    rating: { total: 145, sum: 667.0, avg: 4.6 }
  },

  {
    title: 'Camiseta de Time Home 24/25',
    price: 299.9,
    description: 'Modelo fã com escudo aplicado e tecido leve.',
    categoryName: 'Clothing',
    subcategoryName: 'Jerseys',
    imageUrl: 'https://imgcentauro-a.akamaihd.net/1200x1200/99086204A5.jpg',
    rating: { total: 223, sum: 1003.5, avg: 4.5 }
  },
  {
    title: 'Camiseta Dry Fit Treino',
    price: 79.9,
    description: 'Tecido respirável e de secagem rápida para treinos intensos.',
    categoryName: 'Clothing',
    subcategoryName: 'Jerseys',
    imageUrl: 'https://sportbras.vtexassets.com/arquivos/ids/1184876/camiseta-masculina-mizuno-dry-fit-energy-1.jpg?v=638623679345730000',
    rating: { total: 156, sum: 655.2, avg: 4.2 }
  },

  {
    title: 'Shorts Esportivo Essentials',
    price: 99.9,
    description: 'Shorts leve com bolsos e ajuste confortável.',
    categoryName: 'Clothing',
    subcategoryName: 'Shorts',
    imageUrl: 'https://usealphaco.com.br/cdn/shop/files/Short_Dry_Fit_Essential_Chumbo.jpg?v=1761050896&width=2000',
    rating: { total: 131, sum: 589.5, avg: 4.5 }
  },

  {
    title: 'Jaqueta Corta-Vento Running',
    price: 219.9,
    description: 'Proteção leve contra vento e garoa, com faixas refletivas.',
    categoryName: 'Clothing',
    subcategoryName: 'Jackets',
    imageUrl: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcThHCvHJBKhxK_XK_xG4vSgzNQzkNA43Ci1OQ&s',
    rating: { total: 88, sum: 404.8, avg: 4.6 }
  },

  {
    title: 'Meião Esportivo Compress Pro',
    price: 39.9,
    description: 'Compressão gradual para melhor circulação e conforto.',
    categoryName: 'Clothing',
    subcategoryName: 'Socks',
    imageUrl: 'https://down-br.img.susercontent.com/file/br-11134207-7r98o-m9yrw1u6ntvm18',
    rating: { total: 62, sum: 270.4, avg: 4.36 }
  }
];

(async () => {
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db();
    const categoriesCol = db.collection('categories');
    const productsCol = db.collection('products');


    await categoriesCol.deleteMany({});
    await productsCol.deleteMany({});
    console.log('Banco de dados limpo.');

    const now = new Date();

    const parentDocs = parents.map(c => ({
      name: c.name,
      slug: toSlug(c.name),
      description: c.description || '',
      parent: null,
      createdAt: now,
      updatedAt: now
    }));

    const parentInsert = await categoriesCol.insertMany(parentDocs, { ordered: false }).catch(e => {
      console.warn('Aviso ao inserir categorias-pai:', e?.code || e?.message);
      return { insertedCount: 0, insertedIds: {} };
    });

    console.log(`Categorias-pai inseridas (novas): ${parentInsert.insertedCount ?? 0}`);

    const parentsOnDb = await categoriesCol
      .find({ slug: { $in: parentDocs.map(c => c.slug) } }, { projection: { _id: 1, name: 1, slug: 1 } })
      .toArray();

    const parentMap = new Map(parentsOnDb.map(c => [c.name, c._id]));
    const missingParents = parents.filter(p => !parentMap.has(p.name)).map(p => p.name);
    if (missingParents.length) console.warn('Categorias-pai não encontradas após inserção:', missingParents);

    const childDocs = [];
    for (const parent of parents) {
      const pid = parentMap.get(parent.name);
      const children = childrenByParent[parent.name] || [];
      for (const child of children) {
        childDocs.push({
          name: child.name,
          slug: `${toSlug(parent.name)}/${toSlug(child.name)}`,
          description: child.description || '',
          parent: pid || null,
          createdAt: now,
          updatedAt: now
        });
      }
    }

    const childInsert = await categoriesCol.insertMany(childDocs, { ordered: false }).catch(e => {
      console.warn('Aviso ao inserir subcategorias:', e?.code || e?.message);
      return { insertedCount: 0, insertedIds: {} };
    });
    console.log(`Subcategorias inseridas (novas): ${childInsert.insertedCount ?? 0}`);

    const childrenOnDb = await categoriesCol
      .find(
        { slug: { $in: childDocs.map(c => c.slug) } },
        { projection: { _id: 1, name: 1, slug: 1, parent: 1 } }
      )
      .toArray();

    const childByParentAndName = new Map();
    for (const child of childrenOnDb) {
      const parentName = [...parentMap.entries()].find(([, id]) => id.equals(child.parent))?.[0];
      if (parentName) {
        childByParentAndName.set(`${parentName}:${child.name}`, child._id);
      }
    }

    const productsToInsert = productTemplates.map(p => {
      const categoryId = parentMap.get(p.categoryName);
      const subKey = `${p.categoryName}:${p.subcategoryName}`;
      const subcategoryId = childByParentAndName.get(subKey);

      if (!categoryId) {
        console.warn(`Aviso: categoria-pai '${p.categoryName}' não encontrada para '${p.title}'.`);
      }
      if (!subcategoryId) {
        console.warn(`Aviso: subcategoria '${p.subcategoryName}' não encontrada (pai: '${p.categoryName}') para '${p.title}'.`);
      }

      return {
        title: p.title,
        price: p.price,
        description: p.description || '',
        imageUrl: p.imageUrl || '',
        category: categoryId || null,
        subcategory: subcategoryId || null,
        rating: {
          total: Number(p.rating?.total ?? 0),
          sum: Number(p.rating?.sum ?? 0),
          avg: Number(p.rating?.avg ?? 0)
        },
        createdAt: now,
        updatedAt: now
      };
    });

    const productResult = await productsCol.insertMany(productsToInsert, { ordered: false });
    console.log(`Produtos inseridos: ${productResult.insertedCount}`);

    console.log('\nResumo por categoria-pai:');
    console.log('='.repeat(60));
    for (const parent of parents) {
      const pid = parentMap.get(parent.name);
      const count = productsToInsert.filter(p => p.category && pid && p.category.equals(pid)).length;
      console.log(`${parent.name}: ${count} produto(s).`);
    }

    console.log('\nResumo por subcategoria:');
    console.log('='.repeat(60));
    for (const child of childrenOnDb) {
      const count = productsToInsert.filter(p => p.subcategory && child._id && p.subcategory.equals(child._id)).length;
      console.log(`${child.slug}: ${count} produto(s).`);
    }

    console.log('\nSeed concluído com sucesso.');
    process.exit(0);
  } catch (e) {
    console.error('Erro no seed:', e);
    process.exit(1);
  } finally {
    await client.close();
  }
})();