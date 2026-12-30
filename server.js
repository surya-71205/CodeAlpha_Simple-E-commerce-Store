const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const PRODUCTS_FILE = path.join(__dirname, 'products.json');
const ORDERS_FILE = path.join(__dirname, 'orders.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Read JSON file safely; return fallback if missing
function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw.trim() ? JSON.parse(raw) : fallback;
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

// GET /api/products - list all products
app.get('/api/products', (req, res) => {
  try {
    const products = readJson(PRODUCTS_FILE, []);
    res.json(products);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load products.' });
  }
});

// GET /api/products/:id - single product details
app.get('/api/products/:id', (req, res) => {
  try {
    const products = readJson(PRODUCTS_FILE, []);
    const product = products.find((p) => p.id === req.params.id);
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    res.json(product);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load product.' });
  }
});

// POST /api/orders - validate cart & buyer info, decrement stock, save order
app.post('/api/orders', (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    if (name.length < 2) {
      return res.status(400).json({ error: 'Please enter a valid full name.' });
    }
    if (address.length < 5) {
      return res.status(400).json({ error: 'Please enter a complete delivery address.' });
    }
    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'Your cart is empty.' });
    }

    // Merge duplicate product IDs in case client payload has repeats
    const requestedMap = new Map();
    for (const item of rawItems) {
      const id = typeof item?.id === 'string' ? item.id.trim() : '';
      const qty = Number(item?.qty);
      if (!id || !Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({ error: 'Invalid cart item or quantity.' });
      }
      requestedMap.set(id, (requestedMap.get(id) || 0) + qty);
    }

    const products = readJson(PRODUCTS_FILE, []);
    const productMap = new Map(products.map((p) => [p.id, p]));
    const orderItems = [];
    let total = 0;

    // Validate existence and stock before mutating anything
    for (const [id, qty] of requestedMap.entries()) {
      const product = productMap.get(id);
      if (!product) {
        return res.status(400).json({ error: `Product "${id}" does not exist.` });
      }
      if (product.stock < qty) {
        return res.status(400).json({
          error: `Only ${product.stock} left in stock for ${product.name}.`
        });
      }
      const lineTotal = product.price * qty;
      total += lineTotal;
      orderItems.push({
        id: product.id,
        name: product.name,
        price: product.price,
        qty,
        lineTotal
      });
    }

    // Decrement stock and persist products.json
    for (const [id, qty] of requestedMap.entries()) {
      productMap.get(id).stock -= qty;
    }
    writeJson(PRODUCTS_FILE, products);

    // Append order to orders.json
    const orders = readJson(ORDERS_FILE, []);
    const order = {
      id: 'ORD-' + Date.now().toString(36).toUpperCase(),
      createdAt: new Date().toISOString(),
      customer: { name, address },
      items: orderItems,
      total
    };
    orders.push(order);
    writeJson(ORDERS_FILE, orders);

    res.status(201).json({ order });
  } catch (err) {
    res.status(500).json({ error: 'Failed to process order.' });
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
