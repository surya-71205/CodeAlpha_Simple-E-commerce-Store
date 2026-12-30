const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

const PRODUCTS_FILE = path.join(__dirname, 'products.json');
const ORDERS_FILE = path.join(__dirname, 'orders.json');
const USERS_FILE = path.join(__dirname, 'users.json');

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

// Hash and verify passwords with a per-user random salt using scrypt
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  return keyBuf.length === derived.length && crypto.timingSafeEqual(derived, keyBuf);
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
    const userId = typeof req.body?.userId === 'string' && req.body.userId.trim()
      ? req.body.userId.trim()
      : null;
    const order = {
      id: 'ORD-' + Date.now().toString(36).toUpperCase(),
      createdAt: new Date().toISOString(),
      ...(userId ? { userId } : {}),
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

// POST /api/register - create a new user account
app.post('/api/register', (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2) {
      return res.status(400).json({ error: 'Please enter a valid full name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const users = readJson(USERS_FILE, []);
    if (users.some((u) => u.email === email)) {
      return res.status(400).json({ error: 'An account with this email already exists.' });
    }

    const user = {
      id: 'USR-' + Date.now().toString(36).toUpperCase(),
      name,
      email,
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString()
    };
    users.push(user);
    writeJson(USERS_FILE, users);

    res.status(201).json({
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to register user.' });
  }
});

// POST /api/login - verify credentials and return public user fields
app.post('/api/login', (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const users = readJson(USERS_FILE, []);
    const user = users.find((u) => u.email === email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    res.json({
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to log in.' });
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
